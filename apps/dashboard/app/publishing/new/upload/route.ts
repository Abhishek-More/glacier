import { setTimeout as sleep } from 'node:timers/promises';
import { and, eq, gt, isNotNull, isNull, lt, or, sql, type Tx } from '@glacier/database';
import { manual_uploads, upload_chunks, upload_staging } from '@glacier/database/schema';
import { remove, storageReady, store } from '@glacier/storage';
import { cancelMultipart, directUploads, finishMultipart, startMultipart } from '@glacier/storage/multipart';
import { write, writer } from '../../../../lib/data';
import { requireWrite } from '../../../../lib/studio';
import { CHUNK_BYTES, MAX_COVER_BYTES, MAX_STILL_BYTES, MAX_UPLOAD_BYTES } from '../upload';

// Chunked MP4 upload: POST {name,size} starts, PUT ?id&seq stores chunks in order, POST ?id streams the staged
// bytes to video storage and records the stored file in manual_uploads, with a still of it when the body is a JPEG, DELETE ?id cancels.
// POST ?cover=<size> stores a JPEG in one go.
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
    await requireWrite('contributor');
  } catch (error) {
    return { denied: fail(403, (error as Error).message), id: null };
  }
  const id = new URL(request.url).searchParams.get('id');
  return { denied: null, id: id && UUID.test(id) ? id : null };
}

// The hourly worker must abort expired multipart sessions before releasing them.
const sweep = (tx: Tx) => tx.delete(upload_staging).where(and(isNull(upload_staging.multipart_id),
  lt(upload_staging.updated_at, sql`now() - ${ABANDONED}::interval`)));

/** Why `size` more bytes don't fit in this workspace, or null. Locks, so uploads starting together can't overshoot. */
async function full(tx: Tx, size: number, what: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('upload_staging' || current_workspace()))`);
  await sweep(tx);
  const [{ room, limit }] = await tx.execute<{ room: number | null; limit: number }>(sql`select storage_limit::float8 as limit,
    case when not studio then storage_limit - (select coalesce(sum(size), 0) from manual_uploads)
      - (select coalesce(sum(size), 0) from upload_staging) end::float8 as room from workspaces`);
  return room === null || size <= room ? null
    : `This ${what} doesn’t fit in your ${(limit / 1024 ** 3).toFixed(1).replace('.0', '')} GB of storage. Glacier deletes unused videos after a week, and the rest 30 days after they’re posted. Deleting old drafts and failed posts frees theirs sooner.`;
}

/** Starts an upload, or finishes one when ?id is given. */
export async function POST(request: Request) {
  const { denied, id: requested } = await guard(request);
  if (denied) return denied;
  if (new URL(request.url).searchParams.has('id')) return requested ? finish(requested, await readStill(request)) : fail(400, 'Unknown upload.');
  if (!storageReady()) return fail(503, 'Video storage is not set up. Add the R2 keys or an upload folder.');
  const cover = new URL(request.url).searchParams.get('cover');
  if (cover !== null) return storeCover(request, Number(cover));

  const input: { name?: unknown; size?: unknown; direct?: unknown } | null = await request.json().catch(() => null);
  const size = input?.size, raw = input?.name;
  if (typeof raw !== 'string' || !/\.mp4$/i.test(raw)) return fail(400, 'Choose an MP4 video.');
  if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 1024) return fail(400, 'That file is too small to be a video.');
  if (size > MAX_UPLOAD_BYTES) return fail(413, `Videos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);
  // Fits upload_staging.name, without characters Postgres can't store.
  const name = `${raw.slice(0, -4).replace(/[^\w.\- ]+/g, '_').slice(0, 90) || 'video'}.mp4`;

  const started = await write(async (tx): Promise<{ id: string } | { error: string }> => {
    const problem = await full(tx, size, 'video');
    const [{ staged }] = await tx.select({ staged: sql<number>`coalesce(sum(${upload_staging.size}), 0)::float8` }).from(upload_staging);
    if (staged + size > STAGING_BYTES) return { error: 'Another upload is in progress. Try again when it finishes.' };
    if (problem) return { error: problem };
    const [row] = await tx.insert(upload_staging).values({ name, size }).returning({ id: upload_staging.id });
    return row;
  });
  if ('error' in started) return fail(429, started.error);
  const { id } = started;
  if (input?.direct !== true || !directUploads()) return Response.json({ id });
  let session;
  try {
    session = await startMultipart(size);
    const { Key, UploadId, direct } = session;
    const result = await write(async tx => tx.update(upload_staging).set({ object_key: Key, multipart_id: UploadId })
      .where(and(eq(upload_staging.id, id), eq(upload_staging.next_seq, 0))));
    if (!result.count) throw new Error('Upload expired');
    return Response.json({ id, direct }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    if (session) await cancelMultipart(session.Key, session.UploadId).catch(() => {});
    await write(async tx => tx.delete(upload_staging).where(eq(upload_staging.id, id)));
    return fail(502, 'Could not start the R2 upload. Try again.');
  }
}

async function storeCover(request: Request, size: number) {
  if (!Number.isSafeInteger(size) || size < 1) return fail(400, 'Choose an image.');
  if (size > MAX_COVER_BYTES) return fail(413, `Covers must be ${MAX_COVER_BYTES / 1024 / 1024} MB or smaller.`);
  const data = await readExactly(request, size);
  if (!data) return fail(400, 'The image was cut short. Try again.');
  if (data.toString('hex', 0, 3) !== 'ffd8ff') return fail(415, 'That file is not a JPEG image.');
  const problem = await write(tx => full(tx, size, 'image'));
  if (problem) return fail(429, problem);
  let path: string;
  try {
    path = await store({ size, body: new Blob([new Uint8Array(data)]) }, 'jpg');
  } catch (error) {
    console.error(error);
    return fail(502, 'The image could not be stored. Try again.');
  }
  // ponytail: covers stored at the same moment can pass the limit by their own size. Reserve the space first if that ever matters.
  const [row] = await write(async tx => tx.insert(manual_uploads).values({ media_id: path.slice(path.lastIndexOf('/') + 1), path, size, kind: 'cover' })
    .returning({ id: manual_uploads.id }));
  return Response.json({ id: row.id, path });
}

/** Stores chunk ?seq. Answers with the next chunk expected, so retries of a chunk that already landed are no-ops. */
export async function PUT(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  const raw = new URL(request.url).searchParams.get('seq') ?? '';
  const seq = Number(raw);
  if (!id || !/^\d{1,6}$/.test(raw)) return fail(400, 'Unknown upload.');
  const [upload] = await write(async tx => tx.select({
    size: upload_staging.size, next_seq: upload_staging.next_seq, finishing: sql<boolean>`${upload_staging.finishing_at} is not null`,
  }).from(upload_staging).where(and(eq(upload_staging.id, id), isNull(upload_staging.multipart_id))));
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
    const [row] = await tx.update(upload_staging).set({
      next_seq: sql`${upload_staging.next_seq} + 1`, received: sql`${upload_staging.received} + ${expected}`, updated_at: sql`now()`,
    }).where(and(eq(upload_staging.id, id), eq(upload_staging.next_seq, seq), isNull(upload_staging.multipart_id), isNull(upload_staging.finishing_at))).returning({ next_seq: upload_staging.next_seq });
    if (row) await tx.insert(upload_chunks).values({ upload_id: id, seq, data });
    return row?.next_seq;
  });
  if (next != null) return Response.json({ next });
  const [now] = await write(async tx => tx.select({ next_seq: upload_staging.next_seq }).from(upload_staging).where(eq(upload_staging.id, id)));
  return now ? Response.json({ next: now.next_seq }) : fail(410, 'This upload expired. Start again.');
}

export async function DELETE(request: Request) {
  const { denied, id } = await guard(request);
  if (denied) return denied;
  if (id) {
    // Expire first so finish cannot race cancellation. The hourly sweep retries failed storage calls.
    const [row] = await write(async tx => tx.update(upload_staging).set({ updated_at: sql`now() - interval '2 hours'` })
      .where(and(eq(upload_staging.id, id), isNotNull(upload_staging.multipart_id), isNull(upload_staging.finishing_at)))
      .returning({ key: upload_staging.object_key, session: upload_staging.multipart_id }));
    if (row?.key && row.session) {
      try {
        await cancelMultipart(row.key, row.session);
      } catch {
        return fail(502, 'Storage cleanup will retry automatically.');
      }
    }
    await write(async tx => tx.delete(upload_staging).where(and(eq(upload_staging.id, id), isNull(upload_staging.finishing_at),
      row ? eq(upload_staging.multipart_id, row.session!) : isNull(upload_staging.multipart_id))));
  }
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

/** The JPEG that may come with a finish. A missing or broken one is no reason to lose the video. */
async function readStill(request: Request) {
  const size = Number(request.headers.get('content-length'));
  if (!(size > 0 && size <= MAX_STILL_BYTES)) return null;
  const data = await readExactly(request, size);
  return data?.toString('hex', 0, 3) === 'ffd8ff' ? data : null;
}

/** Stores a still and returns its URL, or null. Gives up early, because the video before it may have used most of maxDuration. */
async function storeStill(data: Buffer) {
  try {
    // ponytail: one that lands after this is left behind. Give store() a timeout if that ever adds up.
    return await Promise.race([
      store({ size: data.length, body: new Blob([new Uint8Array(data)]) }, 'jpg'),
      sleep(10_000).then(() => { throw new Error('Storing the still took too long'); }),
    ]);
  } catch (error) {
    console.error(error);
    return null;
  }
}

async function finish(id: string, image: Buffer | null) {
  const save = await writer();
  const [upload] = await save(async tx => tx.update(upload_staging).set({ finishing_at: sql`now()`, updated_at: sql`now()` }).where(and(
    eq(upload_staging.id, id), or(eq(upload_staging.received, upload_staging.size),
      and(isNotNull(upload_staging.multipart_id), gt(upload_staging.updated_at, sql`now() - interval '1 hour'`))),
    or(isNull(upload_staging.finishing_at), lt(upload_staging.finishing_at, sql`now() - ${FINISH_STALE}::interval`)),
  )).returning({ key: upload_staging.object_key, session: upload_staging.multipart_id, name: upload_staging.name, size: upload_staging.size, chunks: upload_staging.next_seq }));
  if (!upload) {
    // A retried finish that already succeeded.
    const [done] = await save(async tx => tx.select({ id: manual_uploads.id, path: manual_uploads.path }).from(manual_uploads).where(eq(manual_uploads.id, id)));
    if (done) return Response.json(done);
    const [staged] = await save(async tx => tx.select({ id: upload_staging.id }).from(upload_staging).where(eq(upload_staging.id, id)));
    return staged ? fail(409, 'This upload is incomplete or already finishing.') : fail(410, 'This upload expired. Start again.');
  }

  let seq = 0;
  // Pull-based: Postgres is read one chunk at a time, only as fast as storage accepts bytes.
  const staged = () => new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (seq === upload.chunks) return controller.close();
      const [chunk] = await save(async tx => tx.select({ data: sql<Buffer>`${upload_chunks.data}` }).from(upload_chunks)
        .where(and(eq(upload_chunks.upload_id, id), eq(upload_chunks.seq, seq))));
      // Cancelled mid-finish: fail the stream so a truncated file is never stored.
      if (!chunk) throw new Error('Upload was cancelled');
      seq++;
      controller.enqueue(chunk.data);
    },
  });

  let path: string;
  try {
    path = upload.key && upload.session ? await finishMultipart(upload.key, upload.session, upload.size)
      : await store({ size: upload.size, body: staged() });
  } catch {
    console.error('Video storage failed');
    await save(async tx => tx.update(upload_staging).set({ finishing_at: null }).where(eq(upload_staging.id, id)));
    return fail(502, 'The video could not be stored. Try again.');
  }

  const still = image && await storeStill(image);
  const name = path.slice(path.lastIndexOf('/') + 1), size = upload.size + (still ? image.length : 0);
  const saved = await save(async tx => {
    const { count } = await tx.insert(manual_uploads).values({ id, media_id: name, path, size, still_url: still, name: upload.name }).onConflictDoNothing({ target: manual_uploads.id });
    await tx.delete(upload_staging).where(eq(upload_staging.id, id));
    await sweep(tx);
    return count > 0;
  });
  // Another finish saved this upload first, with its own still.
  if (still && !saved) await remove(still).catch(console.error);
  return Response.json({ id, path });
}
