import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { claimChannel, finishChannel, retrySeconds, throttle } from '@glacier/accounts/jobs';
import { open, within, sql } from '@glacier/database';
import { nextDue, publishDue } from '@glacier/publisher';

await test('parse both forms of Retry-After', () => {
  assert.equal(retrySeconds('30'), 30);
  assert.equal(retrySeconds('Wed, 21 Oct 2015 07:28:00 GMT', Date.parse('2015-10-21T07:27:00Z')), 60);
  assert.equal(retrySeconds(null), 120);
});

// Use a dedicated empty database. The publisher examines every due post.
await test('channel isolation, crash recovery, backoff and publishing', { skip: !process.env.GLACIER_TEST_DATABASE }, async t => {
  const client = postgres(process.env.GLACIER_TEST_DATABASE, { onnotice: () => {} });
  const db = open(client);
  t.after(() => client.end());
  assert.equal((await client`select id from accounts limit 1`).length, 0);
  const [{ id: workspace }] = await client`insert into workspaces (name) values ('scheduling test') returning id`;
  try {
    const [a,b] = await client`insert into accounts (workspace_id, platform, external_id, name)
      values (${workspace}, 'facebook', '101', 'A'), (${workspace}, 'facebook', '102', 'B') returning id`;
    const take = () => claimChannel(db, a.id, 'comments');
    const leases = (await Promise.all([take(), take(), take()])).filter(Boolean);
    assert.equal(leases.length, 1);
    assert.ok(await claimChannel(db, b.id, 'comments'));
    assert.ok(await claimChannel(db, a.id, 'analytics'));
    await client`update channel_jobs set claimed_until = now() - interval '1 minute' where account_id = ${a.id} and kind = 'comments'`;
    const replacement = await take();
    assert.ok(replacement);
    await finishChannel(db, leases[0], false, 10);
    assert.equal(await take(), null);
    await finishChannel(db, replacement, true, 10);
    assert.equal(await claimChannel(db, a.id, 'comments', true), null);
    await throttle(db, a.id, 600);
    await throttle(db, a.id, 1);
    const count = id => within(db, id, null, async tx => (await tx.execute(sql`select * from channel_limits`)).length);
    assert.equal(await count(workspace), 1);
    assert.equal(await count(null), 0);
    await client`insert into posts (workspace_id, account_id, state, publish_at, media_url)
      values (${workspace}, ${a.id}, 'queued', now(), 'test'), (${workspace}, ${b.id}, 'queued', now(), 'test')`;
    await client`update accounts set disabled = true where id = ${b.id}`;
    assert.equal((await publishDue(db, 3000)).failed, 1);
    assert.ok((await nextDue(db)).getTime() > Date.now() + 500000);
    assert.equal((await client`select state from posts where account_id = ${a.id}`)[0].state, 'queued');
  } finally {
    await client`delete from workspaces where id = ${workspace}`;
  }
});
