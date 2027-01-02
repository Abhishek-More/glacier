import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { googleClient, metaApp, saveAccount, saveMetaApp, seal, TIKTOK_FORM, tiktokClient, unseal, type Platform } from '@glacier/accounts';
import { and, eq, isNull, refusal, sql } from '@glacier/database';
import { accounts, channels, niches } from '@glacier/database/schema';
import { tiktokCreator } from '@glacier/publisher';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { moveToBrand, noRoom } from './brands';
import { brandName, isStudio, UUID, write } from './data';
import { systemDb } from './db';
import { session } from './session';
import { cookie, publicOrigin } from './studio';

type Provider = 'google' | 'meta' | 'tiktok';
type Keys = { id: string; secret: string };
type Found = Omit<Parameters<typeof saveAccount>[1], 'workspace_id' | 'platform'>;
type Result = 'saved' | 'cancelled' | 'expired' | 'owner' | 'permissions' | 'none' | 'setup' | 'used' | 'other' | 'full' | 'failed';
/** What a sign-in is for: a brand's first channel on a platform, or a channel that has to sign in again. */
type Target = { kind: 'brand' | 'channel'; id: string };
/** How it ended. `brand` is the page to return to, and `pick` the sealed sign-in while someone still has to choose one of its accounts. */
type Outcome = { result: Result; brand?: string; pick?: string };

const CONNECT = 'glacier-connect';
/** The addresses saved in Google's, Meta's and TikTok's settings, so they stay. */
const CALLBACK = '/channels/callback';
const PICK = 'glacier-pick';
const GRAPH = 'https://graph.facebook.com/v27.0';
/** Where people sign in, and what the app's id is called there. */
const DIALOG: Record<Provider, { url: string; id: string }> = {
  google: { url: 'https://accounts.google.com/o/oauth2/v2/auth', id: 'client_id' },
  meta: { url: 'https://www.facebook.com/v27.0/dialog/oauth', id: 'client_id' },
  tiktok: { url: 'https://www.tiktok.com/v2/auth/authorize/', id: 'client_key' },
};
const SIGN_IN: Record<Platform, { provider: Provider; scopes: string[] }> = {
  youtube: { provider: 'google', scopes: [
    'https://www.googleapis.com/auth/youtube.force-ssl', 'https://www.googleapis.com/auth/yt-analytics.readonly',
  ] },
  facebook: { provider: 'meta', scopes: [
    'pages_show_list', 'business_management', 'pages_manage_posts', 'pages_manage_engagement', 'pages_read_engagement', 'pages_read_user_content',
    'read_insights',
  ] },
  instagram: { provider: 'meta', scopes: [
    'instagram_basic', 'instagram_content_publish', 'instagram_manage_comments', 'instagram_manage_insights',
    'pages_show_list', 'pages_read_engagement', 'business_management',
  ] },
  tiktok: { provider: 'tiktok', scopes: ['user.info.basic', 'video.publish', 'video.upload'] },
};

const isPlatform = (value: string): value is Platform => Object.hasOwn(SIGN_IN, value);

/** The app keys this workspace signs in with, or null while they or a usable TOKEN_KEY are missing: without it the tokens couldn't be stored. */
async function appKeys(provider: Provider, workspace: string): Promise<Keys | null> {
  if (!/^[0-9a-f]{64}$/i.test(process.env.TOKEN_KEY ?? '')) return null;
  if (provider === 'google') return googleClient();
  if (provider === 'tiktok') return tiktokClient();
  const app = await metaApp(systemDb(), workspace);
  return app?.id ? app : null;
}

/** Checks a customer's own Meta app with Meta and stores it. Returns a problem to show, or ''. */
export async function addMetaApp(workspace_id: string, { id, secret }: Keys): Promise<string> {
  let response: Response;
  try {
    // Meta only answers when the two belong together.
    response = await fetch(`${GRAPH}/${id}?fields=name`, {
      headers: { Authorization: `Bearer ${id}|${secret}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
  } catch {
    return 'Glacier couldn’t reach Meta. Try again in a minute.';
  }
  if (response.status >= 500 || response.status === 429) return 'Meta isn’t answering right now. Try again in a minute.';
  if (!response.ok) return 'Meta says these two don’t belong together. Copy both again from the same app. For the secret, press Show first.';
  const { name } = await response.json() as { name?: string };
  await saveMetaApp(systemDb(), { workspace_id, id, name: name || id, secret });
  return '';
}

/** GET /channels/connect/[platform]?brand= or ?channel=: sends the owner to Google, Meta or TikTok with a one-time state cookie. */
export async function startConnection(request: NextRequest, platform: string) {
  if (!isPlatform(platform)) return new Response('Not found', { status: 404 });
  const origin = publicOrigin(request.headers);
  const { searchParams } = request.nextUrl;
  const [brand, channel] = [searchParams.get('brand') ?? '', searchParams.get('channel') ?? ''];
  const target = UUID.test(brand) ? `brand.${brand}` : /^[\w-]{1,100}$/.test(channel) ? `channel.${channel}` : null;
  const back = UUID.test(brand) ? `/brands/${brand}` : '/brands';
  const who = await session();
  if (!who) return NextResponse.redirect(new URL(`/auth/login?${new URLSearchParams({ next: back })}`, origin));
  if (!target) return NextResponse.redirect(new URL('/brands', origin));
  if (who.role !== 'owner') return NextResponse.redirect(new URL(`${back}?connection=owner`, origin));
  const { workspace } = who;
  const { provider, scopes } = SIGN_IN[platform];
  const keys = await appKeys(provider, workspace);
  // Customers bring their own Meta app, so they get the guide.
  if (!keys) return NextResponse.redirect(new URL(provider === 'meta' && !await isStudio() ? `/brands/meta${UUID.test(brand) ? `?brand=${brand}` : ''}` : `${back}?connection=setup`, origin));

  const state = randomBytes(16).toString('hex');
  const options: Record<string, string> = provider === 'google'
    ? { scope: scopes.join(' '), access_type: 'offline', prompt: 'consent select_account' }
    // Without disable_auto_auth, TikTok skips its page and returns with the account of last time.
    : provider === 'tiktok' ? { scope: scopes.join(','), disable_auto_auth: '1' }
    // Without rerequest, Meta never asks again for a permission that was turned off once.
    : { scope: scopes.join(','), auth_type: 'rerequest' };
  const dialog = new URL(DIALOG[provider].url);
  dialog.search = new URLSearchParams({
    [DIALOG[provider].id]: keys.id, redirect_uri: `${origin}${CALLBACK}/${provider}`, response_type: 'code', state, ...options,
  }).toString();
  const response = NextResponse.redirect(dialog);
  response.cookies.set(CONNECT, `${state}:${platform}:${workspace}:${target}`, { ...cookie(origin), path: CALLBACK, maxAge: 600 });
  return response;
}

/** GET /channels/callback/[provider]: stores the channel that came back, then returns to its brand with the outcome. */
export async function finishConnection(request: NextRequest, provider: string) {
  if (!Object.hasOwn(DIALOG, provider)) return new Response('Not found', { status: 404 });
  const origin = publicOrigin(request.headers);
  // The state cookie is the CSRF check: the provider's redirect carries no Origin header.
  const [state = '', platform = '', workspace = '', target = ''] = (request.cookies.get(CONNECT)?.value ?? '').split(':');
  const [kind, id] = [target.slice(0, target.indexOf('.')), target.slice(target.indexOf('.') + 1)];
  const { result, brand = kind === 'brand' ? id : undefined, pick } = isPlatform(platform) && SIGN_IN[platform].provider === provider && (kind === 'brand' || kind === 'channel')
    ? await connect(request, origin, { state, platform, workspace, target: { kind, id } }) : { result: 'expired' } as Outcome;
  const page = brand && UUID.test(brand) ? `/brands/${brand}` : '/brands';
  const response = NextResponse.redirect(new URL(`${page}?${pick ? `pick=${platform}` : `connection=${result}`}`, origin));
  response.cookies.set(CONNECT, '', { ...cookie(origin), path: CALLBACK, maxAge: 0 });
  if (pick) response.cookies.set(PICK, pick, { ...cookie(origin), path: '/brands', maxAge: 600 });
  return response;
}

async function connect(request: NextRequest, origin: string, started: { state: string; platform: Platform; workspace: string; target: Target }): Promise<Outcome> {
  const { platform, target } = started;
  const who = await session();
  if (!who) return { result: 'expired' };
  if (who.role !== 'owner') return { result: 'owner' };
  const workspace = who.workspace;
  const { searchParams } = request.nextUrl;
  // Someone else may have signed in on this browser since: their workspace must not get these accounts.
  if (started.workspace !== workspace || !/^[0-9a-f]{32}$/.test(started.state)) return { result: 'expired' };
  const expected = Buffer.from(started.state);
  const received = Buffer.from(searchParams.get('state') ?? '');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return { result: 'expired' };
  const code = searchParams.get('code');
  if (searchParams.has('error') || !code) return { result: 'cancelled' };
  const { provider } = SIGN_IN[platform];
  const keys = await appKeys(provider, workspace);
  if (!keys) return { result: 'setup' };

  try {
    const grant = { code, [DIALOG[provider].id]: keys.id, client_secret: keys.secret, redirect_uri: `${origin}${CALLBACK}/${provider}` };
    const token = provider === 'meta' ? await metaSignIn(grant, platform, keys) : '';
    const found = token === null ? null : provider === 'meta' ? await metaAccounts(token, platform, keys)
      : provider === 'tiktok' ? await tiktokAccount(grant) : await youtubeChannels(grant);
    if (!found) return { result: 'permissions' };
    if (!found.length) return { result: 'none' };

    const known = await knownAccounts(workspace, platform);
    // One sign-in often covers several connected channels, so it renews all of them. As the system, because a workspace can't
    // read back the sealed tokens saveAccount compares. Not one transaction: each saved account is complete by itself.
    for (const account of found) if (known.has(account.external_id)) await saveAccount(systemDb(), { ...account, workspace_id: workspace, platform });
    if (target.kind === 'channel') {
      const wanted = [...known].find(([, { id }]) => id === target.id);
      return { result: wanted && found.some(a => a.external_id === wanted[0]) ? 'saved' : 'other', brand: wanted?.[1].brand ?? undefined };
    }
    const free = found.filter(a => !known.get(a.external_id)?.brand);
    if (!free.length) return { result: 'used' };
    // Google's own dialog already asked which channel, and a TikTok sign-in is one account.
    if (found.length === 1 || !token) return { result: await place(workspace, platform, target.id, free[0]) };
    return { result: 'saved', pick: seal(token, pickOwner(workspace, platform, target.id), 'access') };
  } catch (error) {
    // Only the status, TikTok's error code or the kind of error: messages can quote the response, which holds tokens.
    const { name, cause } = refusal(error) ?? error as Error;
    console.error(`Connecting ${platform} failed:`, typeof cause === 'number' || typeof cause === 'string' ? cause : name);
    return { result: 'failed' };
  }
}

/** The workspace's connected accounts on a platform by their id there, each with the brand it is in. */
const knownAccounts = async (workspace: string, platform: Platform) => new Map((await systemDb()
  .select({ external_id: accounts.external_id, id: accounts.id, brand: niches.id, name: sql<string | null>`${brandName}` })
  .from(accounts).leftJoin(channels, eq(channels.integration_id, accounts.id)).leftJoin(niches, eq(niches.id, channels.niche_id))
  .where(and(eq(accounts.workspace_id, workspace), eq(accounts.platform, platform), isNull(accounts.disconnected_at)))).map(({ external_id, ...row }) => [external_id, row]));

/** Connects one account to a brand. */
async function place(workspace: string, platform: Platform, brand: string, account: Found): Promise<Result> {
  // Asked first, so an account that has nowhere to go isn't stored.
  if (await write(tx => noRoom(tx, brand, platform))) return 'full';
  const id = await saveAccount(systemDb(), { ...account, workspace_id: workspace, platform });
  return await write(tx => moveToBrand(tx, id, { id: brand })) ? 'full' : 'saved';
}

// Only opens for the workspace, platform and brand the sign-in was for.
const pickOwner = (workspace_id: string, platform: Platform, brand: string) => ({ workspace_id, platform, external_id: `pick:${brand}` });

/** The accounts of a Meta sign-in that is waiting for a choice, or null once it is over. */
async function waiting(platform: string, brand: string) {
  const who = await session();
  const sealed = (await cookies()).get(PICK)?.value;
  if (!who || who.role !== 'owner' || !sealed || !isPlatform(platform)) return null;
  const keys = await appKeys(SIGN_IN[platform].provider, who.workspace);
  if (!keys) return null;
  try {
    const found = await metaAccounts(unseal(sealed, pickOwner(who.workspace, platform, brand), 'access'), platform, keys);
    return { found, platform, workspace: who.workspace, known: await knownAccounts(who.workspace, platform) };
  } catch (error) {
    const { name, cause } = refusal(error) ?? error as Error;
    console.error(`Choosing on ${platform} failed:`, typeof cause === 'number' ? cause : name);
    return null;
  }
}

export type Choice = { id: string; name: string; handle: string; /** The brand that has it. */ usedBy: string | null };
export async function choices(platform: string, brand: string): Promise<Choice[] | null> {
  const open = await waiting(platform, brand);
  return open && open.found.map(a => ({ id: a.external_id, name: a.name, handle: a.username, usedBy: open.known.get(a.external_id)?.name ?? null }))
    .sort((a, b) => Number(!!a.usedBy) - Number(!!b.usedBy) || a.name.localeCompare(b.name));
}

/** Connects the chosen account of a waiting sign-in. The browser only says which one: what it can be is read from Meta again. */
export async function choose(platform: string, brand: string, id: string): Promise<Result> {
  const open = await waiting(platform, brand);
  if (!open) return 'expired';
  const account = open.found.find(a => a.external_id === id);
  if (!account) return 'other';
  if (open.known.get(id)?.brand) return 'used';
  // The cookie stays until it expires: without it, the page behind the window would report an expired sign-in.
  return place(open.workspace, open.platform, brand, account);
}

async function json<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('The platform refused the request.', { cause: response.status });
  return await response.json() as T;
}

/** The channel picked in Google's dialog, or null if a permission was left off. */
async function youtubeChannels(grant: Record<string, string>): Promise<Found[] | null> {
  const token = await json<{ access_token: string; expires_in: number; refresh_token?: string; scope?: string }>('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ ...grant, grant_type: 'authorization_code' }),
  });
  const expiresAt = new Date(Date.now() + token.expires_in * 1000);
  const granted = token.scope?.split(' ') ?? [];
  const refreshToken = token.refresh_token;
  if (!refreshToken || !SIGN_IN.youtube.scopes.every(scope => granted.includes(scope))) return null;
  const { items = [] } = await json<{
    items?: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { default?: { url: string } } } }[];
  }>('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { Authorization: `Bearer ${token.access_token}` } });
  return items.map(({ id, snippet }) => ({
    external_id: id, name: snippet.title, username: snippet.customUrl?.replace(/^@/, '') ?? '', picture: snippet.thumbnails?.default?.url ?? '',
    accessToken: token.access_token, expiresAt, refreshToken,
  }));
}

/** The account that signed in to TikTok, or null if a permission was left off. */
async function tiktokAccount(grant: Record<string, string>): Promise<Found[] | null> {
  const token = await json<{ access_token?: string; expires_in?: number; refresh_token?: string; scope?: string; error?: string }>('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: TIKTOK_FORM, body: new URLSearchParams({ ...grant, grant_type: 'authorization_code' }),
  });
  // Errors can come with HTTP 200.
  if (!token.access_token || !token.expires_in) throw new Error('TikTok refused the sign-in.', { cause: token.error });
  const { access_token: accessToken, refresh_token: refreshToken } = token;
  const expiresAt = new Date(Date.now() + token.expires_in * 1000);
  const granted = token.scope?.split(',') ?? [];
  if (!refreshToken || !SIGN_IN.tiktok.scopes.every(scope => granted.includes(scope))) return null;
  const { data } = await json<{ data?: { user?: { open_id?: string; display_name?: string; avatar_url?: string } } }>(
    'https://open.tiktokapis.com/v2/user/info/?fields=open_id,avatar_url,display_name', { headers: { Authorization: `Bearer ${accessToken}` } });
  const user = data?.user;
  if (!user?.open_id) throw new Error('TikTok didn’t say whose sign-in this is.');
  // Only this call has the handle, and it also fails for an account that can't post right now.
  const username = await tiktokCreator(accessToken, AbortSignal.timeout(20_000)).then(creator => creator.username, () => '');
  return [{ external_id: user.open_id, name: user.display_name || username || 'TikTok', username, picture: user.avatar_url ?? '', accessToken, expiresAt, refreshToken }];
}

type Page = {
  id: string; name: string; username?: string; picture?: { data?: { url?: string } }; access_token?: string;
  instagram_business_account?: { id: string; name?: string; username?: string; profile_picture_url?: string };
};

const proofOf = (token: string, keys: Keys) => createHmac('sha256', keys.secret).update(token).digest('hex');
const graph = <T>(path: string, token: string, keys: Keys, params: Record<string, string> = {}) =>
  json<T>(`${GRAPH}${path}?${new URLSearchParams({ ...params, appsecret_proof: proofOf(token, keys) })}`, { headers: { Authorization: `Bearer ${token}` } });

/** A token for everything picked in Meta's dialog, or null if a permission was left off. */
async function metaSignIn(grant: Record<string, string>, platform: Platform, keys: Keys): Promise<string | null> {
  const exchange = (body: Record<string, string>) =>
    json<{ access_token: string }>(`${GRAPH}/oauth/access_token`, { method: 'POST', body: new URLSearchParams(body) });
  const short = await exchange(grant);
  // Page tokens only last if they are read with a long-lived user token.
  const { access_token: token } = await exchange({
    grant_type: 'fb_exchange_token', client_id: keys.id, client_secret: keys.secret, fb_exchange_token: short.access_token,
  });
  const permissions = await graph<{ data: { permission: string; status: string }[] }>('/me/permissions', token, keys);
  const granted = new Set(permissions.data.filter(p => p.status === 'granted').map(p => p.permission));
  return SIGN_IN[platform].scopes.every(scope => granted.has(scope)) ? token : null;
}

/** The Pages, or their linked Instagram accounts, that a Meta sign-in covers. */
async function metaAccounts(token: string, platform: Platform, keys: Keys): Promise<Found[]> {
  // Facebook sign-in doesn't ask for instagram_basic, which the Instagram fields need.
  const fields = platform === 'instagram'
    ? 'name,access_token,instagram_business_account{id,name,username,profile_picture_url}'
    : 'id,name,username,picture{url},access_token';
  const pages: Page[] = [];
  let after: string | undefined;
  do {
    const batch = await graph<{ data: Page[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      '/me/accounts', token, keys, { fields, limit: '100', ...(after && { after }) });
    pages.push(...batch.data);
    // `next` only says there is more. Its URL carries the token, so build the request from the cursor instead.
    after = batch.paging?.next && batch.paging.cursors?.after;
  } while (after);

  return pages.flatMap(({ access_token: accessToken, instagram_business_account: instagram, ...page }): Found[] => {
    if (!accessToken) return []; // Meta leaves it out when this person can't manage the Page.
    const tokens = { accessToken, expiresAt: null, refreshToken: null };
    if (platform === 'facebook') {
      return [{ external_id: page.id, name: page.name, username: page.username ?? '', picture: page.picture?.data?.url ?? '', ...tokens }];
    }
    if (!instagram) return [];
    const { id, username = '', name, profile_picture_url: picture = '' } = instagram;
    return [{ external_id: id, name: name || username || page.name, username, picture, ...tokens }];
  });
}
