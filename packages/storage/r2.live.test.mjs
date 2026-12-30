import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { HeadObjectCommand, ListPartsCommand, S3Client } from '@aws-sdk/client-s3';

// Explicit fixture credentials only. Never inherit the deployment bucket or its keys.
await test('disposable R2 bucket accepts two signed parts, retry, completion, removal and abort',
  { skip: !process.env.R2_TEST_BUCKET }, async () => {
    const { R2_TEST_ACCOUNT: account, R2_TEST_BUCKET: Bucket, R2_TEST_KEY: accessKeyId,
      R2_TEST_SECRET: secretAccessKey, R2_TEST_ORIGIN: origin, R2_TEST_MP4: file } = process.env;
    assert.ok(account && accessKeyId && secretAccessKey && origin && file, 'Missing disposable bucket settings');
    assert.equal(new URL(origin).origin, origin);
    const video = await readFile(file);
    assert.ok(video.length > 8 * 1024 ** 2 && video.length <= 16 * 1024 ** 2, 'Choose an MP4 over 8 MiB and up to 16 MiB');
    assert.equal(video.toString('latin1', 4, 8), 'ftyp');
    Object.assign(process.env, {
      CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_BUCKETNAME: Bucket, CLOUDFLARE_ACCESS_KEY: accessKeyId,
      CLOUDFLARE_SECRET_ACCESS_KEY: secretAccessKey, CLOUDFLARE_BUCKET_URL: 'https://fixture.invalid', R2_DIRECT_UPLOADS: '1',
    });
    const { startMultipart, finishMultipart, cancelMultipart } = await import('./multipart.ts');
    const { remove } = await import('./index.ts');
    const s3 = new S3Client({ endpoint: `https://${account}.r2.cloudflarestorage.com`, region: 'auto',
      credentials: { accessKeyId, secretAccessKey }, forcePathStyle: true });
    try {
      for (const complete of [true, false]) {
        const { Key, UploadId, direct } = await startMultipart(video.length);
        let cleaned = false;
        try {
          const options = await fetch(direct.urls[0], { method: 'OPTIONS', redirect: 'error', signal: AbortSignal.timeout(30000),
            headers: { origin, 'Access-Control-Request-Method': 'PUT' } });
          assert.ok(options.ok && options.headers.get('access-control-allow-origin') === origin, 'Check R2 CORS');
          for (const i of complete ? [0, 0, 1] : [0]) {
            const result = await fetch(direct.urls[i], { method: 'PUT', redirect: 'error', headers: { origin },
              body: new Blob([video.subarray(i * direct.partBytes, (i + 1) * direct.partBytes)]), signal: AbortSignal.timeout(90000) });
            assert.ok(result.ok, 'Part upload failed with HTTP ' + result.status);
            assert.equal(result.headers.get('access-control-allow-origin'), origin);
          }
          if (complete) {
            const path = await finishMultipart(Key, UploadId, video.length);
            assert.equal((await s3.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength, video.length);
            await remove(path);
          } else {
            await cancelMultipart(Key, UploadId);
            await assert.rejects(s3.send(new ListPartsCommand({ Bucket, Key, UploadId })), { name: 'NoSuchUpload' });
          }
          await assert.rejects(s3.send(new HeadObjectCommand({ Bucket, Key })), e => e.$metadata?.httpStatusCode === 404);
          cleaned = true;
        } finally {
          if (!cleaned) await cancelMultipart(Key, UploadId);
        }
      }
    } finally {
      s3.destroy();
    }
  });
