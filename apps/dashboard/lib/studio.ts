import 'server-only';
import { headers } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { isDemo, ROLES, session, viaMcp, type Role } from './session';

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
  // Called without the session cookie. /mcp and /mcp/upload check the app's own, /billing/webhook Stripe's signature, and Better Auth answers the rest.
  if (/^\/(mcp|mcp\/upload|billing\/webhook|auth\/oauth2\/\w+)$/.test(request.nextUrl.pathname) && !request.headers.has('next-action')) return NextResponse.next();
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
export async function sameOrigin() {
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
