import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET: secret } = process.env;
/** The only Google account that can sign in. */
export const ADMIN = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
/** The admin's one site-wide session cookie. */
export const SESSION = 'glacier-session';

/** Set only while /mcp runs a request whose token it checked, which makes it the admin's. Holds the dashboard's public origin. */
export const viaMcp = new AsyncLocalStorage<string>();

export function studioNeedsLogin() { return !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && secret && ADMIN); }

// AUTH_SECRET signs sessions and connected apps' access; rotating it ends both. `kind` keeps one from passing as the other.
export const signature = (value: string, kind = 'session') => createHmac('sha256', secret!).update(`${kind}:${value}`).digest('hex');

function validSession(token = '') {
  const parts = /^(\d+)\.([a-f0-9]{64})$/.exec(token);
  if (!parts || Number(parts[1]) <= Date.now()) return false;
  return timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(parts[1])));
}

/**
 * True for everyone but the admin. Decides what data a request may see: read() and the feeds in posts.ts serve sample data,
 * and requireWrite() refuses. Reads cookies, so it throws inside 'use cache': check it before calling a cached function.
 */
export async function isDemo() {
  if (viaMcp.getStore()) return false;
  if (studioNeedsLogin()) return !validSession((await cookies()).get(SESSION)?.value);
  // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
  if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return true;
  return !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test((await headers()).get('host') ?? '');
}
