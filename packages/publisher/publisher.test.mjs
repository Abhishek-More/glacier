// What must never go wrong: a post that goes out twice, on the wrong channel, or without being asked to.
// YouTube and Meta are played by the code below, so nothing here reaches them.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import postgres from 'postgres';
import { saveAccount, saveMetaApp } from '@glacier/accounts';
import { open } from '@glacier/database';
import { publishDue } from '@glacier/publisher';

process.env.TOKEN_KEY = 'a'.repeat(64);
const client = postgres(process.env.GLACIER_TEST_DATABASE, { idle_timeout: 1, onnotice: () => {} });
const db = open(client);
test.mock.method(console, 'error', () => {});

const SIZE = 1000;
const json = (body, status = 200) => Response.json(body, { status });
const graphError = (message, code = 100) => json({ error: { message, code } }, 400);

/** YouTube, Facebook and Instagram, as far as publishing a video goes. `live` is what the public can see. */
class Platforms {
  live = [];
  requests = 0;
  /** Which request goes wrong, and how. */
  fault = null;
  /** Instagram answers videos sent to it with a 400: 'kept' if it has the video anyway, 'lost' if not, 'refused' for another reason. */
  unsure = null;
  #uploads = new Map();

  fetch = async (input, init = {}) => {
    const url = new URL(input), n = ++this.requests, fault = this.fault?.at === n ? this.fault : null;
    if (this.crashed) throw new Error('This run is dead');
    if (fault?.how === 'never arrives') throw new TypeError('fetch failed');
    const response = await this.#answer(url, init, fault);
    if (fault) this.fault.hit = true;
    if (fault?.how === 'answer is lost' || fault?.how === 'cut off halfway') throw new TypeError('fetch failed');
    if (fault?.how === 'server error') return json({}, 503);
    if (fault?.how === 'Glacier crashes') {
      this.crashed = true;
      await client`update posts set claim = ${randomUUID()}, claimed_until = now() - interval '1 second' where state = 'publishing'`;
    }
    return response;
  };

  #publish(platform, channel, caption) {
    const id = `${platform}-${this.live.length + 1}`;
    this.live.push({ platform, channel, caption, id, timestamp: new Date().toISOString() });
    return id;
  }

  async #receive(upload, init, fault) {
    const { byteLength } = await new Response(init.body).arrayBuffer();
    upload.received += fault?.how === 'cut off halfway' ? Math.floor(byteLength / 2) : byteLength;
  }

  async #answer(url, init, fault) {
    const { host, pathname } = url, method = init.method ?? 'GET', headers = new Headers(init.headers);
    if (host === 'media.test') {
      const from = Number(/bytes=(\d+)-/.exec(headers.get('range') ?? '')?.[1] ?? 0);
      if (headers.get('range') === 'bytes=0-0') return new Response('x', { status: 206, headers: { 'Content-Range': `bytes 0-0/${SIZE}` } });
      return new Response('x'.repeat(SIZE - from), { status: from ? 206 : 200 });
    }
    // Each channel's sign-in is token-<channel>, so using another one's shows.
    const signedIn = headers.get('authorization')?.replace(/^(Bearer|OAuth) token-/, '');
    const mine = channel => assert.equal(signedIn, channel, `${url} was called with the sign-in of ${signedIn}`);
    if (host === 'www.googleapis.com') return this.#youtube(url, method, headers, init, signedIn, fault);

    const path = pathname.replace(/^\/v[\d.]+\//, ''), body = method === 'POST' && host === 'graph.facebook.com' ? new URLSearchParams(init.body) : null;
    if (host === 'rupload.facebook.com') {
      const upload = this.#uploads.get(path.split('/').pop() ?? '');
      mine(upload.channel);
      assert.equal(Number(headers.get('offset')), upload.received, 'the upload carries on where it stopped');
      await this.#receive(upload, init, fault);
      if (this.unsure && upload.platform === 'instagram') {
        if (this.unsure === 'lost') upload.received = 0;
        const message = this.unsure === 'refused' ? 'unauthorized user request' : 'Request processing failed';
        return json({ debug_info: { retriable: false, type: 'ProcessingFailedError', message } }, 400);
      }
      return json({ success: true });
    }
    assert.equal(host, 'graph.facebook.com', `unexpected request to ${url}`);
    const [first, action] = path.split('/');
    if (action) mine(first);
    if (action === 'video_reels' && body.get('upload_phase') === 'start') return json({ video_id: this.#start('facebook', first) });
    if (action === 'video_reels') {
      const upload = this.#uploads.get(body.get('video_id'));
      if (upload.received !== SIZE) return graphError('The upload is not complete');
      // Finishing the same reel twice is still one reel.
      upload.post ??= body.get('video_state') === 'PUBLISHED' ? this.#publish('facebook', first, body.get('description')) : 'draft';
      return json({ success: true });
    }
    if (action === 'media' && method === 'POST') {
      const id = this.#start('instagram', first, body.get('caption'));
      if (body.has('video_url')) {
        assert.equal(body.get('video_url'), 'https://media.test/video.mp4');
        this.#uploads.get(id).received = SIZE;
      }
      return json({ id });
    }
    if (action === 'media') {
      return json({ data: this.live.filter(p => p.platform === 'instagram' && p.channel === first).map(p => ({ id: p.id, caption: p.caption, timestamp: p.timestamp, permalink: `https://instagram.test/${p.id}` })) });
    }
    if (action === 'media_publish') {
      const upload = this.#uploads.get(body.get('creation_id'));
      if (upload.post) return graphError('The media was already published');
      if (upload.received !== SIZE) return graphError('Media is not ready', 9007);
      return json({ id: upload.post = this.#publish('instagram', first, upload.caption) });
    }
    const upload = this.#uploads.get(first);
    if (!upload) return json({ permalink: `https://instagram.test/${first}` });
    mine(upload.channel);
    const complete = upload.received === SIZE;
    if (upload.platform === 'instagram') return json({ status_code: upload.post ? 'PUBLISHED' : complete ? 'FINISHED' : 'IN_PROGRESS' });
    return json({ status: {
      video_status: upload.post ? 'ready' : 'processing', uploading_phase: { status: complete ? 'complete' : 'in_progress', bytes_transfered: upload.received },
      processing_phase: { status: 'not_started' }, publishing_phase: upload.post ? { status: 'complete', publish_status: upload.post === 'draft' ? 'draft' : 'published' } : { status: 'not_started' },
    } });
  }

  #start(platform, channel, caption) {
    const id = String(1000 + this.#uploads.size);
    this.#uploads.set(id, { platform, channel, caption, received: 0, post: null });
    return id;
  }

  async #youtube({ pathname, searchParams }, method, headers, init, signedIn, fault) {
    if (pathname === '/upload/youtube/v3/videos') {
      const id = this.#start('youtube', signedIn, JSON.parse(init.body).snippet.description);
      return new Response(null, { headers: { Location: `https://www.googleapis.com/session?id=${id}` } });
    }
    const upload = this.#uploads.get(searchParams.get('id'));
    assert.equal(signedIn, upload.channel);
    const range = headers.get('content-range');
    if (!range?.startsWith('bytes */')) {
      assert.equal(Number(/bytes (\d+)-/.exec(range ?? '')?.[1] ?? 0), upload.received, 'the upload carries on where it stopped');
      await this.#receive(upload, init, fault);
      // The last byte makes the video.
      if (upload.received === SIZE) upload.post ??= this.#publish('youtube', upload.channel, upload.caption);
    }
    if (upload.post) return json({ id: upload.post });
    return new Response(null, { status: 308, headers: upload.received ? { Range: `bytes=0-${upload.received - 1}` } : {} });
  }
}

const NETWORKS = ['youtube', 'facebook', 'instagram'];

async function workspace(name) {
  const [{ id }] = await client`insert into workspaces (name) values (${name}) returning id`;
  await saveMetaApp(db, { workspace_id: id, id: '12345', name: 'test', secret: 'secret' });
  const channels = {};
  for (const platform of NETWORKS) {
    const external_id = `${name}.${platform}`;
    channels[platform] = { external_id, id: await saveAccount(db, {
      workspace_id: id, platform, external_id, name: external_id, username: '', picture: '', accessToken: `token-${external_id}`, expiresAt: null, refreshToken: null,
    }) };
  }
  return { id, channels };
}

async function add(space, platform, caption, more = {}) {
  const [{ id }] = await client`insert into posts ${client({
    workspace_id: space.id, account_id: space.channels[platform].id, state: 'queued', publish_at: new Date(Date.now() - 1000), title: 'A title', caption, media_url: 'https://media.test/video.mp4', ...more,
  })} returning id`;
  return id;
}
const read = async id => (await client`select state, error, release_id, attempts from posts where id = ${id}`)[0];

/** Runs the timer until nothing is left to do, without waiting between tries. */
async function settle(t, platforms, later = () => {}) {
  t.mock.method(globalThis, 'fetch', platforms.fetch);
  for (let run = 0; run < 12; run++) {
    platforms.crashed = false;
    await publishDue(db, 10_000);
    const waiting = await client`update posts set next_at = null, claimed_until = null where state = 'publishing' returning id`;
    if (!waiting.length) return;
    later();
  }
  assert.fail('a post never finished');
}

const studio = await workspace('first'), other = await workspace('second');

const FAULTS = ['never arrives', 'answer is lost', 'cut off halfway', 'server error', 'Glacier crashes'];
// Read over http, as a private install does, so it is sent to Instagram instead of downloaded by it.
const PRIVATE = { media_url: 'http://media.test/video.mp4' };
await test('a post goes out once, whichever request goes wrong', async t => {
  for (const [platform, more] of [...NETWORKS.map(platform => [platform]), ['instagram', PRIVATE]]) for (const how of FAULTS) await t.test(`${platform}${more ? ', sent' : ''}: ${how}`, async t => {
    for (let at = 1; ; at++) {
      const platforms = new Platforms(), caption = `${platform} ${how} ${at}`;
      platforms.fault = { at, how };
      const id = await add(studio, platform, caption, more);
      await settle(t, platforms);
      const post = await read(id), where = `request ${at}: ${post.error}`;
      assert.equal(platforms.live.length, 1, where);
      assert.equal(platforms.live[0].caption, caption);
      assert.equal(post.state, 'published', where);
      if (platforms.requests < at) return assert.ok(at > 3, 'every request had its turn');
    }
  });
});

await test('Instagram downloads a video it can reach, so refusing sent ones doesn’t matter', async t => {
  const platforms = Object.assign(new Platforms(), { unsure: 'lost' }), id = await add(studio, 'instagram', 'long');
  await settle(t, platforms);
  assert.equal((await read(id)).state, 'published');
  assert.equal(platforms.live.length, 1);
});

await test('a video sent to Instagram that gets an unclear 400', async t => {
  const run = async (t, unsure) => {
    const platforms = Object.assign(new Platforms(), { unsure }), id = await add(studio, 'instagram', unsure, PRIVATE);
    // Each run comes eleven minutes after the last, so the ten minutes are over.
    const real = Date.now.bind(Date);
    let ahead = 0;
    t.mock.method(Date, 'now', () => real() + ahead);
    await settle(t, platforms, () => { ahead += 11 * 60_000; });
    return { ...await read(id), live: platforms.live.length };
  };
  await t.test('goes out once if Instagram has it anyway', async t => {
    const post = await run(t, 'kept');
    assert.equal(post.state, 'published', post.error);
    assert.equal(post.live, 1);
  });
  await t.test('fails with a reason if it never finishes', async t => {
    const post = await run(t, 'lost');
    assert.equal(post.state, 'failed');
    assert.match(post.error, /never finished processing/);
    assert.equal(post.live, 0);
  });
  await t.test('fails at once for any other reason', async t => {
    const post = await run(t, 'refused');
    assert.equal(post.state, 'failed');
    assert.match(post.error, /unauthorized user request/);
    assert.equal(post.live, 0);
  });
});

await test('each post goes to its own channel, with that channel’s sign-in', async t => {
  const platforms = new Platforms();
  for (const space of [studio, other]) for (const platform of NETWORKS) await add(space, platform, `for ${space.channels[platform].external_id}`);
  await settle(t, platforms);
  assert.equal(platforms.live.length, 6);
  for (const { platform, channel, caption } of platforms.live) {
    assert.equal(caption, `for ${channel}`);
    assert.ok(channel.endsWith(platform));
  }
});

await test('timers that overlap don’t publish a post twice', async t => {
  const platforms = new Platforms(), captions = Array.from({ length: 24 }, (_, i) => `overlap ${i}`);
  for (const [i, caption] of captions.entries()) await add(i % 2 ? studio : other, NETWORKS[i % 3], caption);
  t.mock.method(globalThis, 'fetch', platforms.fetch);
  for (let run = 0; run < 6; run++) {
    await Promise.all(Array.from({ length: 5 }, () => publishDue(db, 10_000)));
    await client`update posts set next_at = null where state = 'publishing' and claimed_until is null`;
  }
  assert.deepEqual(platforms.live.map(p => p.caption).toSorted(), captions.toSorted());
});

await test('nothing goes out that nobody asked for', async t => {
  const platforms = new Platforms(), HOUR = 3_600_000;
  const kept = {
    draft: await add(studio, 'youtube', 'draft', { state: 'draft' }),
    unapproved: await add(studio, 'youtube', 'unapproved', { state: 'draft', needs_approval: true }),
    later: await add(studio, 'youtube', 'later', { publish_at: new Date(Date.now() + HOUR) }),
    missed: await add(studio, 'youtube', 'missed', { publish_at: new Date(Date.now() - 2 * HOUR) }),
    failed: await add(studio, 'youtube', 'failed', { state: 'failed' }),
  };
  await settle(t, platforms);
  assert.deepEqual(platforms.live, []);
  assert.equal(platforms.requests, 0);
  assert.equal((await read(kept.draft)).state, 'draft');
  assert.equal((await read(kept.unapproved)).state, 'draft');
  assert.equal((await read(kept.later)).state, 'queued');
  assert.match((await read(kept.missed)).error, /wasn’t running/);
  await client`delete from posts where id in ${client(Object.values(kept))}`;
});

await test('a channel that is off or signed out sends nothing', async t => {
  const platforms = new Platforms(), { id } = other.channels.facebook;
  for (const [column, message] of [['disabled', /disabled/], ['reconnect', /signed out/]]) {
    await client`update accounts set ${client({ [column]: true })} where id = ${id}`;
    const post = await add(other, 'facebook', column);
    await settle(t, platforms);
    assert.match((await read(post)).error, message);
    await client`update accounts set ${client({ [column]: false })} where id = ${id}`;
  }
  assert.equal(platforms.requests, 0);
});

await test('a post stops trying after six failures, and asks a person', async t => {
  const platforms = new Platforms(), id = await add(studio, 'youtube', 'down');
  t.mock.method(globalThis, 'fetch', async () => { platforms.requests++; return new Response(null, { status: 503 }); });
  for (let run = 0; run < 10; run++) {
    await publishDue(db, 10_000);
    const [{ wait }] = await client`select extract(epoch from next_at - now())::int as wait from posts where id = ${id}`;
    if (run < 5) assert.ok(wait > 60 * 2 ** (run + 1) - 5 && wait <= 60 * 2 ** (run + 1), `try ${run + 1} waits ${wait} seconds`);
    await client`update posts set next_at = null where id = ${id}`;
  }
  const post = await read(id);
  assert.equal(platforms.requests, 6);
  assert.equal(post.state, 'failed');
  assert.match(post.error, /tried 6 times/);
});
