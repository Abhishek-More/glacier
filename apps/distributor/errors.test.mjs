import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { open } from '@glacier/database';
import { recordError } from './errors.ts';

const client = postgres(process.env.GLACIER_TEST_DATABASE, { idle_timeout: 1, onnotice: () => {} });
const db = open(client);
Object.assign(process.env, { RESEND_API_KEY: 'test', ADMIN_EMAIL: 'admin@example.test' });
const rows = () => client`select place, message, stack, count from app_errors order by first_seen`;

await test('the same problem is one row and one email, without anyone’s details', async t => {
  const sent = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const error = new Error('Post 12 of jane@example.com failed at https://x.test/a?token=abc');
  await recordError(() => db, '/publishing', error);
  await recordError(() => db, '/publishing', error);
  await recordError(() => db, '/publishing', new Error('Post 34 of joe@example.com failed at https://x.test/a?token=def'));
  const [row, ...others] = await rows();
  assert.deepEqual(others, []);
  assert.equal(row.count, 2);
  assert.equal(row.message, 'Post 34 of [email] failed at https://x.test/a');
  assert.match(row.stack, /^\s+at /);
  assert.equal(sent.mock.callCount(), 1);
  await client`update app_errors set last_seen = now() - interval '8 days', emailed_at = null`;
  await recordError(() => db, '/publishing', new Error('Post 56 of joe@example.com failed at https://x.test/a'));
  assert.equal(sent.mock.callCount(), 2, 'it is news again after a quiet week');
});

await test('a failed query is kept without the query', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await db.execute('select secret_words from nowhere').catch(error => recordError(() => db, 'query', error));
  const row = (await rows()).find(r => r.place === 'query');
  assert.match(row.message, /nowhere/);
  assert.doesNotMatch(row.message + row.stack, /secret_words/);
});

await test('many problems at once send five emails an hour, and a broken mailer or database breaks nothing', async t => {
  await client`delete from app_errors`;
  t.mock.method(console, 'warn', () => {});
  const sent = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 500 }));
  for (const place of 'abcdefgh') await recordError(() => db, place, new Error('down'));
  assert.equal((await rows()).length, 8);
  assert.equal(sent.mock.callCount(), 5);
  await recordError(() => { throw new Error('no database'); }, 'x', new Error('down'));
});
