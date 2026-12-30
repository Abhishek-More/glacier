import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { workspaceId } from '@glacier/accounts';
import { eq } from '@glacier/database';
import { members, workspaces } from '@glacier/database/schema';
import { cookies, headers } from 'next/headers';
import { cache } from 'react';
import { systemDb } from './db';

const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET: secret } = process.env;
/** The Google account that signs in to the operator's own workspace. Other workspaces name theirs in the database. */
export const ADMIN = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
/** The one site-wide session cookie. */
export const SESSION = 'glacier-session';

/** What a member may do, least first. Each one also may do everything before it; see 046_teams.sql. */
export const ROLES = ['viewer', 'contributor', 'editor', 'owner'] as const;
export type Role = (typeof ROLES)[number];
/** `member` is null only in local development without sign-in. `studio` and `zone` are the workspace's; see isStudio() and zone(). */
export type Session = { workspace: string; member: string | null; role: Role; studio: boolean; zone: string };

/** Set only while /mcp runs a request whose token it checked: the member who allowed the app, which of their connections it is, and the dashboard's public origin. */
export const viaMcp = new AsyncLocalStorage<Session & { connection: string; origin: string }>();

export function studioNeedsLogin() { return !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && secret && ADMIN); }

// AUTH_SECRET signs sessions and connected apps' access; rotating it ends both. `kind` keeps one from passing as the other.
export const signature = (value: string, kind = 'session') => createHmac('sha256', secret!).update(`${kind}:${value}`).digest('hex');

/** A session cookie for one member, good until `expires` (ms). */
export const sessionToken = (member: string, expires: number) => `${member}.${expires}.${signature(`${member}.${expires}`)}`;

/** Looked up every time, so removing someone or changing their role counts at once. */
async function sessionMember(token = ''): Promise<Session | null> {
  const [, member, expires, given] = /^([0-9a-f-]{36})\.(\d+)\.([a-f0-9]{64})$/.exec(token) ?? [];
  if (!given || Number(expires) <= Date.now()) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(signature(`${member}.${expires}`)))) return null;
  const [row] = await systemDb().select({ workspace: workspaces.id, role: members.role, studio: workspaces.studio, zone: workspaces.time_zone })
    .from(members).innerJoin(workspaces, eq(workspaces.id, members.workspace_id)).where(eq(members.id, member));
  return row ? { ...row, role: row.role as Role, member } : null;
}

/**
 * Who this request belongs to, or null for a signed-out visitor, who gets the demo. Decides what data a request may
 * see and change. Reads cookies, so it throws inside 'use cache': call it before a cached function.
 */
export const session = cache(async (): Promise<Session | null> => {
  const mcp = viaMcp.getStore();
  if (mcp) return mcp;
  if (studioNeedsLogin()) return sessionMember((await cookies()).get(SESSION)?.value);
  // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
  if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return null;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test((await headers()).get('host') ?? '')) return null;
  const workspace = await workspaceId(systemDb());
  const [{ zone }] = await systemDb().select({ zone: workspaces.time_zone }).from(workspaces).where(eq(workspaces.id, workspace));
  return { workspace, member: null, role: 'owner', studio: true, zone };
});

export const isDemo = async () => !await session();
