import 'server-only';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { isOnline, read, type Beat, type Script } from './data';
import { systemDb } from './db';
import { ADMIN, isDemo, SESSION, sessionToken, studioNeedsLogin, viaMcp } from './session';

export type Tip = { id: string; niche: string; mistake: string; fix: string };
export type Draft = {
  id: string; tip_id: string; niche: string; mistake: string; brief: string; created_at: Date; started_at: Date | null;
  error: string | null; narration: (Omit<Script, 'beats'> & { beats: Beat[] }) | null;
  video_id: string | null; video_status: string | null; video_stage: string | null; video_error: string | null; eligible: boolean;
};

export const STUDIO = '/videos/new';
const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
const OAUTH = 'glacier-oauth';
// Display only (sidebar footer), readable by the browser; access is decided by SESSION alone.
const PROFILE = 'glacier-profile';
const MAX_AGE = 12 * 3600;
// Secure follows the origin, so Vercel (https) and local production QA on http://127.0.0.1 both work.
export const cookie = (origin: string) => ({ httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/' } as const);

/** Whether pages show their controls, demo included. Not an auth check: requireWrite() decides who may change anything. */
export const studioAccess = async (): Promise<'open' | 'disabled'> => process.env.DATABASE_URL ? 'open' : 'disabled';

const DEMO_REFUSAL = 'Changes are off in the demo.';

/**
 * proxy.ts: signed-out visitors can open every page (as the demo; see isDemo) and call server actions, nothing else.
 * Until sign-in is configured, a deployment serves everyone the demo.
 */
export async function sessionGate(request: NextRequest) {
  // Connected apps call these without the session cookie. /mcp and /auth/token check the app's own, and /auth/register gives no access.
  if (['/mcp', '/auth/token', '/auth/register'].includes(request.nextUrl.pathname) && !request.headers.has('next-action')) return NextResponse.next();
  if (request.method === 'GET' || request.method === 'HEAD' || !await isDemo()) return NextResponse.next();
  // Next also runs 'use cache' functions by action id (first hex digit 8-f), which would return real data. Server
  // actions (0-7) refuse in requireWrite() with a message the page can show.
  if (/^[0-7][0-9a-f]+$/i.test(request.headers.get('next-action') ?? '')) return NextResponse.next();
  return Response.json({ error: DEMO_REFUSAL }, { status: 401 });
}

/**
 * Rejects cross-site requests, including to route handlers, which skip Next's server action check. Browsers send Origin on
 * every POST; its host must match the public host (x-forwarded-host on Vercel, Host locally), the same rule Next applies.
 * Returns the origin.
 */
async function sameOrigin() {
  const h = await headers();
  const origin = h.get('origin');
  const host = h.get('x-forwarded-host')?.split(',')[0].trim() || h.get('host');
  const site = h.get('sec-fetch-site');
  if (!origin || !host || URL.parse(origin)?.host !== host || (site && site !== 'same-origin')) {
    throw new Error('Cross-origin request rejected.');
  }
  return origin;
}

/**
 * Call first in every server action and upload route. Throws unless this is a same-origin request from someone signed in, or
 * came through /mcp, whose token no browser sends by itself. Returns the origin.
 */
export async function requireWrite() {
  const mcp = viaMcp.getStore();
  if (mcp) return mcp.origin;
  const origin = await sameOrigin();
  if (await isDemo()) throw new Error(DEMO_REFUSAL);
  return origin;
}

/**
 * The origin the browser used: x-forwarded-* on Vercel, Host locally. nextUrl rewrites 127.0.0.1 to localhost in dev, which
 * would break the registered redirect URI and drop the session cookie on the way back.
 */
export function publicOrigin(headers: Headers) {
  const first = (name: string) => headers.get(name)?.split(',')[0].trim();
  return `${first('x-forwarded-proto') ?? 'http'}://${first('x-forwarded-host') ?? first('host')}`;
}

/** GET /auth/google: sends the browser to Google with a one-time state cookie that also remembers where to return. */
export function googleSignIn(request: NextRequest) {
  if (!studioNeedsLogin()) return new Response('Sign-in is not configured. Set ADMIN_EMAIL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET.', { status: 503 });
  const origin = publicOrigin(request.headers);
  const { searchParams } = request.nextUrl;
  const wanted = searchParams.get('next') ?? '/';
  // Same-site paths only: "//host" and "/\host" would leave the dashboard.
  const next = /^\/(?![/\\])/.test(wanted) ? wanted : '/';
  const state = randomBytes(16).toString('hex');
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: clientId!, redirect_uri: `${origin}/auth/callback`, response_type: 'code', scope: 'openid email profile', state,
  }).toString();
  const response = NextResponse.redirect(google);
  response.cookies.set(OAUTH, `${state}:${next}`, { ...cookie(origin), path: '/auth', maxAge: 600 });
  return response;
}

/** The workspace a verified Google account signs in to. ADMIN's is always the operator's own. */
async function workspaceOf(email: string) {
  const sql = systemDb();
  const [row] = email === ADMIN ? await sql<{ id: string }[]>`update workspaces set email = ${email}
      where studio and not exists (select 1 from workspaces where email = ${email} and not studio) returning id`
    : await sql<{ id: string }[]>`update workspaces set joined_at = coalesce(joined_at, now()) where email = ${email} and not studio returning id`;
  if (!row && email === ADMIN) console.error('ADMIN_EMAIL already belongs to another workspace');
  return row?.id;
}

/** GET /auth/callback: exchanges Google's code and starts a signed 12h session, for accounts that have a workspace. */
export async function googleCallback(request: NextRequest) {
  const origin = publicOrigin(request.headers);
  const { searchParams } = request.nextUrl;
  const saved = request.cookies.get(OAUTH)?.value ?? '';
  const cut = saved.indexOf(':');
  const code = searchParams.get('code');
  // Back to the login page with a reason, keeping the page the user was headed to.
  const fail = (error: 'expired' | 'cancelled' | 'failed' | 'denied') =>
    NextResponse.redirect(new URL(`/auth/login?${new URLSearchParams({ error, next: cut < 0 ? '/' : saved.slice(cut + 1) })}`, origin));
  // The state cookie is the CSRF check: Google's redirect carries no Origin header.
  if (!studioNeedsLogin() || cut < 0 || searchParams.get('state') !== saved.slice(0, cut)) return fail('expired');
  if (!code) return fail('cancelled');
  const token = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ code, client_id: clientId!, client_secret: clientSecret!, redirect_uri: `${origin}/auth/callback`, grant_type: 'authorization_code' }),
  });
  if (!token.ok) return fail('failed');
  const { id_token } = await token.json() as { id_token: string };
  // Received directly from Google's token endpoint over TLS, so the signature needs no check (OpenID Connect Core 3.1.3.7).
  const claims = JSON.parse(Buffer.from(id_token.split('.')[1], 'base64url').toString()) as { aud?: string; iss?: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
  const issuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  const email = claims.email?.toLowerCase();
  if (claims.aud !== clientId || !issuer || claims.email_verified !== true || !email) return fail('denied');
  const workspace = await workspaceOf(email);
  if (!workspace) return fail('denied');
  const response = NextResponse.redirect(new URL(saved.slice(cut + 1), origin));
  response.cookies.set(SESSION, sessionToken(workspace, Date.now() + MAX_AGE * 1000), { ...cookie(origin), maxAge: MAX_AGE });
  response.cookies.set(PROFILE, JSON.stringify({ name: claims.name ?? email, email, picture: claims.picture ?? '' }),
    { ...cookie(origin), httpOnly: false, maxAge: MAX_AGE });
  response.cookies.set(OAUTH, '', { ...cookie(origin), path: '/auth', maxAge: 0 });
  return response;
}

export async function closeSession() {
  const origin = await sameOrigin();
  const jar = await cookies();
  jar.set(SESSION, '', { ...cookie(origin), maxAge: 0 });
  jar.set(PROFILE, '', { ...cookie(origin), httpOnly: false, maxAge: 0 });
}

/** On the Mac, start the studio worker directly instead of keeping Neon awake with a permanent listener. Throws if it can't start. */
export async function wakeStudio(): Promise<void> {
  if (process.env.GLACIER_LOCAL_STUDIO !== '1') return;
  // Distributor env carries the R2 credentials for preview uploads.
  const worker = spawn(process.execPath, ['--env-file-if-exists=../../.env', '--env-file-if-exists=../distributor/.env', 'index.ts', 'studio'], {
    cwd: '../pipeline', detached: true, stdio: ['ignore', 'inherit', 'inherit'],
  });
  await once(worker, 'spawn');
  worker.unref();
}

export async function studioData() {
  return read(async tx => {
    const [tips, drafts, [health]] = await Promise.all([
      tx<Tip[]>`select t.id, n.name as niche, t.mistake, t.fix from tips t join niches n on n.id = t.niche_id
        where n.status = 'active' and t.status = 'approved' order by n.name, t.mistake`,
      tx<Draft[]>`select r.id, r.tip_id, n.name as niche, t.mistake, r.brief, r.created_at, r.started_at, r.error, r.narration,
          r.video_id, v.status as video_status, v.stage as video_stage, v.error as video_error,
          n.status = 'active' and t.status = 'approved' as eligible
        from script_requests r join tips t on t.id = r.tip_id join niches n on n.id = t.niche_id
        left join videos v on v.id = r.video_id order by r.created_at desc`,
      tx<{last_seen: Date}[]>`select last_seen from generator_health`,
    ]);
    return { tips: [...tips], drafts: [...drafts], online: isOnline(health?.last_seen ?? null) };
  });
}
