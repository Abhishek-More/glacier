import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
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
};

/** Only connecting the account again helps. */
export class SignInEnded extends Error {}

type Field = 'access' | 'refresh' | 'secret';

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
 * (036_workspaces.sql), so queries inside don't have to filter. `member` is who is asking, for what belongs to one person.
 */
export function within<T>(sql: postgres.Sql, workspace: string | null, member: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>, mode: 'read only' | 'read write' = 'read write') {
  return sql.begin(mode, async tx => {
    await tx`select set_config('app.workspace', ${workspace ?? ''}, true), set_config('app.member', ${member ?? ''}, true), set_config('role', 'glacier_app', true)`;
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

// The secret is tied to its workspace and app, like a token to its account.
const appOwner = (workspace_id: string, app_id: string): Owner => ({ workspace_id, platform: 'facebook', external_id: app_id });

/**
 * The Meta app behind a workspace's Facebook and Instagram accounts: the operator's comes from the environment, customers
 * bring their own. Null when there is none.
 */
export async function metaApp(sql: postgres.Sql, workspace_id: string): Promise<{ id: string; secret: string } | null> {
  const [row] = await sql<{ studio: boolean; app_id: string | null; app_secret: string | null }[]>`
    select w.studio, m.app_id, m.app_secret from workspaces w left join meta_apps m on m.workspace_id = w.id where w.id = ${workspace_id}`;
  if (row?.studio) {
    const { FACEBOOK_APP_ID: id = '', FACEBOOK_APP_SECRET: secret } = process.env;
    return secret ? { id, secret } : null;
  }
  if (!row?.app_id || !row.app_secret) return null;
  return { id: row.app_id, secret: unseal(row.app_secret, appOwner(workspace_id, row.app_id), 'secret') };
}

/** Meta's appsecret_proof: shows that a call with this token comes from the app the token belongs to. */
export async function metaProof(sql: postgres.Sql, { workspace_id }: Owner, token: string): Promise<string> {
  const app = await metaApp(sql, workspace_id);
  if (!app) throw new Error('No Meta app is set up for this account');
  return createHmac('sha256', app.secret).update(token).digest('hex');
}

/** Stores a customer's own Meta app. Sign-ins only work with the app that made them, so a different one signs its accounts out. */
export async function saveMetaApp(sql: postgres.Sql, app: { workspace_id: string; id: string; name: string; secret: string }): Promise<void> {
  const { workspace_id, id, name } = app;
  const secret = seal(app.secret, appOwner(workspace_id, id), 'secret');
  await sql.begin(async tx => {
    await tx`update accounts set access_token = null, reconnect = true, updated_at = now()
      where workspace_id = ${workspace_id} and platform in ('facebook', 'instagram') and disconnected_at is null
        and not exists (select 1 from meta_apps where workspace_id = ${workspace_id} and app_id = ${id})`;
    await tx`insert into meta_apps (workspace_id, app_id, name, app_secret) values (${workspace_id}, ${id}, ${name}, ${secret})
      on conflict (workspace_id) do update set app_id = excluded.app_id, name = excluded.name, app_secret = excluded.app_secret, updated_at = now()`;
  });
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
      disabled = false, reconnect = false, disconnected_at = null, updated_at = now()
    returning id`;
  return row.id;
}

/** A plain token that works now. Renews and stores YouTube access when needed; throws when the account must be reconnected. */
export async function accessToken(sql: postgres.Sql, account: Account): Promise<string> {
  const { id, access_token, access_expires_at, refresh_token } = account;
  // Longer than any run, because the cover is set after an upload that can take minutes.
  if (access_token && (!access_expires_at || access_expires_at.getTime() - Date.now() > 330_000)) return unseal(access_token, account, 'access');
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
