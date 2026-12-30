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
  assert.ok(reads, 'the secret was right, so it was opened');
  const request = new Request('http://local/cron/publish', { headers: { Authorization: 'Bearer test-only' } });
  const success = await runJob(request, 'publish', db, async ms => ({ ms, published: 1 }));
  assert.deepEqual(await success.json(), { ms: 270000, published: 1 });
  delete process.env.CRON_SECRET;
  assert.equal((await call('/cron/publish')).status, 503);
});

await test('a failed job is visible to the timer on both new and old hosts', async t => {
  const { default: timer } = await import('../../timer/index.mjs');
  const env = { GLACIER_URL: 'http://worker', CRON_SECRET: 'local' };
  process.env.CRON_SECRET = env.CRON_SECRET;
  t.after(() => { delete process.env.CRON_SECRET; });
  const req = new Request(env.GLACIER_URL, { headers: { authorization: 'Bearer local' } });
  const failure = await runJob(req, 'publish', () => {}, async () => ({ ok: false }));
  assert.equal(failure.status, 503);
  let status = 200;
  t.mock.method(globalThis, 'fetch', async url => url.pathname === '/cron/costs'
    ? Response.json({ ok: false }, { status }) : Response.json({ idle: true }));
  const hour = { scheduledTime: Date.UTC(2026, 1, 1, 2, 17) };
  await assert.rejects(timer.scheduled(hour, env), /costs: Glacier reported a failed job/);
  status = 503;
  await assert.rejects(timer.scheduled(hour, env), /costs: Glacier answered 503/);
});
