import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';

const {
  CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ACCESS_KEY: accessKey, CLOUDFLARE_SECRET_ACCESS_KEY: secret,
  CLOUDFLARE_BUCKETNAME: bucket, CLOUDFLARE_BUCKET_URL: bucketUrl, UPLOAD_DIRECTORY: directory, MEDIA_URL: mediaUrl,
} = process.env;
const r2 = account && accessKey && secret && bucket && bucketUrl ? { account, accessKey, secret, bucket } : null;
const publicUrl = r2 ? bucketUrl : directory && mediaUrl;
// 256 MB has to fit, and so does saving the result before a Vercel function is stopped at 300 seconds.
const TIMEOUT_MS = 280_000;

type R2 = NonNullable<typeof r2>;
type Body = ReadableStream<Uint8Array>;

/** Whether R2 or a local folder is configured. */
export const storageReady = () => !!publicUrl;

export const storageBucket = () => r2 ? r2.account + '/' + r2.bucket : null;
export function storagePath(kind: 'mp4' | 'jpg') {
  if (!publicUrl) throw new Error('Media storage is not configured.');
  return publicUrl.replace(/\/+$/, '') + '/' + randomBytes(16).toString('hex') + '.' + kind;
}

/** Stores an MP4, or a JPEG cover, under a new random name and returns its public URL. Throws unless exactly `size` bytes were stored. */
export async function store(file: { size: number; body: Body | Blob }, kind: 'mp4' | 'jpg' = 'mp4', path = storagePath(kind)): Promise<string> {
  if (!publicUrl) {
    throw new Error('Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ACCESS_KEY, CLOUDFLARE_SECRET_ACCESS_KEY, CLOUDFLARE_BUCKETNAME and CLOUDFLARE_BUCKET_URL, or UPLOAD_DIRECTORY and MEDIA_URL');
  }
  const key = path.slice(path.lastIndexOf('/') + 1);
  if (!/^[a-f0-9]{32}\.(mp4|jpg)$/.test(key) || !key.endsWith('.' + kind) ||
      path !== publicUrl.replace(/\/+$/, '') + '/' + key) throw new Error('Invalid storage reservation');
  // fetch adds its own Content-Length to a Blob, which would double ours.
  const body = file.body instanceof Blob ? file.body.stream() : file.body;
  const type = kind === 'jpg' ? 'image/jpeg' : 'video/mp4';
  // Content-Length makes fetch fail when the stream is shorter or longer, so a cut-short file is never stored.
  await (r2 ? request(r2, 'PUT', key, { 'Content-Type': type }, { body, duplex: 'half', headers: { 'Content-Length': String(file.size) } })
    : toFolder(directory!, key, file.size, body));
  return `${publicUrl.replace(/\/+$/, '')}/${key}`;
}

/** Deletes a file store() returned. Fine if it is already gone. */
export async function remove(url: string) {
  const key = url.slice(url.lastIndexOf('/') + 1);
  // Only names store() makes, or the ten letters and digits Postiz used before it, so nothing else in the bucket or folder can be deleted.
  if (!publicUrl || url !== publicUrl.replace(/\/+$/, '') + '/' + key || !/^([0-9a-f]{32}|[0-9A-Za-z]{10})\.(mp4|jpg)$/.test(key)) throw new Error('Not a stored file');
  await (r2 ? request(r2, 'DELETE', key) : rm(`${directory}/${key}`, { force: true }));
}

const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest();

/** One request signed with AWS Signature Version 4, which R2's S3 API expects. The signature covers `extra`. */
async function request({ account, accessKey, secret, bucket }: R2, method: 'PUT' | 'DELETE', key: string, extra: Record<string, string> = {}, init: Record<string, unknown> & { headers?: Record<string, string> } = {}) {
  const url = new URL(`https://${account}.r2.cloudflarestorage.com/${bucket}/${key}`);
  const time = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const day = time.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const headers = { ...extra, 'X-Amz-Content-Sha256': 'UNSIGNED-PAYLOAD', 'X-Amz-Date': time };
  // The signature covers these headers in lower case and alphabetical order.
  const signed = Object.entries({ ...headers, Host: url.host }).map(([name, value]) => [name.toLowerCase(), value]).sort(([a], [b]) => a < b ? -1 : 1);
  const names = signed.map(([name]) => name).join(';');
  // The empty line after the path is the query string, and the one before the names ends the header list.
  const canonical = [method, url.pathname, '', ...signed.map(([name, value]) => `${name}:${value}`), '', names, 'UNSIGNED-PAYLOAD'].join('\n');
  const toSign = ['AWS4-HMAC-SHA256', time, scope, createHash('sha256').update(canonical).digest('hex')].join('\n');
  const signingKey = ['auto', 's3', 'aws4_request'].reduce<Buffer>(hmac, hmac(`AWS4${secret}`, day));
  const signature = hmac(signingKey, toSign).toString('hex');

  const response = await fetch(url, {
    ...init, method, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      ...headers, ...init.headers,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${names}, Signature=${signature}`,
    },
  } as RequestInit);
  await response.body?.cancel();
  if (!response.ok) throw new Error(`Storage refused the file (${response.status})`);
}

/** Written under a temporary name first, so an unfinished file is never served. */
async function toFolder(directory: string, key: string, size: number, body: Body) {
  // ponytail: a crash mid-write leaves its .partial file behind. Sweep old ones if they ever fill the disk.
  const file = `${directory}/${key}`, partial = `${file}.partial`;
  await mkdir(directory, { recursive: true });
  try {
    await writeFile(partial, body, { flush: true });
    if ((await stat(/* turbopackIgnore: true */ partial)).size !== size) throw new Error('The file did not arrive whole');
    await rename(partial, file);
  } catch (error) {
    await rm(partial, { force: true });
    throw error;
  }
}
