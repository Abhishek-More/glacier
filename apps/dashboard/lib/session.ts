import 'server-only';
import { AsyncLocalStorage } from 'node:async_hooks';
import { workspaceId } from '@glacier/accounts';
import { eq } from '@glacier/database';
import { members, workspaces } from '@glacier/database/schema';
import { headers } from 'next/headers';
import { cache } from 'react';
import { auth, studioNeedsLogin } from './auth';
import { systemDb } from './db';

/** What a member may do, least first. Each one also may do everything before it; see 046_teams.sql. */
export const ROLES = ['viewer', 'contributor', 'editor', 'owner'] as const;
export type Role = (typeof ROLES)[number];
/** `member` is null only in local development without sign-in. `studio` and `zone` are the workspace's; see isStudio() and zone(). */
export type Session = { workspace: string; member: string | null; role: Role; studio: boolean; zone: string };

/** Set only while /mcp runs a request whose token it checked: the member who allowed the app, which of their connections it is, and the dashboard's public origin. */
export const viaMcp = new AsyncLocalStorage<Session & { connection: string; origin: string }>();

/**
 * Who this request belongs to, or null for a signed-out visitor, who gets the demo. Decides what data a request may
 * see and change. Reads cookies, so it throws inside 'use cache': call it before a cached function.
 */
export const session = cache(async (): Promise<Session | null> => {
  const mcp = viaMcp.getStore();
  if (mcp) return mcp;
  if (studioNeedsLogin()) {
    const user = (await auth().api.getSession({ headers: await headers() }))?.user;
    if (!user?.emailVerified) return null;
    // Looked up every time, so removing someone or changing their role counts at once.
    const [row] = await systemDb().select({ workspace: workspaces.id, member: members.id, role: members.role, studio: workspaces.studio, zone: workspaces.time_zone })
      .from(members).innerJoin(workspaces, eq(workspaces.id, members.workspace_id)).where(eq(members.email, user.email));
    return row ? { ...row, role: row.role as Role } : null;
  }
  // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
  if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return null;
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test((await headers()).get('host') ?? '')) return null;
  const workspace = await workspaceId(systemDb());
  const [{ zone }] = await systemDb().select({ zone: workspaces.time_zone }).from(workspaces).where(eq(workspaces.id, workspace));
  return { workspace, member: null, role: 'owner', studio: true, zone };
});

export const isDemo = async () => !await session();
