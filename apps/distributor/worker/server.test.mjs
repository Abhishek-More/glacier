import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { worker } from './server.mjs';
import { runJob } from '../jobs.ts';

await test('the timer contract authenticates before opening the database', async t => {
  process.env.CRON_SECRET = 'test-only';
  let reads = 0;
  const db = () => { reads++; throw new Error('private'); };
  const server = worker(db).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const call = (path, token = 'test-only', method = 'GET') => fetch('http://127.0.0.1:' + server.address().port + path,
    { method, headers: { Authorization: 'Bearer ' + token } });
  assert.equal((await call('/healthz')).status, 200);
  assert.equal((await call('/cron/publish', 'bad')).status, 401);
  assert.equal((await call('/cron/publish', 'test-only', 'POST')).status, 405);
  assert.equal((await call('/cron/constructor')).status, 404);
  assert.equal(reads, 0);
  const response = await call('/cron/publish');
  assert.equal(response.status, 500);
  assert.doesNotMatch(await response.text(), /private/);
  assert.equal(reads, 1);
  const request = new Request('http://local/cron/publish', { headers: { Authorization: 'Bearer test-only' } });
  const success = await runJob(request, 'publish', db, async ms => ({ ms, published: 1 }));
  assert.deepEqual(await success.json(), { ms: 270000, published: 1 });
  delete process.env.CRON_SECRET;
  assert.equal((await call('/cron/publish')).status, 503);
});
