import 'server-only';
import { timingSafeEqual } from 'node:crypto';
import { and, eq, gt, inArray, isNull, or, exists, sql, type SQL } from '@glacier/database';
import {
  members, oauthClientInBetter_auth as clients, oauthConsentInBetter_auth as consents, oauthRefreshTokenInBetter_auth as refresh, userInBetter_auth as users, workspaces,
} from '@glacier/database/schema';
import { signature, studioNeedsLogin } from './auth';
import { systemDb } from './db';
import { session, type Role, type Session } from './session';

// Which AI apps may use /mcp, and as whom. auth.ts runs the sign-in itself; what someone allowed is a consent there, and this
// looks it up on every request, so taking it back counts at once although the app's token would last an hour.

/** The apps Glacier knows, by the client metadata address each one publishes. Any other app can ask too, and is shown as unknown. */
const CLIENTS = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': { name: 'Claude', app: 'claude' },
  'https://claude.ai/oauth/claude-code-client-metadata': { name: 'Claude Code', app: 'claude-code' },
  'https://chatgpt.com/oauth/client.json': { name: 'ChatGPT', app: 'chatgpt' },
} as const;
export type App = (typeof CLIENTS)[keyof typeof CLIENTS]['app'];

export const knownApp = (id: string): { name: string; app: App } | null => Object.hasOwn(CLIENTS, id) ? CLIENTS[id as keyof typeof CLIENTS] : null;
/** An app writes its own name. Invisible and direction-changing characters could make it read as something else. */
export const appName = (name: string | null | undefined) => name?.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim().slice(0, 60) || 'Unnamed app';

export type Access = Session & { connection: string };

/** The member a consent acts for, with their role as it is now. Null once it was taken back or that member was removed. */
async function accessBy(which: SQL | undefined): Promise<Access | null> {
  const [row] = await systemDb().update(consents).set({ lastUsedAt: sql`now()` })
    .from(users).innerJoin(members, eq(members.email, users.email)).innerJoin(workspaces, eq(workspaces.id, members.workspace_id))
    .where(and(eq(users.id, consents.userId), eq(users.emailVerified, true), which))
    .returning({ workspace: workspaces.id, member: members.id, role: members.role, studio: workspaces.studio, zone: workspaces.time_zone, connection: consents.id });
  return row ? { ...row, role: row.role as Role } : null;
}

/** Who a checked access token acts for: `sub` allowed the app `azp`. */
export const tokenAccess = ({ sub, azp }: { sub?: string; azp?: unknown }) =>
  sub && typeof azp === 'string' ? accessBy(and(eq(consents.userId, sub), eq(consents.clientId, azp))) : null;

const UPLOAD_MS = 3_600_000;
/** Lets whoever holds it upload files for an hour as this connection, and nothing else. The app's model sees it, unlike the access token. */
export function uploadKey(connection: string) {
  const value = `${connection}.${Date.now() + UPLOAD_MS}`;
  return `${value}.${signature(value, 'mcp-upload')}`;
}
export async function uploadAccess(key: string) {
  const [, id, expires, given] = /^([0-9a-f-]{36})\.(\d{1,15})\.([0-9a-f]{64})$/.exec(key) ?? [];
  if (!given || !studioNeedsLogin() || Number(expires) <= Date.now()) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(signature(`${id}.${expires}`, 'mcp-upload')))) return null;
  return accessBy(eq(consents.id, id));
}

/** The person asking, as Better Auth knows them. */
const me = async () => {
  const member = (await session())?.member;
  return systemDb().select({ id: users.id }).from(users).innerJoin(members, eq(members.email, users.email)).where(member ? eq(members.id, member) : sql`false`);
};

/** Every app this member allowed that can still get in, oldest first. `app` is null for apps Glacier doesn't know. */
export async function connections() {
  const db = systemDb();
  const renews = db.select({ id: refresh.id }).from(refresh)
    .where(and(eq(refresh.userId, consents.userId), eq(refresh.clientId, consents.clientId), isNull(refresh.revoked), gt(refresh.expiresAt, sql`now()`)));
  const [person] = await me();
  if (!person) return [];
  const rows = await db.select({ id: consents.id, client: consents.clientId, name: clients.name, since: consents.createdAt, used: consents.lastUsedAt })
    .from(consents).innerJoin(clients, eq(clients.clientId, consents.clientId))
    // One that can't renew has access for an hour.
    .where(and(eq(consents.userId, person.id), or(exists(renews), gt(consents.updatedAt, sql`now() - interval '1 hour'`)))).orderBy(consents.createdAt);
  return rows.map(({ client, name, ...row }) => ({ ...row, name: appName(name), app: null, ...knownApp(client) }));
}

/** Call requireWrite() first. Only ends the member's own. */
export async function endAccess(ids: string[]) {
  const [person] = await me();
  if (!person) return;
  await systemDb().transaction(async tx => {
    const ended = await tx.delete(consents).where(and(eq(consents.userId, person.id), inArray(consents.id, ids))).returning({ client: consents.clientId });
    await tx.delete(refresh).where(and(eq(refresh.userId, person.id), inArray(refresh.clientId, ended.map(row => row.client))));
  });
}
