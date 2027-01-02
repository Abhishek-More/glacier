// What must never go wrong: a post that goes out twice, on the wrong channel, or without being asked to.
// YouTube, Meta and TikTok are played by the code below, so nothing here reaches them.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import postgres from 'postgres';
import { saveAccount, saveMetaApp } from '@glacier/accounts';
import { open, within } from '@glacier/database';
import { publishDue, readQueueHealth } from '@glacier/publisher';

process.env.TOKEN_KEY = 'a'.repeat(64);
const client = postgres(process.env.GLACIER_TEST_DATABASE, { idle_timeout: 1, onnotice: () => {} });
const db = open(client);
test.mock.method(console, 'error', () => {});

const SIZE = 1000;
const json = (body, status = 200) => Response.json(body, { status });
const graphError = (message, code = 100) => json({ error: { message, code } }, 400);
// JSON.parse would round it.
const TIKTOK_ID = '7512345678901234567';

/** YouTube, Facebook, Instagram and TikTok, as far as publishing a video goes. `live` is what the public can see. */
class Platforms {
  live = [];
  /** The channels whose TikTok app got a draft. */
  drafts = [];
  video = Buffer.alloc(SIZE, 'x');
  /** What TikTok kept of the video, chunk by chunk. */
  chunks = [];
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
    if (fault?.how === 'rate limit') return json({ error: { code: 'rate_limit_exceeded', message: '' } }, 429);
    if (fault?.how === 'expired address') return new Response(null, { status: 403 });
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
      const [, first, last] = /^bytes=(\d+)-(\d*)$/.exec(headers.get('range') ?? '') ?? [], size = this.video.length;
      if (!first) return new Response(this.video);
      const end = last ? Number(last) : size - 1;
      return new Response(this.video.subarray(Number(first), end + 1), { status: 206, headers: { 'Content-Range': `bytes ${first}-${end}/${size}` } });
    }
    // Each channel's sign-in is token-<channel>, so using another one's shows.
    const signedIn = headers.get('authorization')?.replace(/^(Bearer|OAuth) token-/, '');
    const mine = channel => assert.equal(signedIn, channel, `${url} was called with the sign-in of ${signedIn}`);
    if (host === 'www.googleapis.com') return this.#youtube(url, method, headers, init, signedIn, fault);
    if (host.endsWith('.tiktokapis.com')) return this.#tiktok(url, headers, init, signedIn, fault);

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

  /** TikTok has the whole video now, which is all it takes. */
  #finish(upload) {
    upload.post = true;
    if (upload.direct) this.#publish('tiktok', upload.channel, upload.caption);
    else this.drafts.push(upload.channel);
  }

  async #tiktok({ host, pathname, searchParams }, headers, init, signedIn, fault) {
    const ok = data => json({ data, error: { code: 'ok', message: '' } });
    if (host === 'upload.tiktokapis.com') {
      const upload = this.#uploads.get(searchParams.get('id')), { video_size, chunk_size, total_chunk_count } = upload.source;
      assert.equal(signedIn, undefined, 'the upload address gets no sign-in');
      const [first, last, total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('content-range')).slice(1).map(Number);
      if (first !== upload.received) return new Response(null, { status: 416 });
      const bytes = Buffer.from(await new Response(init.body).arrayBuffer()), final = first / chunk_size === total_chunk_count - 1;
      assert.equal(total, video_size);
      assert.equal(last, final ? total - 1 : first + chunk_size - 1, 'only the last chunk has another size');
      assert.equal(bytes.length, last - first + 1);
      // It only keeps whole chunks.
      if (fault?.how === 'cut off halfway') return null;
      upload.received += bytes.length;
      this.chunks.push(bytes);
      if (final) this.#finish(upload);
      return new Response(null, { status: final ? 201 : 206 });
    }
    const body = JSON.parse(init.body);
    if (pathname === '/v2/post/publish/status/fetch/') {
      const upload = this.#uploads.get(body.publish_id);
      assert.equal(signedIn, upload.channel);
      const uploaded_bytes = upload.received;
      // It takes a moment even with the whole video.
      if (!upload.post || !upload.seen) {
        upload.seen = upload.post;
        return ok(upload.source.source === 'PULL_FROM_URL' ? { status: 'PROCESSING_DOWNLOAD' } : { status: 'PROCESSING_UPLOAD', uploaded_bytes });
      }
      if (!upload.direct) return ok({ status: 'SEND_TO_USER_INBOX' });
      return new Response(`{"data":{"status":"PUBLISH_COMPLETE","publicaly_available_post_id":[${TIKTOK_ID}]},"error":{"code":"ok","message":""}}`);
    }
    const direct = pathname === '/v2/post/publish/video/init/', { source_info: source, post_info } = body;
    if (!direct) assert.equal(pathname, '/v2/post/publish/inbox/video/init/');
    const id = this.#start('tiktok', signedIn, post_info?.title), upload = Object.assign(this.#uploads.get(id), { direct, source });
    if (source.source === 'PULL_FROM_URL') {
      assert.equal(source.video_url, 'https://pull.test/video.mp4');
      this.#finish(upload);
      return ok({ publish_id: id });
    }
    assert.equal(source.video_size, this.video.length);
    assert.equal(source.total_chunk_count, Math.floor(source.video_size / source.chunk_size));
    return ok({ publish_id: id, upload_url: `https://upload.tiktokapis.com/video/?id=${id}` });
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

const NETWORKS = ['youtube', 'facebook', 'instagram', 'tiktok'];

async function workspace(name) {
  const [{ id }] = await client`insert into workspaces (name) values (${name}) returning id`;
  await saveMetaApp(db, { workspace_id: id, id: '12345', name: 'test', secret: 'secret' });
  const channels = {};
  for (const platform of NETWORKS) {
    const external_id = `${name}.${platform}`;
    channels[platform] = { external_id, id: await saveAccount(db, {
      workspace_id: id, platform, external_id, name: external_id, username: name, picture: '', accessToken: `token-${external_id}`, expiresAt: null, refreshToken: null,
    }) };
  }
  return { id, channels };
}

// Read over http, as a private install does, so it is sent to Instagram and TikTok instead of downloaded by them.
const PRIVATE = { media_url: 'http://media.test/video.mp4' };
// Without these choices it only goes to the TikTok app, as a draft.
const DIRECT = { options: client.json({ tiktok: { privacy: 'PUBLIC_TO_EVERYONE' } }) };

async function add(space, platform, caption, more = platform === 'tiktok' ? { ...PRIVATE, ...DIRECT } : {}) {
  const [{ id }] = await client`insert into posts ${client({
    workspace_id: space.id, account_id: space.channels[platform].id, state: 'queued', publish_at: new Date(Date.now() - 1000), title: 'A title', caption, media_url: 'https://media.test/video.mp4', ...more,
  })} returning id`;
  return id;
}
const read = async id => (await client`select state, error, release_id, release_url, upload, attempts from posts where id = ${id}`)[0];

/** Runs the timer until nothing is left to do, without waiting between tries. */
async function settle(t, platforms, later = async () => {}) {
  t.mock.method(globalThis, 'fetch', platforms.fetch);
  for (let run = 0; run < 12; run++) {
    platforms.crashed = false;
    await publishDue(db, 10_000);
    const waiting = await client`update posts set next_at = null, claimed_until = null where state = 'publishing' returning id`;
    if (!waiting.length) return;
    await later();
  }
  assert.fail('a post never finished');
}

const studio = await workspace('first'), other = await workspace('second');

const FAULTS = ['never arrives', 'answer is lost', 'cut off halfway', 'server error', 'Glacier crashes'];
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

/** Lets TikTok download videos itself for the rest of this test. */
function downloads(t) {
  Object.assign(process.env, { CLOUDFLARE_BUCKET_URL: 'https://media.test', TIKTOK_MEDIA_URL: 'https://pull.test' });
  t.after(() => { delete process.env.CLOUDFLARE_BUCKET_URL; delete process.env.TIKTOK_MEDIA_URL; });
}

await test('a video TikTok downloads goes out once, and never again when nobody can tell', async t => {
  downloads(t);
  await t.test('when nothing fails', async t => {
    const platforms = new Platforms(), id = await add(studio, 'tiktok', 'downloaded', DIRECT);
    await settle(t, platforms);
    const post = await read(id);
    assert.equal(post.state, 'published', post.error);
    assert.equal(platforms.live.length, 1);
    assert.equal(platforms.chunks.length, 0);
  });
  for (const how of FAULTS) await t.test(how, async t => {
    for (let at = 1; ; at++) {
      const platforms = new Platforms(), id = await add(studio, 'tiktok', `downloaded ${how} ${at}`, DIRECT);
      platforms.fault = { at, how };
      await settle(t, platforms);
      let post = await read(id);
      // The second request asks TikTok to post it, and only its answer says which post that is.
      if (at !== 2) {
        assert.equal(post.state, 'published', `request ${at}: ${post.error}`);
        assert.equal(platforms.live.length, 1);
        if (platforms.requests < at) return;
        continue;
      }
      const live = how === 'never arrives' ? 0 : 1, { requests } = platforms;
      const stopped = () => {
        assert.equal(post.state, 'failed');
        assert.match(post.error, /may be posted already.*Start over/);
        assert.deepEqual(post.upload, { id: '', asked: true });
        assert.equal(platforms.live.length, live);
      };
      stopped();
      // What pressing Retry does.
      await client`update posts set state = 'queued', publish_at = now(), attempts = 0, error = null where id = ${id}`;
      await settle(t, platforms);
      post = await read(id);
      stopped();
      assert.equal(platforms.requests, requests, 'retrying asks TikTok for nothing');
    }
  });
});

await test('a post TikTok clearly didn’t take is tried again, and goes out once', async t => {
  const once = async (t, fault, more) => {
    const platforms = Object.assign(new Platforms(), { fault }), id = await add(studio, 'tiktok', fault.how, more);
    // A rate limit also rests the channel.
    await settle(t, platforms, () => client`delete from channel_limits`);
    const post = await read(id);
    assert.equal(post.state, 'published', post.error);
    assert.equal(post.attempts, 1);
    assert.equal(platforms.live.length, 1);
  };
  await t.test('a rate limit before it is sent', t => once(t, { at: 2, how: 'rate limit' }));
  await t.test('a rate limit before it is downloaded', async t => {
    downloads(t);
    await once(t, { at: 2, how: 'rate limit' }, DIRECT);
  });
  await t.test('an upload address that expired', t => once(t, { at: 4, how: 'expired address' }));
});

await test('without the choices for a direct post, TikTok only gets a draft', async t => {
  const drafted = async t => {
    const counted = async () => (await within(db, studio.id, null, readQueueHealth)).live, before = await counted();
    const platforms = new Platforms(), id = await add(studio, 'tiktok', 'a draft', {});
    await settle(t, platforms);
    const post = await read(id);
    assert.equal(await counted(), before, 'a draft doesn’t count as published');
    assert.deepEqual(platforms.live, []);
    assert.deepEqual(platforms.drafts, [studio.channels.tiktok.external_id]);
    assert.equal(post.state, 'published', post.error);
    assert.match(post.error, /TikTok inbox/);
    assert.equal(post.release_id, null);
    assert.equal(post.release_url, null);
  };
  await t.test('sent', drafted);
  await t.test('downloaded', async t => {
    downloads(t);
    await drafted(t);
  });
});

await test('a large video reaches TikTok whole and in order, and its post id isn’t rounded', async t => {
  const platforms = Object.assign(new Platforms(), { video: randomBytes(25_000_123) }), id = await add(studio, 'tiktok', 'large');
  // The second chunk, which the next run sends again.
  platforms.fault = { at: 6, how: 'cut off halfway' };
  await settle(t, platforms);
  const post = await read(id);
  assert.equal(post.state, 'published', post.error);
  assert.deepEqual(platforms.chunks.map(chunk => chunk.length), [10_000_000, 15_000_123]);
  assert.ok(Buffer.concat(platforms.chunks).equals(platforms.video));
  assert.equal(platforms.live.length, 1);
  assert.equal(post.release_id, TIKTOK_ID);
  assert.equal(post.release_url, `https://www.tiktok.com/@first/video/${TIKTOK_ID}`);
});

await test('each post goes to its own channel, with that channel’s sign-in', async t => {
  const platforms = new Platforms();
  for (const space of [studio, other]) for (const platform of NETWORKS) await add(space, platform, `for ${space.channels[platform].external_id}`);
  await settle(t, platforms);
  assert.equal(platforms.live.length, 2 * NETWORKS.length);
  for (const { platform, channel, caption } of platforms.live) {
    assert.equal(caption, `for ${channel}`);
    assert.ok(channel.endsWith(platform));
  }
});

await test('timers that overlap don’t publish a post twice', async t => {
  const platforms = new Platforms(), captions = Array.from({ length: 24 }, (_, i) => `overlap ${i}`);
  for (const [i, caption] of captions.entries()) await add(i % 2 ? studio : other, NETWORKS[Math.floor(i / 2) % NETWORKS.length], caption);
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
