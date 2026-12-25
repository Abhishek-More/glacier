import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { workspaceId } from '@glacier/accounts';
import { cookies, headers } from 'next/headers';
import { systemDb } from './db';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET: secret } = process.env;
/** The Google account that signs in to the operator's own workspace. Other workspaces name theirs in the database. */
export const ADMIN = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
/** The one site-wide session cookie. */
export const SESSION = 'glacier-session';

/** Set only while /mcp runs a request whose token it checked: the workspace that allowed the app, and the dashboard's public origin. */
export const viaMcp = new AsyncLocalStorage<{ workspace: string; studio: boolean; origin: string }>();

export function studioNeedsLogin() { return !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && secret && ADMIN); }

// AUTH_SECRET signs sessions and connected apps' access; rotating it ends both. `kind` keeps one from passing as the other.
export const signature = (value: string, kind = 'session') => createHmac('sha256', secret!).update(`${kind}:${value}`).digest('hex');

/** A session cookie for one workspace, good until `expires` (ms). */
export const sessionToken = (workspace: string, expires: number) => `${workspace}.${expires}.${signature(`${workspace}.${expires}`)}`;

function sessionWorkspace(token = '') {
  const [, workspace, expires, given] = /^([0-9a-f-]{36})\.(\d+)\.([a-f0-9]{64})$/.exec(token) ?? [];
  if (!given || Number(expires) <= Date.now()) return null;
  return timingSafeEqual(Buffer.from(given), Buffer.from(signature(`${workspace}.${expires}`))) ? workspace : null;
}

/**
 * The workspace this request belongs to, or null for a signed-out visitor, who gets the demo. Decides what data a request may
 * see and change. Reads cookies, so it throws inside 'use cache': call it before a cached function.
 */
export async function signedIn(): Promise<string | null> {
  const mcp = viaMcp.getStore();
  if (mcp) return mcp.workspace;
  if (studioNeedsLogin()) return sessionWorkspace((await cookies()).get(SESSION)?.value);
  // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
  if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return null;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test((await headers()).get('host') ?? '')) return null;
  return workspaceId(systemDb());
}

export const isDemo = async () => !await signedIn();
