import 'server-only';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import postgres from 'postgres';
import { isOnline, read, type Beat, type Script } from './data';

export type Tip = { id: string; niche: string; mistake: string; fix: string };
export type Draft = {
  id: string; tip_id: string; niche: string; mistake: string; brief: string; created_at: Date; started_at: Date | null;
  error: string | null; narration: (Omit<Script, 'beats'> & { beats: Beat[] }) | null;
  video_id: string | null; video_status: string | null; video_stage: string | null; video_error: string | null; eligible: boolean;
};

export const STUDIO = '/pipelines/new';
/** The only Google account that can sign in. */
export const ADMIN = 'abhimore74@gmail.com';
const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret, AUTH_SECRET: secret } = process.env;
// One site-wide session.
const SESSION = 'glacier-session';
const OAUTH = 'glacier-oauth';
// Display only (sidebar footer), readable by the browser; access is decided by SESSION alone.
const PROFILE = 'glacier-profile';
const MAX_AGE = 12 * 3600;
// Secure follows the origin, so Vercel (https) and local production QA on http://127.0.0.1 both work.
const cookie = (origin: string) => ({ httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/' } as const);

export function studioNeedsLogin() { return !!(clientId && clientSecret && secret); }

// AUTH_SECRET signs sessions; rotating it signs everyone out.
const signature = (value: string) => createHmac('sha256', secret!).update(`session:${value}`).digest('hex');

export async function studioAccess(): Promise<'open' | 'locked' | 'disabled'> {
  if (!process.env.DATABASE_URL) return 'disabled';
  if (!studioNeedsLogin()) {
    // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
    if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return 'disabled';
    const host = (await headers()).get('host') ?? '';
    return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'open' : 'disabled';
  }
  return validSession((await cookies()).get(SESSION)?.value) ? 'open' : 'locked';
}

function validSession(token = '') {
  const parts = /^(\d+)\.([a-f0-9]{64})$/.exec(token);
  if (!parts || Number(parts[1]) <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(parts[1])));
}

/** proxy.ts: every page, action and route needs the admin session; signed-out GETs go to the login page and come back. */
export function sessionGate(request: NextRequest) {
  if (!studioNeedsLogin()) {
    // Local `pnpm dev` stays open (studioAccess still requires loopback). A deployment without sign-in serves nothing.
    if (process.env.NODE_ENV === 'development' && process.env.GLACIER_LOCAL_STUDIO === '1') return NextResponse.next();
    return new Response('Sign-in is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET.', { status: 503 });
  }
  if (validSession(request.cookies.get(SESSION)?.value)) return NextResponse.next();
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Sign in to continue.', { status: 401 });
  const target = new URL('/auth/login', publicOrigin(request));
  target.searchParams.set('next', request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(target);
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

/** Call first in every server action and upload route. Throws unless this is a same-origin request with an open session. */
export async function requireWrite(): Promise<void> {
  await sameOrigin();
  if (await studioAccess() !== 'open') throw new Error('Sign in to make changes.');
}

let pool: postgres.Sql | undefined;
/** Writable connection. Not an auth check: call requireWrite() first. */
export function writeDb(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL');
  return pool ??= postgres(url, { max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
}

/**
 * The origin the browser used: x-forwarded-* on Vercel, Host locally. nextUrl rewrites 127.0.0.1 to localhost in dev, which
 * would break the registered redirect URI and drop the session cookie on the way back.
 */
function publicOrigin(request: NextRequest) {
  const first = (name: string) => request.headers.get(name)?.split(',')[0].trim();
  return `${first('x-forwarded-proto') ?? request.nextUrl.protocol.slice(0, -1)}://${first('x-forwarded-host') ?? first('host')}`;
}

/** GET /auth/google: sends the browser to Google with a one-time state cookie that also remembers where to return. */
export function googleSignIn(request: NextRequest) {
  if (!studioNeedsLogin()) return new Response('Google sign-in is not configured.', { status: 503 });
  const origin = publicOrigin(request);
  const { searchParams } = request.nextUrl;
  const wanted = searchParams.get('next') ?? '/';
  // Same-site paths only: "//host" and "/\host" would leave the dashboard.
  const next = /^\/(?![/\\])/.test(wanted) ? wanted : '/';
  const state = randomBytes(16).toString('hex');
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: clientId!, redirect_uri: `${origin}/auth/callback`, response_type: 'code', scope: 'openid email profile', state, login_hint: ADMIN,
  }).toString();
  const response = NextResponse.redirect(google);
  response.cookies.set(OAUTH, `${state}:${next}`, { ...cookie(origin), path: '/auth', maxAge: 600 });
  return response;
}

/** GET /auth/callback: exchanges Google's code and starts a signed 12h session for ADMIN only. */
export async function googleCallback(request: NextRequest) {
  const origin = publicOrigin(request);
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
  if (claims.aud !== clientId || !issuer || claims.email_verified !== true || claims.email?.toLowerCase() !== ADMIN) return fail('denied');
  const expires = String(Date.now() + MAX_AGE * 1000);
  const response = NextResponse.redirect(new URL(saved.slice(cut + 1), origin));
  response.cookies.set(SESSION, `${expires}.${signature(expires)}`, { ...cookie(origin), maxAge: MAX_AGE });
  response.cookies.set(PROFILE, JSON.stringify({ name: claims.name ?? ADMIN, email: ADMIN, picture: claims.picture ?? '' }),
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
