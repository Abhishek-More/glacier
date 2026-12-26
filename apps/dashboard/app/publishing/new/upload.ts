// Shared by the browser helper and the upload route. Chunks stay well under Vercel's 4.5 MB request body limit.
export const CHUNK_BYTES = 3 * 1024 * 1024;
// ponytail: chunks are staged in Postgres, so this cap (and STAGING_BYTES in the route) bounds Neon storage.
// Raise both together if longer videos are needed; finishing must still fit in the route's maxDuration.
export const MAX_UPLOAD_BYTES = 256 * 1024 * 1024;
// YouTube's limit for covers.
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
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

/** Uploads an MP4 through the dashboard to video storage. Resolves to the manual_uploads row id and the video's public URL. */
export async function uploadVideo(file: File, onProgress?: (fraction: number) => void, signal?: AbortSignal) {
  if (!/\.mp4$/i.test(file.name) || (file.type && file.type !== 'video/mp4')) throw new Error('Choose an MP4 video.');
  if (!file.size) throw new Error('That file is empty.');
  if (file.size > MAX_UPLOAD_BYTES) throw new Error(`Videos must be ${MAX_UPLOAD_BYTES / 1024 / 1024} MB or smaller.`);

  const { id } = await call<{ id: string }>(ENDPOINT, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: file.name, size: file.size }),
  });
  const url = `${ENDPOINT}?id=${id}`;
  try {
    // Checked only once there is an id, so a cancelled upload is always deleted.
    signal?.throwIfAborted();
    const chunks = Math.ceil(file.size / CHUNK_BYTES);
    onProgress?.(0);
    // The server answers with the next chunk it expects, so a retried chunk that already landed is skipped.
    for (let seq = 0; seq < chunks;) {
      const body = file.slice(seq * CHUNK_BYTES, (seq + 1) * CHUNK_BYTES);
      ({ next: seq } = await call<{ next: number }>(`${url}&seq=${seq}`, { method: 'PUT', body, signal }, ATTEMPTS));
      onProgress?.(Math.min(seq * CHUNK_BYTES, file.size) / file.size);
    }
    return await call<{ id: string; path: string }>(url, { method: 'POST', signal });
  } catch (error) {
    fetch(url, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}
