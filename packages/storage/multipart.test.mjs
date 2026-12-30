import assert from 'node:assert/strict';
import test from 'node:test';
import { S3Client } from '@aws-sdk/client-s3';

Object.assign(process.env, {
  CLOUDFLARE_ACCOUNT_ID: 'test', CLOUDFLARE_ACCESS_KEY: 'test', CLOUDFLARE_SECRET_ACCESS_KEY: 'test',
  CLOUDFLARE_BUCKETNAME: 'test-bucket', CLOUDFLARE_BUCKET_URL: 'https://media.example.org/', R2_DIRECT_UPLOADS: '1',
});
const { startMultipart, finishMultipart, cancelMultipart, directUploads } = await import('./multipart.ts');

await test('real signing, part lengths, lost completion, validation and abort with simulated storage', async t => {
  const calls = [];
  const part = 8 * 1024 * 1024, size = part + 1024;
  let last = 1024, completed = false, valid = true;
  t.mock.method(S3Client.prototype, 'send', async command => {
    const name = command.constructor.name;
    calls.push(name);
    if (name === 'CreateMultipartUploadCommand') return { UploadId: 'one' };
    if (name === 'ListPartsCommand') {
      if (completed) throw Object.assign(new Error(), { name: 'NoSuchUpload' });
      return { Parts: [part, last].map((Size, i) => ({ PartNumber: i + 1, ETag: String(i + 1), Size })) };
    }
    if (name === 'CompleteMultipartUploadCommand') {
      assert.equal(command.input.MultipartUpload.Parts.length, 2);
      completed = true;
      return {};
    }
    if (name === 'GetObjectCommand') {
      assert.equal(command.input.Range, 'bytes=0-11');
      return { ContentLength: 12, ContentRange: 'bytes 0-11/' + size,
        Body: { transformToByteArray: async () => Buffer.from(valid ? '0000ftypisom' : '0000bad!isom') } };
    }
    assert.ok(['AbortMultipartUploadCommand', 'DeleteObjectCommand'].includes(name));
    return {};
  });
  const { Key, UploadId, direct } = await startMultipart(size);
  assert.equal(direct.urls.length, 2);
  for (const [i, url] of direct.urls.entries()) {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, 'test.r2.cloudflarestorage.com');
    assert.equal(parsed.searchParams.get('partNumber'), String(i + 1));
    assert.equal(parsed.searchParams.get('uploadId'), 'one');
    assert.match(parsed.searchParams.get('X-Amz-SignedHeaders'), /content-length/);
  }
  last++;
  await assert.rejects(finishMultipart(Key, UploadId, size), /Invalid part/);
  assert.equal(completed, false);
  last--;
  const url = await finishMultipart(Key, UploadId, size);
  assert.equal(url, 'https://media.example.org/' + Key);
  assert.equal(await finishMultipart(Key, UploadId, size), url);
  valid = false;
  await assert.rejects(finishMultipart(Key, UploadId, size), /Invalid MP4/);
  assert.deepEqual(calls.slice(-2), ['AbortMultipartUploadCommand', 'DeleteObjectCommand']);
  await assert.rejects(cancelMultipart('../other', UploadId), /Invalid multipart/);
  delete process.env.R2_DIRECT_UPLOADS;
  assert.equal(directUploads(), false);
});

await test('inventory traverses all pages and rejects an incomplete scan', async t => {
  const { inventory } = await import('./multipart.ts');
  let corrupt = false;
  t.mock.method(S3Client.prototype, 'send', async command => {
    assert.equal(command.constructor.name, 'ListObjectsV2Command');
    if (command.input.ContinuationToken === 'more') return { Contents: [{ Key: 'second', Size: 22 }] };
    return { Contents: [{ Key: 'first', Size: 11 }], IsTruncated: true, NextContinuationToken: corrupt ? undefined : 'more' };
  });
  assert.deepEqual(await inventory(), [
    { path: 'https://media.example.org/first', bytes: 11 },
    { path: 'https://media.example.org/second', bytes: 22 },
  ]);
  corrupt = true;
  await assert.rejects(inventory(), /Incomplete/);
});
