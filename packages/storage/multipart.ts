import { randomBytes } from 'node:crypto';
import {
  AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, DeleteObjectCommand,
  GetObjectCommand, ListObjectsV2Command, ListPartsCommand, S3Client, UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const PART = 8 * 1024 * 1024;
const {
  CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ACCESS_KEY: accessKeyId, CLOUDFLARE_SECRET_ACCESS_KEY: secretAccessKey,
  CLOUDFLARE_BUCKETNAME: Bucket, CLOUDFLARE_BUCKET_URL: base,
} = process.env;
const client = account && accessKeyId && secretAccessKey && Bucket && base ? new S3Client({
  endpoint: `https://${account}.r2.cloudflarestorage.com`, region: 'auto', forcePathStyle: true,
  credentials: { accessKeyId, secretAccessKey }, requestChecksumCalculation: 'WHEN_REQUIRED', maxAttempts: 2,
}) : null;

export const directUploads = () => !!client && process.env.R2_DIRECT_UPLOADS === '1';
const timeout = () => ({ abortSignal: AbortSignal.timeout(30000) });
const length = (size: number, i: number) => Math.min(PART, size - PART * i);

export async function startMultipart(size: number, Key = randomBytes(16).toString('hex') + '.mp4') {
  if (!client || !directUploads()) throw new Error('Direct uploads are disabled');
  const storage = client;
  if (!/^[a-f0-9]{32}\.mp4$/.test(Key)) throw new Error('Invalid storage key');
  const { UploadId } = await storage.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType: 'video/mp4' }), timeout());
  if (!UploadId) throw new Error('Missing upload session');
  try {
    const urls = await Promise.all(Array.from({ length: Math.ceil(size / PART) }, async (_, i) => {
      const url = await getSignedUrl(storage, new UploadPartCommand({
        Bucket, Key, UploadId, PartNumber: i + 1, ContentLength: length(size, i),
      }), { expiresIn: 1800, signableHeaders: new Set(['content-length']) });
      if (!new URL(url).searchParams.get('X-Amz-SignedHeaders')?.split(';').includes('content-length')) {
        throw new Error('Missing part size restriction');
      }
      return url;
    }));
    return { Key, UploadId, direct: { urls, partBytes: PART } };
  } catch (error) {
    await cancelMultipart(Key, UploadId).catch(() => {});
    throw error;
  }
}

function target(Key: string, UploadId: string) {
  if (!client || !/^[a-f0-9]{32}\.mp4$/.test(Key) || !UploadId) throw new Error('Invalid multipart session');
  return { storage: client, session: { Bucket, Key, UploadId } };
}

export async function cancelMultipart(Key: string, UploadId: string) {
  const { storage, session } = target(Key, UploadId);
  try {
    await storage.send(new AbortMultipartUploadCommand(session), timeout());
  } catch (error) {
    if (!(error instanceof Error && error.name === 'NoSuchUpload')) throw error;
  }
  // Completion may have succeeded before the process stopped. Only cancel an uncommitted reservation.
  await storage.send(new DeleteObjectCommand({ Bucket, Key }), timeout());
}

export async function finishMultipart(Key: string, UploadId: string, size: number) {
  const { storage, session } = target(Key, UploadId);
  try {
    // Use the storage service's exact ETags. An overwritten part invalidates completion.
    const list = await storage.send(new ListPartsCommand(session), timeout());
    if (list.IsTruncated || list.Parts?.length !== Math.ceil(size / PART)) throw new Error('Incomplete upload');
    const Parts = list.Parts.map(({ PartNumber, ETag, Size }, i) => {
      if (PartNumber !== i + 1 || !ETag || Size !== length(size, i)) throw new Error('Invalid part');
      return { PartNumber, ETag };
    });
    await storage.send(new CompleteMultipartUploadCommand({ ...session, MultipartUpload: { Parts } }), timeout());
  } catch (error) {
    // A retry after a lost completion response can still verify the object under this unique key.
    if (!(error instanceof Error && error.name === 'NoSuchUpload')) throw error;
  }
  const result = await storage.send(new GetObjectCommand({ Bucket, Key, Range: 'bytes=0-11' }), timeout());
  if (result.ContentRange !== `bytes 0-11/${size}` || result.ContentLength !== 12 || !result.Body) {
    if (result.Body && 'destroy' in result.Body) result.Body.destroy();
    throw new Error('Unexpected video size');
  }
  const start = await result.Body.transformToByteArray();
  if (Buffer.from(start).toString('latin1', 4, 8) !== 'ftyp') {
    await cancelMultipart(Key, UploadId);
    throw new Error('Invalid MP4');
  }
  return `${base!.replace(/\/+$/, '')}/${Key}`;
}

/** A partial listing must never replace the last successful storage audit. */
export async function inventory() {
  if (!client || !base) throw new Error('Missing R2 configuration');
  let token: string | undefined;
  const files: { path: string; bytes: number }[] = [];
  do {
    const result = await client.send(new ListObjectsV2Command({ Bucket, ContinuationToken: token }), timeout());
    for (const { Key, Size } of result.Contents ?? []) {
      if (!Key || Size == null) throw new Error('Incomplete storage listing');
      files.push({ path: base.replace(/\/+$/, '') + '/' + Key, bytes: Size });
    }
    token = result.NextContinuationToken;
    if (result.IsTruncated && !token) throw new Error('Incomplete storage listing');
  } while (token);
  return files;
}
