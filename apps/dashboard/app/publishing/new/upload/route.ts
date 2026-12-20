import type postgres from 'postgres';
import { postiz, PostizError } from '../../../../lib/postiz';
import { requireWrite, writeDb } from '../../../../lib/studio';
import { CHUNK_BYTES, MAX_UPLOAD_BYTES } from '../upload';

// Chunked MP4 upload: POST {name,size} starts, PUT ?id&seq stores chunks in order, POST ?id streams the staged
// bytes to Postiz and records the verified media in manual_uploads, DELETE ?id cancels.
// Finishing streams up to MAX_UPLOAD_BYTES from Postgres to Postiz, one chunk in memory at a time.
export const maxDuration = 300;

// ponytail: all staged bytes together, so at most two full-size uploads at once; abandoned rows are only swept when
// an upload starts or finishes. Add a scheduled sweep if uploads become rare and Neon storage tight.
const STAGING_BYTES = 2 * MAX_UPLOAD_BYTES;
const ABANDONED = '1 hour';
// A finish that crashed mid-stream can be retried once Vercel has certainly killed it.
const FINISH_STALE = '6 minutes';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fail = (status: number, error: string) => Response.json({ error }, { status });

async function guard(request: Request) {
  try {
    await requireWrite();
  } catch {
    return { denied: fail(403, 'Unlock the dashboard to upload videos.'), id: null };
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
  const sql = writeDb();
  if (new URL(request.url).searchParams.has('id')) return id ? finish(sql, id) : fail(400, 'Unknown upload.');

  const input: { name?: unknown; size?: unknown } | null = await request.json().catch(() => null);
  const size = input?.size, raw = input?.name;
  if (typeof raw !== 'string' || !/\.mp4$/i.test(raw)) return fail(400, 'Choose an MP4 video.');
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1024) return fail(400, 'That file is too small to be a video.');
  if (size > MAX_UPLOAD_BYTES) return fail(413, `Videos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);
  // Safe in a multipart header: no quotes, slashes or line breaks.
  const name = `${raw.slice(0, -4).replace(/[^\w.\- ]+/g, '_').slice(0, 90) || 'video'}.mp4`;

  const started = await sql.begin(async tx => {
    // Serializes starts so concurrent uploads cannot overshoot the staging budget.
    await tx`select pg_advisory_xact_lock(hashtext('upload_staging'))`;
    await sweep(tx);
    const [{ staged }] = await tx<{ staged: number }[]>`select coalesce(sum(size), 0)::float8 as staged from upload_staging`;
    if (staged + size > STAGING_BYTES) return null;
    const [row] = await tx<{ id: string }[]>`insert into upload_staging (name, size) values (${name}, ${size}) returning id`;
    return row.id;
  });
  return started
    ? Response.json({ id: started })
    : fail(429, 'Another upload is in progress. Try again when it finishes.');
}

/** Stores chunk ?seq. Answers with the next chunk expected, so retries of a chunk that already landed are no-ops. */
export async function PUT(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  const raw = new URL(request.url).searchParams.get('seq') ?? '';
  const seq = Number(raw);
  if (!id || !/^\d{1,6}$/.test(raw)) return fail(400, 'Unknown upload.');
  const sql = writeDb();
  const [upload] = await sql<{ size: number; next_seq: number; finishing: boolean }[]>`
    select size::float8 as size, next_seq, finishing_at is not null as finishing from upload_staging where id = ${id}`;
  if (!upload) return fail(410, 'This upload expired. Start again.');
  if (seq < upload.next_seq) return Response.json({ next: upload.next_seq });
  if (seq > upload.next_seq) return fail(409, 'Chunks arrived out of order. Start again.');
  if (upload.finishing) return fail(409, 'This upload is already finishing.');

  const expected = Math.min(CHUNK_BYTES, upload.size - seq * CHUNK_BYTES);
  if (expected <= 0) return fail(400, 'Unknown upload chunk.');
  const data = await readExactly(request, expected);
  if (!data) return fail(400, 'Upload chunk was cut short or too long. Try again.');
  if (seq === 0 && data.toString('latin1', 4, 8) !== 'ftyp') return fail(415, 'That file is not an MP4 video.');

  const next = await sql.begin(async tx => {
    // Guards concurrent requests for the same chunk: only the one that advances next_seq inserts.
    const [row] = await tx<{ next_seq: number }[]>`
      update upload_staging set next_seq = next_seq + 1, received = received + ${expected}, updated_at = now()
      where id = ${id} and next_seq = ${seq} and finishing_at is null returning next_seq`;
    if (row) await tx`insert into upload_chunks (upload_id, seq, data) values (${id}, ${seq}, ${data})`;
    return row?.next_seq;
  });
  if (next != null) return Response.json({ next });
  const [now] = await sql<{ next_seq: number }[]>`select next_seq from upload_staging where id = ${id}`;
  return now ? Response.json({ next: now.next_seq }) : fail(410, 'This upload expired. Start again.');
}

export async function DELETE(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  if (id) await writeDb()`delete from upload_staging where id = ${id}`;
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

async function finish(sql: postgres.Sql, id: string) {
  const [upload] = await sql<{ name: string; chunks: number }[]>`
    update upload_staging set finishing_at = now(), updated_at = now()
    where id = ${id} and received = size and (finishing_at is null or finishing_at < now() - ${FINISH_STALE}::interval)
    returning name, next_seq as chunks`;
  if (!upload) {
    // A retried finish that already succeeded.
    const [done] = await sql<{ id: string; path: string }[]>`select id, path from manual_uploads where id = ${id}`;
    if (done) return Response.json(done);
    const [staged] = await sql`select 1 from upload_staging where id = ${id}`;
    return staged ? fail(409, 'This upload is incomplete or already finishing.') : fail(410, 'This upload expired. Start again.');
  }

  const boundary = `glacier-${crypto.randomUUID()}`;
  const encoder = new TextEncoder();
  let seq = 0;
  // Pull-based: Postgres is read one chunk at a time, only as fast as Postiz accepts bytes.
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
        `filename="${upload.name}"\r\nContent-Type: video/mp4\r\n\r\n`));
    },
    async pull(controller) {
      if (seq === upload.chunks) {
        controller.enqueue(encoder.encode(`\r\n--${boundary}--\r\n`));
        controller.close();
        return;
      }
      const [chunk] = await sql<{ data: Buffer }[]>`select data from upload_chunks where upload_id = ${id} and seq = ${seq}`;
      // Cancelled mid-finish: abort the request so Postiz never stores a truncated file.
      if (!chunk) throw new Error('Upload was cancelled');
      seq++;
      controller.enqueue(chunk.data);
    },
  });

  let media: { id?: unknown; path?: unknown };
  try {
    media = await postiz('upload', {
      method: 'POST', body, headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
      signal: AbortSignal.timeout((maxDuration - 20) * 1000),
    });
  } catch (error) {
    console.error(error);
    await sql`update upload_staging set finishing_at = null where id = ${id}`;
    return error instanceof PostizError && error.status < 500
      ? fail(422, 'Postiz rejected this video. Check that it is a valid MP4 and try again.')
      : fail(502, 'Postiz did not accept the upload. Try again.');
  }

  if (typeof media.id !== 'string' || !media.id || !mp4Url(media.path)) {
    await sql`delete from upload_staging where id = ${id}`;
    return fail(422, 'Postiz did not store this file as an MP4 video.');
  }
  const path = media.path as string;
  await sql.begin(async tx => {
    await tx`insert into manual_uploads (id, media_id, path) values (${id}, ${media.id as string}, ${path}) on conflict (id) do nothing`;
    await tx`delete from upload_staging where id = ${id}`;
    await sweep(tx);
  });
  return Response.json({ id, path });
}

/** Postiz media URLs: HTTPS, or HTTP on loopback for a local Postiz. */
function mp4Url(value: unknown) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    return (local || url.protocol === 'https:') && url.pathname.toLowerCase().endsWith('.mp4');
  } catch {
    return false;
  }
}
