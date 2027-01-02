// What the Brands page and the chat say each brand has posted, and connecting TikTok to one.
import { randomUUID } from 'node:crypto';
import { accessToken, saveAccount, SignInEnded, unseal, type Account } from '@glacier/accounts';
import { eq } from '@glacier/database';
import { accounts } from '@glacier/database/schema';
import { NextRequest } from 'next/server';
import { afterEach, expect, test, vi } from 'vitest';
import { disconnect } from '../../app/brands/actions';
import { GET as allowed } from '../../app/publishing/tiktok/route';
import { directory, TOOLS, type Context } from '../../lib/assistant-tools';
import { postedVideos } from '../../lib/brands';
import { finishConnection, startConnection } from '../../lib/connections';
import { systemDb } from '../../lib/db';
import type { Role } from '../../lib/session';
import { as, brand, db, team, type Person } from './people';

async function channel({ workspace }: Person, brandId: string, platform: string) {
  const [{ id }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${workspace}, ${platform}, ${randomUUID()}, 'Another') returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${brandId}, ${platform}, ${id})`;
  return id as string;
}

async function post({ workspace }: Person, account: string, file: string, state = 'published', video: string | null = null) {
  await db`insert into posts (workspace_id, account_id, video_id, media_url, state, publish_at)
    values (${workspace}, ${account}, ${video}, ${`https://media.test/${file}.mp4`}, ${state}, now())`;
}

test('each brand counts the videos that went out on its channels, once each', async () => {
  const ours: Record<Role, Person> = await team('counting'), theirs: Record<Role, Person> = await team('elsewhere');
  const main = await brand(ours.owner, 'main'), other = await brand(ours.owner, 'other'), quiet = await brand(ours.owner, 'quiet');
  const foreign = await brand(theirs.owner, 'abroad');
  const instagram = await channel(ours.owner, main.id, 'instagram'), facebook = await channel(ours.owner, main.id, 'facebook');

  // One library video on three channels, under different files.
  const [{ id: tip }] = await db`insert into tips (niche_id, slug, mistake, fix, why, source_url)
    values (${main.id}, 'tip', 'A mistake', 'A fix', 'A reason', 'https://example.test') returning id`;
  const [{ id: video }] = await db`insert into videos (tip_id, status) values (${tip}, 'scheduled') returning id`;
  for (const [account, file] of [[main.channel, 'a'], [instagram, 'b'], [facebook, 'c']]) await post(ours.owner, account, file, 'published', video);
  // An upload that was repeated, and another one that only partly went out.
  await post(ours.owner, main.channel, 'repeated');
  await post(ours.owner, main.channel, 'repeated');
  await post(ours.owner, main.channel, 'partly');
  await post(ours.owner, instagram, 'partly', 'failed');
  for (const state of ['draft', 'queued', 'publishing', 'failed']) await post(ours.owner, main.channel, state, state);
  await post(ours.owner, other.channel, 'repeated');
  await post(theirs.owner, foreign.channel, 'theirs');

  const counts = () => as(ours.viewer, postedVideos);
  expect(await counts()).toEqual(new Map([[main.id, 3], [other.id, 1]]));
  expect((await counts()).has(quiet.id)).toBe(false);
  expect(await as(theirs.viewer, postedVideos)).toEqual(new Map([[foreign.id, 1]]));

  // The chat and AI apps are told the same, with 0 for a brand that has posted nothing.
  const told = await as(ours.viewer, async () => TOOLS.read_brands.run({}, { brands: await directory() } as Context));
  expect(told).toMatchObject({ brands: [{ brand: 'main', videos_posted: 3 }, { brand: 'other', videos_posted: 1 }, { brand: 'quiet', videos_posted: 0 }] });

  const form = new FormData();
  form.set('id', other.channel);
  form.set('confirm', 'on');
  await as(ours.owner, () => disconnect('', form));
  expect(await counts()).toEqual(new Map([[main.id, 3]]));
});

process.env.TIKTOK_CLIENT_KEY = 'key';
process.env.TIKTOK_CLIENT_SECRET = 'secret';
afterEach(() => vi.unstubAllGlobals());

/** Plays TikTok. Returns what was asked for a token. */
function tiktok(answer: (form: URLSearchParams) => object | Promise<object>) {
  const asked: URLSearchParams[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const { origin, pathname } = new URL(input);
    expect(origin).toBe('https://open.tiktokapis.com');
    if (pathname === '/v2/oauth/token/') {
      const form = init!.body as URLSearchParams;
      // TikTok turns down the charset that fetch adds by itself.
      if (new Request(input, init).headers.get('content-type') !== 'application/x-www-form-urlencoded') return Response.json({ error: 'invalid_request' });
      asked.push(form);
      return Response.json(await answer(form));
    }
    const data = pathname === '/v2/user/info/' ? { user: { open_id: 'open-1', display_name: 'Crux Lab', avatar_url: 'https://media.test/me.jpg' } }
      : pathname === '/v2/post/publish/creator_info/query/' ? {
        creator_avatar_url: 'https://media.test/me.jpg', creator_username: 'cruxlab', creator_nickname: 'Crux Lab', privacy_level_options: ['SELF_ONLY'],
        comment_disabled: false, duet_disabled: false, stitch_disabled: false, max_video_post_duration_sec: 600,
      } : null;
    if (!data) throw new Error(`TikTok has no ${pathname}`);
    return Response.json({ data, error: { code: 'ok', message: '', log_id: '1' } });
  });
  return asked;
}

/** A TikTok account whose access has run out. `read` loads it the way each run does. */
async function expired({ workspace }: Person) {
  const id = await saveAccount(systemDb(), {
    workspace_id: workspace, platform: 'tiktok', external_id: 'open-1', name: 'Crux Lab', username: 'cruxlab', picture: '',
    accessToken: 'old', expiresAt: new Date(Date.now() - 1000), refreshToken: 'refresh-1',
  });
  return async () => (await systemDb().select().from(accounts).where(eq(accounts.id, id)))[0] as Account;
}

test('two runs that need TikTok at once renew its sign-in once', async () => {
  const read = await expired((await team('renewing')).owner);
  const [one, two] = [await read(), await read()];
  const asked: URLSearchParams[] = tiktok(async form => {
    // Answers once the other run is waiting for this one, or has asked by itself.
    await vi.waitFor(async () => {
      const waiting = await db`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`;
      expect(waiting.length + asked.length).toBeGreaterThan(1);
    });
    // A replaced refresh token ends the sign-in, as on TikTok.
    return form === asked[0] ? { access_token: 'new', expires_in: 7200, refresh_token: 'refresh-2' } : { error: 'invalid_grant' };
  });
  expect(await Promise.all([accessToken(systemDb(), one), accessToken(systemDb(), two)])).toEqual(['new', 'new']);
  expect(asked.map(form => Object.fromEntries(form))).toEqual([{ client_key: 'key', client_secret: 'secret', grant_type: 'refresh_token', refresh_token: 'refresh-1' }]);

  const saved = await read();
  expect(saved.reconnect).toBe(false);
  expect(unseal(saved.refresh_token!, saved, 'refresh')).toBe('refresh-2');
  // Publishing compares these to see whose sign-in was lost.
  expect([one.refresh_token, two.refresh_token]).toEqual([saved.refresh_token, saved.refresh_token]);
  expect(await accessToken(systemDb(), saved)).toBe('new');
  expect(asked).toHaveLength(1);
});

test('a TikTok sign-in that ended has to be connected again, and one that couldn’t be renewed doesn’t', async () => {
  const read = await expired((await team('ending')).owner);
  tiktok(() => ({ error: 'server_error', error_description: 'private words' }));
  const failure = await accessToken(systemDb(), await read()).catch((error: Error) => error) as Error;
  expect(failure).not.toBeInstanceOf(SignInEnded);
  expect(failure.message).not.toContain('private words');
  expect((await read()).reconnect).toBe(false);

  tiktok(() => ({ error: 'invalid_grant', error_description: 'Refresh token is invalid or expired.' }));
  await expect(accessToken(systemDb(), await read())).rejects.toThrow(SignInEnded);
  expect((await read()).reconnect).toBe(true);
});

/** Signs in to TikTok for a brand, from the button to the page people land on. */
const signIn = (who: Person, brandId: string) => as(who, async () => {
  const site = 'https://glacier.test', headers = { host: 'glacier.test', 'x-forwarded-proto': 'https' };
  const start = await startConnection(new NextRequest(`${site}/channels/connect/tiktok?brand=${brandId}`, { headers }), 'tiktok');
  const dialog = new URL(start.headers.get('location')!), state = dialog.searchParams.get('state')!;
  expect(dialog.origin + dialog.pathname).toBe('https://www.tiktok.com/v2/auth/authorize/');
  expect(Object.fromEntries(dialog.searchParams)).toEqual({
    client_key: 'key', redirect_uri: `${site}/channels/callback/tiktok`, response_type: 'code', state,
    scope: 'user.info.basic,video.publish,video.upload', disable_auto_auth: '1',
  });
  const cookie = start.headers.get('set-cookie')!.split(';')[0];
  const end = await finishConnection(new NextRequest(`${site}/channels/callback/tiktok?${new URLSearchParams({ code: 'code', state })}`, { headers: { ...headers, cookie } }), 'tiktok');
  return end.headers.get('location');
});

test('the owner connects TikTok to a brand, but only with every permission', async () => {
  const { owner } = await team('connecting'), { id } = await brand(owner, 'connecting');
  const stored = () => db`select a.*, c.niche_id from accounts a left join channels c on c.integration_id = a.id where a.workspace_id = ${owner.workspace} and a.platform = 'tiktok'`;
  const granted = { access_token: 'access', expires_in: 7200, refresh_token: 'refresh', open_id: 'open-1' };

  tiktok(() => ({ ...granted, scope: 'user.info.basic,video.upload' }));
  expect(await signIn(owner, id)).toBe(`https://glacier.test/brands/${id}?connection=permissions`);
  expect(await stored()).toEqual([]);

  const asked = tiktok(() => ({ ...granted, scope: 'user.info.basic,video.publish,video.upload' }));
  expect(await signIn(owner, id)).toBe(`https://glacier.test/brands/${id}?connection=saved`);
  expect(Object.fromEntries(asked[0])).toEqual({
    client_key: 'key', client_secret: 'secret', grant_type: 'authorization_code', code: 'code', redirect_uri: 'https://glacier.test/channels/callback/tiktok',
  });
  const [account, ...others] = await stored();
  expect(others).toEqual([]);
  expect(account).toMatchObject({ external_id: 'open-1', name: 'Crux Lab', username: 'cruxlab', picture: 'https://media.test/me.jpg', niche_id: id });
  expect(unseal(account.access_token, account as unknown as Account, 'access')).toBe('access');
  expect(unseal(account.refresh_token, account as unknown as Account, 'refresh')).toBe('refresh');
  expect(account.access_expires_at.getTime()).toBeGreaterThan(Date.now() + 7_000_000);
});

test('a visitor’s demo has videos posted too', async () => {
  const counts = [...(await postedVideos()).values()];
  expect(counts.length).toBeGreaterThan(0);
  expect(counts.every(n => n > 0)).toBe(true);
});

test('what a TikTok account allows is only told to those who may post on it', async () => {
  const ours = await team('asking'), theirs = await team('prying'), { id: brandId } = await brand(ours.owner, 'asking');
  const id = await saveAccount(systemDb(), {
    workspace_id: ours.owner.workspace, platform: 'tiktok', external_id: 'open-2', name: 'Crux Lab', username: 'cruxlab', picture: '',
    accessToken: 'access', expiresAt: new Date(Date.now() + 7_200_000), refreshToken: 'refresh',
  });
  tiktok(() => ({ error: 'invalid_grant' }));
  const ask = () => allowed(new NextRequest(`https://glacier.test/publishing/tiktok?${new URLSearchParams({ channel: id })}`));
  expect(await (await as(ours.contributor, ask)).json()).toMatchObject({ nickname: 'Crux Lab', username: 'cruxlab', privacy: ['SELF_ONLY'], stitch: true, seconds: 600 });
  for (const [answer, status] of [[as(ours.viewer, ask), 403], [as(theirs.owner, ask), 404], [ask(), 401]] as const) expect((await answer).status).toBe(status);
  const other = await channel(ours.owner, brandId, 'facebook');
  expect((await as(ours.owner, () => allowed(new NextRequest(`https://glacier.test/publishing/tiktok?channel=${other}`)))).status).toBe(404);
  await db`update accounts set access_expires_at = now() where id = ${id}`;
  expect((await as(ours.contributor, ask)).status).toBe(409);
});

test('disconnecting YouTube ends the access at Google, or doesn’t happen', async () => {
  const { owner } = await team('leaving'), { owner: other } = await team('sharing');
  let answer = () => Response.json({}), asked: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    expect(String(input)).toBe('https://oauth2.googleapis.com/revoke');
    asked.push((init!.body as URLSearchParams).get('token')!);
    return answer();
  });
  /** A brand whose channel is signed in. */
  const connected = async (who: Person, name: string, external_id = name) => {
    const made = await brand(who, name);
    await db`update accounts set external_id = ${external_id} where id = ${made.channel}`;
    await saveAccount(systemDb(), { workspace_id: who.workspace, platform: 'youtube', external_id, name: 'Crux Lab', username: 'cruxlab', picture: 'https://media.test/me.jpg',
      accessToken: 'access', expiresAt: new Date(), refreshToken: `refresh-${name}` });
    return made.channel;
  };
  const leave = (who: Person, id: string) => {
    const form = new FormData();
    form.set('id', id);
    form.set('confirm', 'on');
    return as(who, () => disconnect('', form));
  };
  const row = async (id: string) => (await db`select name, username, picture, refresh_token, disconnected_at from accounts where id = ${id}`)[0];

  const one = await connected(owner, 'one');
  answer = () => new Response('', { status: 503 });
  expect(await leave(owner, one)).toMatch(/Nothing was changed/);
  expect(await row(one)).toMatchObject({ name: 'Crux Lab', refresh_token: expect.any(String), disconnected_at: null });
  answer = () => Response.json({});
  expect(await leave(owner, one)).toBe('');
  expect(asked).toEqual(['refresh-one', 'refresh-one']);
  expect(await row(one)).toMatchObject({ name: 'Disconnected channel', username: '', picture: '', refresh_token: null, disconnected_at: expect.any(Date) });

  // They took it back at Google first.
  const two = await connected(owner, 'two');
  answer = () => Response.json({ error: 'invalid_token' }, { status: 400 });
  expect(await leave(owner, two)).toBe('');

  // Google would sign the other workspace out as well.
  const [mine, theirs] = [await connected(owner, 'mine', 'shared'), await connected(other, 'theirs', 'shared')];
  asked = [];
  answer = () => Response.json({});
  expect(await leave(owner, mine)).toBe('');
  expect(asked).toEqual([]);
  expect(await leave(other, theirs)).toBe('');
  expect(asked).toEqual(['refresh-theirs']);
});
