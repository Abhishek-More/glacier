import assert from 'node:assert/strict';
import test from 'node:test';
import postgres from 'postgres';
import { claimChannel, finishChannel, RateLimit, retrySeconds, throttle } from '@glacier/accounts/jobs';
import { open, within, sql } from '@glacier/database';
import { syncAnalytics } from '../analytics.mjs';
import { alerts } from '../comments/alerts.mjs';
import { syncComments } from '../comments/worker.mjs';
import { graph } from '../facebook.mjs';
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
    await client`update posts set publish_at=now()-interval '90 minutes' where account_id=${a.id}`;
    await client`update channel_limits set limited_from=now()-interval '2 hours' where account_id=${a.id}`;
    await throttle(db, a.id, 7200);
    await client`insert into posts(workspace_id,account_id,state,publish_at,media_url)
      values(${workspace},${a.id},'queued',now()-interval '4 hours','missed')`;
    assert.equal((await publishDue(db, 3000)).failed, 1);
    const state = async media => (await client`select state,error from posts where account_id=${a.id} and media_url=${media}`)[0];
    assert.equal((await state('missed')).state, 'failed');
    assert.equal((await state('test')).state, 'queued');
    // Once eligible, a deliberately disabled channel exercises the real claim without a live API call.
    await client`update channel_limits set limited_until=now()-interval '1 minute' where account_id=${a.id}`;
    await client`update accounts set disabled=true where id=${a.id}`;
    assert.ok((await nextDue(db)).getTime() <= Date.now());
    await publishDue(db, 3000);
    assert.match((await state('test')).error, /disabled/);
  } finally {
    await client`delete from workspaces where id = ${workspace}`;
  }
});

await test('analytics and comments never touch a TikTok channel', { skip: !process.env.GLACIER_TEST_DATABASE }, async t => {
  const client = postgres(process.env.GLACIER_TEST_DATABASE, { onnotice: () => {} });
  const db = open(client);
  t.after(() => client.end());
  // Neither channel has a token, so whatever is tried fails before it reaches a platform, and names the channel in the log.
  const request = t.mock.method(globalThis, 'fetch', async () => { throw new Error('No requests in tests'); });
  const log = t.mock.method(console, 'error', () => {});
  const named = id => log.mock.calls.some(call => call.arguments.some(part => String(part).includes(id)));
  const [{ id: workspace }] = await client`insert into workspaces (name) values ('tiktok test') returning id`;
  try {
    const [facebook, tiktok] = await client`insert into accounts (workspace_id, platform, external_id, name)
      values (${workspace}, 'facebook', '901', 'Page'), (${workspace}, 'tiktok', 'open-id', 'TikTok') returning id`;
    const [{ id: brand }] = await client`insert into niches (workspace_id, slug, name, voice) values (${workspace}, 'both', 'Both', '') returning id`;
    const [page, other] = await client`insert into channels (niche_id, platform, integration_id)
      values (${brand}, 'facebook', ${facebook.id}), (${brand}, 'tiktok', ${tiktok.id}) returning id`;
    const sync = () => syncComments(db, Date.now() + 60_000);

    // Without settings, a channel that just joined is checked so that its comments can be turned on.
    await sync();
    assert.ok(named(facebook.id));
    assert.ok(!named(tiktok.id));

    // Even with settings, which nothing makes, it would be left alone.
    await client`insert into comment_settings (channel_id, account_id, mode, enabled_at)
      values (${page.id}, '901', 'live', now()), (${other.id}, 'open-id', 'live', now())`;
    await sync();
    assert.equal(await syncAnalytics(db), 1);
    assert.deepEqual((await client`select account_id, kind from channel_jobs order by kind`).map(job => ({ ...job })),
      [{ account_id: facebook.id, kind: 'analytics' }, { account_id: facebook.id, kind: 'comments' }]);
    const [untouched] = await client`select last_sync_at, error from comment_settings where channel_id = ${other.id}`;
    assert.deepEqual({ ...untouched }, { last_sync_at: null, error: null });
    assert.ok(!named(tiktok.id));
    assert.equal(request.mock.callCount(), 0);
  } finally {
    await client`delete from workspaces where id = ${workspace}`;
  }
});

await test('the email about live posts says which TikTok drafts still need someone', { skip: !process.env.GLACIER_TEST_DATABASE }, async t => {
  const client = postgres(process.env.GLACIER_TEST_DATABASE, { onnotice: () => {} });
  const db = open(client);
  t.after(() => client.end());
  const [{ id: workspace }] = await client`insert into workspaces (name) values ('tiktok emails') returning id`;
  try {
    await client`insert into alert_settings (workspace_id, email, url, post_failed, channel_disconnected, queue_low, comments_waiting, post_live, created_at)
      values (${workspace}, 'owner@example.test', 'https://glacier.test', false, false, false, false, true, now() - interval '1 day')`;
    const [{ id: account }] = await client`insert into accounts (workspace_id, platform, external_id, name) values (${workspace}, 'tiktok', 'open-id', 'Maya') returning id`;
    const add = (caption, options, error = null) => client`insert into posts (workspace_id, account_id, state, publish_at, media_url, caption, options, error)
      values (${workspace}, ${account}, 'published', now() - interval '5 minutes', 'test', ${caption}, ${JSON.stringify(options)}::text::jsonb, ${error})`;
    const emails = async () => {
      const sent = [];
      await alerts(db, { deliver: async (_, message) => { sent.push(message); } });
      return sent;
    };

    await add('Draft', {}, 'The caption is not in the app.');
    const [alone, ...none] = await emails();
    assert.equal(none.length, 0);
    assert.equal(alone.subject, '1 TikTok draft is waiting for you');
    assert.match(alone.items[0].detail, /^Maya on TikTok, .+\. Waiting in the TikTok app to be finished\. The caption is not in the app\.$/);

    await add('Direct', { tiktok: { privacy: 'SELF_ONLY' } });
    await add('Another draft', {});
    const [both] = await emails();
    assert.equal(both.subject, '1 post went live and 1 TikTok draft is waiting for you');
    assert.doesNotMatch(both.items.find(item => item.title === 'Direct').detail, /Waiting/);
    assert.match(both.items.find(item => item.title === 'Another draft').detail, /to be finished\.$/);
  } finally {
    await client`delete from workspaces where id = ${workspace}`;
  }
});

await test('Meta nested 429 stops further batches and respects Retry-After', async t => {
  const request = t.mock.method(globalThis, 'fetch', async () => {
    const items = Array.from({ length: 50 }, () => ({ code: 200, body: '{}' }));
    items[1] = { code: 429, headers: [{ name: 'Retry-After', value: '30' }] };
    items[3] = { code: 429, headers: [{ name: 'retry-after', value: '900' }] };
    return Response.json(items);
  });
  await assert.rejects(graph('local', Array(51).fill('test')), err => err instanceof RateLimit && err.seconds === 900);
  assert.equal(request.mock.callCount(), 1);
});
