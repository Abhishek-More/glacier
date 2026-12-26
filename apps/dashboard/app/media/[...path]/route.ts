import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { ReadableStream } from 'node:stream/web';

// Serves stored videos and covers on installs without R2. Public on purpose: platforms and the publisher fetch without a session.
const SEGMENT = /^[\w-]+(\.(mp4|jpg))?$/;

/** The real file behind a path, or null when there is none inside the folder. */
async function locate(path: string[]) {
  const folder = process.env.UPLOAD_DIRECTORY;
  if (!folder || !/\.(mp4|jpg)$/.test(path.at(-1) ?? '') || !path.every(part => SEGMENT.test(part))) return null;
  try {
    const root = await realpath(/* turbopackIgnore: true */ folder);
    // Follows links before checking, so one that points out of the folder is not served.
    const file = await realpath(/* turbopackIgnore: true */ join(/* turbopackIgnore: true */ root, ...path));
    if (!file.startsWith(root + sep)) return null;
    const info = await stat(/* turbopackIgnore: true */ file);
    return info.isFile() && info.size ? { file, size: info.size } : null;
  } catch (error) {
    // Only a missing file is a 404. The publisher gives up on those but retries when the disk fails.
    if (['ENOENT', 'ENOTDIR', 'ENAMETOOLONG'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
    throw error;
  }
}

/** The first and last byte asked for, or null for the whole file: HTTP ignores ranges that are malformed or, here, multiple. */
function parseRange(header: string | null, size: number) {
  const [, first, last] = /^bytes=(\d*)-(\d*)$/i.exec(header ?? '') ?? [];
  if (!first && !last) return null;
  // bytes=-N is the last N bytes.
  if (!first) return { start: Math.max(size - Number(last), 0), end: size - 1 };
  if (last && Number(last) < Number(first)) return null;
  return { start: Number(first), end: last ? Math.min(Number(last), size - 1) : size - 1 };
}

export async function GET(request: Request, { params }: RouteContext<'/media/[...path]'>) {
  const found = await locate((await params).path);
  if (!found) return new Response('Not found', { status: 404 });
  const { file, size } = found;
  const range = parseRange(request.headers.get('range'), size);
  if (range && range.start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });

  const { start, end } = range ?? { start: 0, end: size - 1 };
  const body = request.method === 'HEAD' ? null : ReadableStream.from(createReadStream(/* turbopackIgnore: true */ file, { start, end }));
  return new Response(body as BodyInit | null, {
    status: range ? 206 : 200,
    headers: {
      // Next 16.5 drops Content-Length from route handlers, so the publisher reads the size from Content-Range.
      'Content-Type': file.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4', 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes',
      // Lets the cover picker read a frame when the dashboard is open at another address than MEDIA_URL.
      'Access-Control-Allow-Origin': '*',
      // Stored names are random and never reused.
      'Cache-Control': 'public, max-age=31536000, immutable',
      ...(range && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
    },
  });
}

export const HEAD = GET;
