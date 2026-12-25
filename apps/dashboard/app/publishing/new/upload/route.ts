import { storageReady, store } from '@glacier/storage';
import type postgres from 'postgres';
import { write, writer } from '../../../../lib/data';
import { requireWrite } from '../../../../lib/studio';
import { CHUNK_BYTES, MAX_UPLOAD_BYTES } from '../upload';

// Chunked MP4 upload: POST {name,size} starts, PUT ?id&seq stores chunks in order, POST ?id streams the staged
// bytes to video storage and records the stored file in manual_uploads, DELETE ?id cancels.
// Finishing streams up to MAX_UPLOAD_BYTES from Postgres to storage, one chunk in memory at a time.
export const maxDuration = 300;

// ponytail: a workspace's staged bytes together, so at most two full-size uploads at once. The timer sweeps abandoned ones too.
// Staging lives in Postgres, so cap the total or upload straight to R2 once many workspaces upload at the same time.
const STAGING_BYTES = 2 * MAX_UPLOAD_BYTES;
const ABANDONED = '1 hour';
// A finish that crashed mid-stream can be retried once Vercel has certainly killed it.
const FINISH_STALE = '6 minutes';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function guard(request: Request) {
  try {
    await requireWrite();
  } catch (error) {
    return { denied: fail(403, (error as Error).message), id: null };
  }
  const id = new URL(request.url).searchParams.get('id');
  return { denied: null, id: id && UUID.test(id) ? id : null };
}

const sweep = (tx: postgres.TransactionSql) =>
  tx`delete from upload_staging where updated_at < now() - ${ABANDONED}::interval`;

/** Starts an upload, or finishes one when ?id is given. */
export async function POST(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  if (new URL(request.url).searchParams.has('id')) return id ? finish(id) : fail(400, 'Unknown upload.');
  if (!storageReady()) return fail(503, 'Video storage is not set up. Add the R2 keys or an upload folder.');

  const input: { name?: unknown; size?: unknown } | null = await request.json().catch(() => null);
  const size = input?.size, raw = input?.name;
  if (typeof raw !== 'string' || !/\.mp4$/i.test(raw)) return fail(400, 'Choose an MP4 video.');
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1024) return fail(400, 'That file is too small to be a video.');
  if (size > MAX_UPLOAD_BYTES) return fail(413, `Videos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);
  // Fits upload_staging.name, without characters Postgres can't store.
  const name = `${raw.slice(0, -4).replace(/[^\w.\- ]+/g, '_').slice(0, 90) || 'video'}.mp4`;

  const started = await write(async (tx): Promise<{ id: string } | { error: string }> => {
    // Serializes a workspace's starts so concurrent uploads cannot overshoot its staging budget.
    await tx`select pg_advisory_xact_lock(hashtext('upload_staging' || current_workspace()))`;
    await sweep(tx);
    const [{ staged }] = await tx<{ staged: number }[]>`select coalesce(sum(size), 0)::float8 as staged from upload_staging`;
    if (staged + size > STAGING_BYTES) return { error: 'Another upload is in progress. Try again when it finishes.' };
    const [{ room, limit }] = await tx<{ room: number | null; limit: number }[]>`select storage_limit::float8 as limit,
      case when not studio then storage_limit - (select coalesce(sum(size), 0) from manual_uploads) end::float8 as room from workspaces`;
    if (room !== null && staged + size > room) {
      return { error: `This video doesn’t fit in your ${(limit / 1024 ** 3).toFixed(1).replace('.0', '')} GB of storage. Glacier deletes unused videos after a week, and the rest 30 days after they’re posted. Deleting old drafts and failed posts frees theirs sooner.` };
    }
    const [row] = await tx<{ id: string }[]>`insert into upload_staging (name, size) values (${name}, ${size}) returning id`;
    return row;
  });
  return 'error' in started ? fail(429, started.error) : Response.json({ id: started.id });
}

/** Stores chunk ?seq. Answers with the next chunk expected, so retries of a chunk that already landed are no-ops. */
export async function PUT(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  const raw = new URL(request.url).searchParams.get('seq') ?? '';
  const seq = Number(raw);
  if (!id || !/^\d{1,6}$/.test(raw)) return fail(400, 'Unknown upload.');
  const [upload] = await write(tx => tx<{ size: number; next_seq: number; finishing: boolean }[]>`
    select size::float8 as size, next_seq, finishing_at is not null as finishing from upload_staging where id = ${id}`);
  if (!upload) return fail(410, 'This upload expired. Start again.');
  if (seq < upload.next_seq) return Response.json({ next: upload.next_seq });
  if (seq > upload.next_seq) return fail(409, 'Chunks arrived out of order. Start again.');
  if (upload.finishing) return fail(409, 'This upload is already finishing.');

  const expected = Math.min(CHUNK_BYTES, upload.size - seq * CHUNK_BYTES);
  if (expected <= 0) return fail(400, 'Unknown upload chunk.');
  const data = await readExactly(request, expected);
  if (!data) return fail(400, 'Upload chunk was cut short or too long. Try again.');
  if (seq === 0 && data.toString('latin1', 4, 8) !== 'ftyp') return fail(415, 'That file is not an MP4 video.');

  const next = await write(async tx => {
    // Guards concurrent requests for the same chunk: only the one that advances next_seq inserts.
    const [row] = await tx<{ next_seq: number }[]>`
      update upload_staging set next_seq = next_seq + 1, received = received + ${expected}, updated_at = now()
      where id = ${id} and next_seq = ${seq} and finishing_at is null returning next_seq`;
    if (row) await tx`insert into upload_chunks (upload_id, seq, data) values (${id}, ${seq}, ${data})`;
    return row?.next_seq;
  });
  if (next != null) return Response.json({ next });
  const [now] = await write(tx => tx<{ next_seq: number }[]>`select next_seq from upload_staging where id = ${id}`);
  return now ? Response.json({ next: now.next_seq }) : fail(410, 'This upload expired. Start again.');
}

export async function DELETE(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  if (id) await write(tx => tx`delete from upload_staging where id = ${id}`);
  return Response.json({});
}

/** Reads the body, giving up as soon as it exceeds `length`. Null unless exactly `length` bytes arrived. */
async function readExactly(request: Request, length: number) {
  const declared = request.headers.get('content-length');
  if (!request.body || (declared && Number(declared) !== length)) return null;
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true as const, value: undefined }));
    if (done) break;
    total += value.byteLength;
    if (total > length) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  return total === length ? Buffer.concat(parts, total) : null;
}

async function finish(id: string) {
  const save = await writer();
  const [upload] = await save(tx => tx<{ size: number; chunks: number }[]>`
    update upload_staging set finishing_at = now(), updated_at = now()
    where id = ${id} and received = size and (finishing_at is null or finishing_at < now() - ${FINISH_STALE}::interval)
    returning size::float8 as size, next_seq as chunks`);
  if (!upload) {
    // A retried finish that already succeeded.
    const [done] = await save(tx => tx<{ id: string; path: string }[]>`select id, path from manual_uploads where id = ${id}`);
    if (done) return Response.json(done);
    const [staged] = await save(tx => tx`select 1 from upload_staging where id = ${id}`);
    return staged ? fail(409, 'This upload is incomplete or already finishing.') : fail(410, 'This upload expired. Start again.');
  }

  let seq = 0;
  // Pull-based: Postgres is read one chunk at a time, only as fast as storage accepts bytes.
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (seq === upload.chunks) return controller.close();
      const [chunk] = await save(tx => tx<{ data: Buffer }[]>`select data from upload_chunks where upload_id = ${id} and seq = ${seq}`);
      // Cancelled mid-finish: fail the stream so a truncated file is never stored.
      if (!chunk) throw new Error('Upload was cancelled');
      seq++;
      controller.enqueue(chunk.data);
    },
  });

  let path: string;
  try {
    path = await store({ size: upload.size, body });
  } catch (error) {
    console.error(error);
    await save(tx => tx`update upload_staging set finishing_at = null where id = ${id}`);
    return fail(502, 'The video could not be stored. Try again.');
  }

  const name = path.slice(path.lastIndexOf('/') + 1);
  await save(async tx => {
    await tx`insert into manual_uploads (id, media_id, path, size) values (${id}, ${name}, ${path}, ${upload.size}) on conflict (id) do nothing`;
    await tx`delete from upload_staging where id = ${id}`;
    await sweep(tx);
  });
  return Response.json({ id, path });
}
