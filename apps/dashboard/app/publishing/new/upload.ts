// Shared by the browser helper and the upload route. Chunks stay well under Vercel's 4.5 MB request body limit.
export const CHUNK_BYTES = 3 * 1024 * 1024;
// ponytail: chunks are staged in Postgres, so this cap (and STAGING_BYTES in the route) bounds Neon storage.
// Raise both together if longer videos are needed; finishing must still fit in the route's maxDuration.
export const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;
// YouTube's limit for covers.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
// Far more than a still of STILL_WIDTH needs.
export const MAX_STILL_BYTES = 256 * 1024;
// Sharp at the width of a day in the calendar, even on a dense screen.
const STILL_WIDTH = 360;
const ENDPOINT = '/publishing/new/upload';
const ATTEMPTS = 3;

// Retries network errors and 5xx/429 with a short backoff; 4xx messages are shown as is.
async function call<T>(url: string, init: RequestInit, attempts = 1): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, { ...init, cache: 'no-store' }).catch(() => null);
    init.signal?.throwIfAborted();
    if (response?.ok) return response.json();
    const transient = !response || response.status >= 500 || response.status === 429;
    if (transient && attempt < attempts) {
      await new Promise(resolve => setTimeout(resolve, attempt * 1000));
      continue;
    }
    if (!response) throw new Error('Upload interrupted. Check your connection and try again.');
    const body: { error?: string } | null = await response.json().catch(() => null);
    throw new Error(body?.error ?? `Upload failed (${response.status}). Try again.`);
  }
}

/** Stores a JPEG cover. */
export const uploadCover = (image: Blob) =>
  call<{ id: string; path: string }>(`${ENDPOINT}?cover=${image.size}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: image });

/** A picture from near the start of a video, cropped to `height` if given. Null when the browser can't play it in time, or once `signal` aborts. */
export async function frame(file: File, width: number, height?: number, signal?: AbortSignal) {
  const url = URL.createObjectURL(file);
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  const happens = (event: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    video.addEventListener(event, () => resolve(), { once: true });
    video.addEventListener('error', reject, { once: true });
    signal?.addEventListener('abort', reject, { once: true });
    setTimeout(reject, 8000);
    return promise;
  };
  try {
    await happens('loadedmetadata');
    // Phones load no picture until the video plays.
    await Promise.race([video.play().catch(() => {}), happens('playing')]);
    video.pause();
    const seeked = happens('seeked');
    video.currentTime = Math.min(0.5, video.duration / 2);
    await seeked;
    const canvas = Object.assign(document.createElement('canvas'), { width, height: height ?? Math.round(width * video.videoHeight / video.videoWidth) });
    const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
    const [w, h] = [video.videoWidth * scale, video.videoHeight * scale];
    canvas.getContext('2d')!.drawImage(video, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    return canvas;
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** The JPEG kept with an upload, or null: a video uploads fine without one. */
async function still(file: File, signal?: AbortSignal) {
  const canvas = await frame(file, STILL_WIDTH, undefined, signal);
  if (!canvas) return null;
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  canvas.toBlob(resolve, 'image/jpeg', 0.75);
  return promise;
}

/** Uploads an MP4 through the dashboard to video storage. Resolves to the manual_uploads row id and the video's public URL. */
export async function uploadVideo(file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal) {
  if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== 'video/mp4')) throw new Error('Choose an MP4 video.');
  if (!file.size) throw new Error('That file is empty.');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`Videos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);

  const { id, direct } = await call<{ id: string; direct?: { urls: string[]; partBytes: number } }>(ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, size: file.size, direct: true }),
  });
  const url = `${ENDPOINT}?id=${id}`;
  try {
    // Checked only once there is an id, so a cancelled upload is always deleted.
    signal?.throwIfAborted();
    // Drawn while the chunks upload, so it rarely adds a wait.
    const picture = still(file, signal).catch(() => null);
    const bytes = direct?.partBytes ?? CHUNK_BYTES;
    const chunks = Math.ceil(file.size / bytes);
    onProgress?.(0);
    // The server answers with the next chunk it expects, so a retried chunk that already landed is skipped.
    for (let seq = 0; seq < chunks;) {
      const body = file.slice(seq * bytes, (seq + 1) * bytes);
      if (direct) {
        await putPart(direct.urls[seq], body, signal);
        seq++;
      } else {
        ({ next: seq } = await call<{ next: number }>(`${url}&seq=${seq}`, { method: 'PUT', body, signal }, ATTEMPTS));
      }
      onProgress?.(Math.min(seq * bytes, file.size) / file.size);
    }
    // A browser still working on it by now doesn't hold up the video.
    const late = Promise.withResolvers<null>();
    setTimeout(late.resolve, 2000, null);
    const body = await Promise.race([picture, late.promise]);
    // A blob brings its own Content-Type and can be sent again. Null sends no body.
    return await call<{ id: string; path: string }>(url, { method: 'POST', body, signal }, direct ? ATTEMPTS : 1);
  } catch (error) {
    fetch(url, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}

// R2 returns an empty body. Retrying a part replaces only that part, never an already completed video.
async function putPart(url: string, body: Blob, signal?: AbortSignal) {
  for (let i = 0; i < ATTEMPTS; i++) {
    signal?.throwIfAborted();
    const response = await fetch(url, { method: 'PUT', body, signal, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' }).catch(() => null);
    signal?.throwIfAborted();
    if (response?.ok) return;
    if (response && response.status < 500 && response.status !== 429) break;
    if (i + 1 < ATTEMPTS) await new Promise(resolve => setTimeout(resolve, 1000 * (i + 1)));
  }
  throw new Error('R2 upload failed. Check your connection or ask the owner to check bucket CORS.');
}
