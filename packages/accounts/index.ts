import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type postgres from 'postgres';

export type Platform = 'youtube' | 'facebook' | 'instagram';
export type Owner = { workspace_id: string; platform: Platform; external_id: string };
export type Account = Owner & {
  id: string; name: string; username: string; picture: string;
  /** Sealed. Use accessToken() for one that works. */
  access_token: string | null;
  /** Null means the token does not expire. */
  access_expires_at: Date | null;
  refresh_token: string | null;
  disabled: boolean;
  /** The platform ended the sign-in. */
  reconnect: boolean;
  /** Null once someone signed in through Glacier itself. */
  imported_at: Date | null;
};

/** Only connecting the account again helps. */
export class SignInEnded extends Error {}

type Field = 'access' | 'refresh';

function key(): Buffer {
  const hex = process.env.TOKEN_KEY ?? '';
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('Set TOKEN_KEY to 64 hex characters (openssl rand -hex 32)');
  return Buffer.from(hex, 'hex');
}

// Ties a sealed token to its account and column, so a value copied to another row or field won't open.
const bound = (owner: Owner, field: Field) =>
  Buffer.from(JSON.stringify([owner.workspace_id, owner.platform, owner.external_id, field]));

/** Encrypt a token for one account and column: v1.iv.tag.ciphertext. */
export function seal(plain: string, owner: Owner, field: Field): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv).setAAD(bound(owner, field));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', ...[iv, cipher.getAuthTag(), data].map(part => part.toString('base64url'))].join('.');
}

/** Throws if the key, owner or field differ from the ones it was sealed with. */
export function unseal(sealed: string, owner: Owner, field: Field): string {
  const [version, ...parts] = sealed.split('.');
  if (version !== 'v1' || parts.length !== 3) throw new Error('Malformed sealed token');
  const [iv, tag, data] = parts.map(part => Buffer.from(part, 'base64url'));
  // Node accepts shorter tags, which are easier to forge.
  if (iv.length !== 12 || tag.length !== 16) throw new Error('Malformed sealed token');
  const decipher = createDecipheriv('aes-256-gcm', key(), iv, { authTagLength: 16 }).setAAD(bound(owner, field)).setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** The operator's own workspace. */
export async function workspaceId(sql: postgres.Sql | postgres.TransactionSql): Promise<string> {
  const [row] = await sql<{ id: string }[]>`select id from workspaces where studio`;
  if (!row) throw new Error('No workspace. Run the database migrations.');
  return row.id;
}

/**
 * Runs `fn` in one transaction that can only see and change this workspace's rows; null sees none. The database enforces it
 * (036_workspaces.sql), so queries inside don't have to filter.
 */
export function within<T>(sql: postgres.Sql, workspace: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>, mode: 'read only' | 'read write' = 'read write') {
  return sql.begin(mode, async tx => {
    await tx`select set_config('app.workspace', ${workspace ?? ''}, true), set_config('role', 'glacier_app', true)`;
    return fn(tx);
  }) as Promise<T>;
}

/** Always an id and secret from the same Google app: mixing the two pairs would fail every sign-in. */
export function googleClient(): { id: string; secret: string } | null {
  const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (YOUTUBE_CLIENT_ID && YOUTUBE_CLIENT_SECRET) return { id: YOUTUBE_CLIENT_ID, secret: YOUTUBE_CLIENT_SECRET };
  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) return { id: GOOGLE_CLIENT_ID, secret: GOOGLE_CLIENT_SECRET };
  return null;
}

/** Save a finished sign-in. Connecting the same account again keeps its id, so everything linked to it still works. */
export async function saveAccount(sql: postgres.Sql, input: Owner & {
  name: string; username: string; picture: string; accessToken: string; expiresAt: Date | null; refreshToken: string | null;
}): Promise<string> {
  const access = seal(input.accessToken, input, 'access');
  const refresh = input.refreshToken ? seal(input.refreshToken, input, 'refresh') : null;
  // One statement, so it is already a transaction. Google leaves out the refresh token on some repeat sign-ins: keep the old one then.
  const [row] = await sql<{ id: string }[]>`
    insert into accounts (workspace_id, platform, external_id, name, username, picture, access_token, access_expires_at, refresh_token)
    values (${input.workspace_id}, ${input.platform}, ${input.external_id}, ${input.name}, ${input.username}, ${input.picture},
      ${access}, ${input.expiresAt}, ${refresh})
    on conflict (workspace_id, platform, external_id) do update set
      name = excluded.name, username = excluded.username, picture = excluded.picture,
      access_token = excluded.access_token, access_expires_at = excluded.access_expires_at,
      refresh_token = coalesce(excluded.refresh_token, accounts.refresh_token),
      disabled = false, reconnect = false, disconnected_at = null, imported_at = null, updated_at = now()
    returning id`;
  return row.id;
}

/** A plain token that works now. Renews and stores YouTube access when needed; throws when the account must be reconnected. */
export async function accessToken(sql: postgres.Sql, account: Account): Promise<string> {
  const { id, access_token, access_expires_at, refresh_token } = account;
  if (access_token && (!access_expires_at || access_expires_at.getTime() - Date.now() > 120_000)) return unseal(access_token, account, 'access');
  if (account.platform !== 'youtube' || !refresh_token) throw new SignInEnded('This sign-in expired.');

  const client = googleClient();
  if (!client) throw new Error('Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({
      grant_type: 'refresh_token', refresh_token: unseal(refresh_token, account, 'refresh'), client_id: client.id, client_secret: client.secret,
    }),
  });
  const result = await response.json().catch(() => null) as { access_token?: string; expires_in?: number; error?: string } | null;

  // Both updates match on the refresh token we used, so a reconnect that happened meanwhile wins.
  if (result?.error === 'invalid_grant') {
    await sql`update accounts set reconnect = true, updated_at = now() where id = ${id} and refresh_token = ${refresh_token}`;
    throw new SignInEnded('Google ended this sign-in.');
  }
  if (!response.ok || !result?.access_token || !result.expires_in) throw new Error(`YouTube sign-in renewal failed: HTTP ${response.status}`);
  await sql`
    update accounts set access_token = ${seal(result.access_token, account, 'access')},
      access_expires_at = ${new Date(Date.now() + result.expires_in * 1000)}, updated_at = now()
    where id = ${id} and refresh_token = ${refresh_token}`;
  return result.access_token;
}
