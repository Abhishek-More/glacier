import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { googleClient, metaApp, saveAccount, saveMetaApp, type Platform } from '@glacier/accounts';
import { NextResponse, type NextRequest } from 'next/server';
import { giveBrands } from './brands';
import { isStudio, write } from './data';
import { systemDb } from './db';
import { session } from './session';
import { cookie, publicOrigin } from './studio';

type Provider = 'google' | 'meta';
type Keys = { id: string; secret: string };
type Found = Omit<Parameters<typeof saveAccount>[1], 'workspace_id' | 'platform'>;
type Result = 'saved' | 'cancelled' | 'expired' | 'owner' | 'permissions' | 'none' | 'setup' | 'failed';

const CONNECT = 'glacier-connect';
const CALLBACK = '/channels/callback';
const GRAPH = 'https://graph.facebook.com/v27.0';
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
};

const isPlatform = (value: string): value is Platform => Object.hasOwn(SIGN_IN, value);

/** The app keys this workspace signs in with, or null while they or a usable TOKEN_KEY are missing: without it the tokens couldn't be stored. */
async function appKeys(provider: Provider, workspace: string): Promise<Keys | null> {
  if (!/^[0-9a-f]{64}$/i.test(process.env.TOKEN_KEY ?? '')) return null;
  if (provider === 'google') return googleClient();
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

/** GET /channels/connect/[platform]: sends the owner to Google or Meta with a one-time state cookie. */
export async function startConnection(request: NextRequest, platform: string) {
  if (!isPlatform(platform)) return new Response('Not found', { status: 404 });
  const origin = publicOrigin(request.headers);
  const who = await session();
  if (!who) return NextResponse.redirect(new URL('/auth/login?next=/channels', origin));
  if (who.role !== 'owner') return NextResponse.redirect(new URL('/channels?connection=owner', origin));
  const { workspace } = who;
  const { provider, scopes } = SIGN_IN[platform];
  const keys = await appKeys(provider, workspace);
  // Customers bring their own Meta app, so they get the guide.
  if (!keys) return NextResponse.redirect(new URL(provider === 'meta' && !await isStudio() ? '/channels/meta' : '/channels?connection=setup', origin));

  const state = randomBytes(16).toString('hex');
  const options: Record<string, string> = provider === 'google'
    ? { scope: scopes.join(' '), access_type: 'offline', prompt: 'consent select_account' }
    // Without rerequest, Meta never asks again for a permission that was turned off once.
    : { scope: scopes.join(','), auth_type: 'rerequest' };
  const dialog = new URL(provider === 'google' ? 'https://accounts.google.com/o/oauth2/v2/auth' : 'https://www.facebook.com/v27.0/dialog/oauth');
  dialog.search = new URLSearchParams({
    client_id: keys.id, redirect_uri: `${origin}${CALLBACK}/${provider}`, response_type: 'code', state, ...options,
  }).toString();
  const response = NextResponse.redirect(dialog);
  response.cookies.set(CONNECT, `${state}:${platform}:${workspace}`, { ...cookie(origin), path: CALLBACK, maxAge: 600 });
  return response;
}

/** GET /channels/callback/[provider]: stores the accounts that came back, then returns to Channels with the outcome. */
export async function finishConnection(request: NextRequest, provider: string) {
  if (provider !== 'google' && provider !== 'meta') return new Response('Not found', { status: 404 });
  const origin = publicOrigin(request.headers);
  const response = NextResponse.redirect(new URL(`/channels?connection=${await connect(request, provider, origin)}`, origin));
  response.cookies.set(CONNECT, '', { ...cookie(origin), path: CALLBACK, maxAge: 0 });
  return response;
}

async function connect(request: NextRequest, provider: Provider, origin: string): Promise<Result> {
  const who = await session();
  if (!who) return 'expired';
  if (who.role !== 'owner') return 'owner';
  const workspace_id = who.workspace;
  const { searchParams } = request.nextUrl;
  // The state cookie is the CSRF check: the provider's redirect carries no Origin header.
  const [state = '', platform = '', started] = (request.cookies.get(CONNECT)?.value ?? '').split(':');
  // Someone else may have signed in on this browser since: their workspace must not get these accounts.
  if (started !== workspace_id) return 'expired';
  if (!/^[0-9a-f]{32}$/.test(state) || !isPlatform(platform) || SIGN_IN[platform].provider !== provider) return 'expired';
  const expected = Buffer.from(state);
  const received = Buffer.from(searchParams.get('state') ?? '');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return 'expired';
  const code = searchParams.get('code');
  if (searchParams.has('error') || !code) return 'cancelled';
  const keys = await appKeys(provider, workspace_id);
  if (!keys) return 'setup';

  try {
    const grant = { code, client_id: keys.id, client_secret: keys.secret, redirect_uri: `${origin}${CALLBACK}/${provider}` };
    const found = provider === 'google' ? await youtubeChannels(grant) : await metaAccounts(grant, platform, keys);
    if (!found) return 'permissions';
    if (!found.length) return 'none';
    // As the system, because a workspace can't read back the sealed tokens saveAccount compares. Not one transaction: each
    // saved account is complete by itself, and signing in again updates it.
    const ids: string[] = [];
    for (const account of found) ids.push(await saveAccount(systemDb(), { ...account, workspace_id, platform }));
    await write(tx => giveBrands(tx, ids));
    return 'saved';
  } catch (error) {
    // Only the status or the kind of error: messages can quote the response, which holds tokens.
    const { name, cause } = error as Error;
    console.error(`Connecting ${platform} failed:`, typeof cause === 'number' ? cause : name);
    return 'failed';
  }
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

type Page = {
  id: string; name: string; username?: string; picture?: { data?: { url?: string } }; access_token?: string;
  instagram_business_account?: { id: string; name?: string; username?: string; profile_picture_url?: string };
};

/** The Pages, or their linked Instagram accounts, picked in Meta's dialog. Null if a permission was left off. */
async function metaAccounts(grant: Record<string, string>, platform: Platform, keys: Keys): Promise<Found[] | null> {
  const exchange = (body: Record<string, string>) =>
    json<{ access_token: string }>(`${GRAPH}/oauth/access_token`, { method: 'POST', body: new URLSearchParams(body) });
  const short = await exchange(grant);
  // Page tokens only last if they are read with a long-lived user token.
  const { access_token: token } = await exchange({
    grant_type: 'fb_exchange_token', client_id: keys.id, client_secret: keys.secret, fb_exchange_token: short.access_token,
  });
  const appsecret_proof = createHmac('sha256', keys.secret).update(token).digest('hex');
  const graph = <T>(path: string, params: Record<string, string> = {}) =>
    json<T>(`${GRAPH}${path}?${new URLSearchParams({ ...params, appsecret_proof })}`, { headers: { Authorization: `Bearer ${token}` } });

  const permissions = await graph<{ data: { permission: string; status: string }[] }>('/me/permissions');
  const granted = new Set(permissions.data.filter(p => p.status === 'granted').map(p => p.permission));
  if (!SIGN_IN[platform].scopes.every(scope => granted.has(scope))) return null;

  // Facebook sign-in doesn't ask for instagram_basic, which the Instagram fields need.
  const fields = platform === 'instagram'
    ? 'name,access_token,instagram_business_account{id,name,username,profile_picture_url}'
    : 'id,name,username,picture{url},access_token';
  const pages: Page[] = [];
  let after: string | undefined;
  do {
    const batch = await graph<{ data: Page[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      '/me/accounts', { fields, limit: '100', ...(after && { after }) });
    pages.push(...batch.data);
    // `next` only says there is more. Its URL carries the token, so build the request from the cursor instead.
    after = batch.paging?.next && batch.paging.cursors?.after;
  } while (after);

  // ponytail: saves everything Meta returned, since its dialog is where the Pages are picked. Add a picker here if some should stay out.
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
