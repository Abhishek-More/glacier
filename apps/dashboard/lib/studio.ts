import 'server-only';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { and, eq, sql } from '@glacier/database';
import { members, workspaces } from '@glacier/database/schema';
import { cookies, headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { systemDb } from './db';
import { ADMIN, isDemo, ROLES, session, SESSION, sessionToken, signature, studioNeedsLogin, viaMcp, type Role } from './session';

const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
const OAUTH = 'glacier-oauth';
// Display only (sidebar footer), readable by the browser; access is decided by SESSION alone.
const PROFILE = 'glacier-profile';
const MAX_AGE = 30 * 24 * 3600;
// Secure follows the origin, so Vercel (https) and local production QA on http://127.0.0.1 both work.
export const cookie = (origin: string) => ({ httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/' } as const);

/** Whether pages show their controls, demo included. Not an auth check: requireWrite() decides who may change anything. */
export const studioAccess = async (): Promise<'open' | 'disabled'> => process.env.DATABASE_URL ? 'open' : 'disabled';

const DEMO_REFUSAL = 'Changes are off in the demo.';
const allowed = (role: Role, needs: Role) => ROLES.indexOf(role) >= ROLES.indexOf(needs);

/** Whether to show controls that need this role. The demo shows them all. Not an auth check, like studioAccess(). */
export async function can(needs: Role) {
  const who = await session();
  return !who || allowed(who.role, needs);
}

/**
 * proxy.ts: signed-out visitors can open every page (as the demo; see isDemo) and call server actions, nothing else.
 * Until sign-in is configured, a deployment serves everyone the demo.
 */
export async function sessionGate(request: NextRequest) {
  // Connected apps call these without the session cookie. /mcp, /mcp/upload and /auth/token check the app's own, and /auth/register gives no access.
  if (['/mcp', '/mcp/upload', '/auth/token', '/auth/register'].includes(request.nextUrl.pathname) && !request.headers.has('next-action')) return NextResponse.next();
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
 * came through /mcp, whose token no browser sends by itself, and that person's role is at least `needs`. Returns the origin.
 */
export async function requireWrite(needs: Role = 'editor') {
  const mcp = viaMcp.getStore();
  const origin = mcp ? mcp.origin : await sameOrigin();
  const who = await session();
  if (!who) throw new Error(DEMO_REFUSAL);
  if (!allowed(who.role, needs)) throw new Error(needs === 'owner' ? 'Only the owner of this workspace can do that.' : 'Your role doesn’t allow that. Ask the owner of this workspace.');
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
  const next = searchParams.get('next') ?? '/';
  const state = randomBytes(16).toString('hex');
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: clientId!, redirect_uri: `${origin}/auth/callback`, response_type: 'code', scope: 'openid email profile', state,
  }).toString();
  const response = NextResponse.redirect(google);
  response.cookies.set(OAUTH, `${state}:${next}`, { ...cookie(origin), path: '/auth', maxAge: 600 });
  return response;
}

/** The member a verified Google account signs in as. ADMIN always owns the operator's own workspace. */
async function memberOf(email: string) {
  const db = systemDb();
  if (email === ADMIN) {
    // The database makes the owner follow this address.
    const own = await db.execute(sql`update workspaces set email = ${email} where studio and not exists (
      select 1 from members m join workspaces w on w.id = m.workspace_id where m.email = ${email} and not (w.studio and m.role = 'owner')) returning id`);
    if (!own.length) {
      console.error('ADMIN_EMAIL already belongs to another workspace');
      return undefined;
    }
  }
  const [row] = await db.update(members).set({ joined_at: sql`coalesce(${members.joined_at}, now())` }).where(eq(members.email, email))
    .returning({ id: members.id, workspace: members.workspace_id, role: members.role });
  if (row?.role === 'owner') {
    await db.update(workspaces).set({ joined_at: sql`coalesce(${workspaces.joined_at}, now())` }).where(and(eq(workspaces.id, row.workspace), eq(workspaces.studio, false)));
  }
  return row?.id;
}

/** The cookies of a response, or of the request a server action answers. */
type Jar = { set(name: string, value: string, options: object): unknown };
/** Starts a signed 30-day session. */
function startSession(jar: Jar, origin: string, member: string, profile: { name: string; email: string; picture: string }) {
  jar.set(SESSION, sessionToken(member, Date.now() + MAX_AGE * 1000), { ...cookie(origin), maxAge: MAX_AGE });
  jar.set(PROFILE, JSON.stringify(profile), { ...cookie(origin), httpOnly: false, maxAge: MAX_AGE });
}

const REVIEWER = process.env.REVIEWER_EMAIL?.trim().toLowerCase() ?? '';
const REVIEWER_PASSWORD = process.env.REVIEWER_PASSWORD ?? '';
// ponytail: tries aren't limited, so a password short enough to guess counts as none. Limit them if people get passwords too.
export const reviewerLogin = () => studioNeedsLogin() && !!REVIEWER && REVIEWER !== ADMIN && REVIEWER_PASSWORD.length >= 24;

/** Signs in Meta's app reviewers, who have no invited Google account. Only ever opens the workspace of an invited person, never the operator's. */
export async function reviewerSignIn(email: string, password: string) {
  const origin = await sameOrigin();
  if (!reviewerLogin()) return false;
  const [given, expected] = [password, REVIEWER_PASSWORD].map(value => Buffer.from(signature(value, 'reviewer')));
  if (!timingSafeEqual(given, expected) || email.trim().toLowerCase() !== REVIEWER) return false;
  const [invited] = await systemDb().select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.email, REVIEWER), eq(workspaces.studio, false)));
  const member = invited && await memberOf(REVIEWER);
  if (!member) return false;
  startSession(await cookies(), origin, member, { name: 'Reviewer', email: REVIEWER, picture: '' });
  return true;
}

/** GET /auth/callback: exchanges Google's code and starts a signed 30-day session, for accounts that belong to a workspace. */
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
  const member = await memberOf(email);
  if (!member) return fail('denied');
  // Only pages of this dashboard. The parsed address is what counts: a path like "//host" leaves it.
  const next = URL.parse(saved.slice(cut + 1), origin);
  const response = NextResponse.redirect(next?.origin === origin ? next : new URL('/', origin));
  startSession(response.cookies, origin, member, { name: claims.name ?? email, email, picture: claims.picture ?? '' });
  response.cookies.set(OAUTH, '', { ...cookie(origin), path: '/auth', maxAge: 0 });
  return response;
}

export async function closeSession() {
  const origin = await sameOrigin();
  const jar = await cookies();
  jar.set(SESSION, '', { ...cookie(origin), maxAge: 0 });
  jar.set(PROFILE, '', { ...cookie(origin), httpOnly: false, maxAge: 0 });
}
