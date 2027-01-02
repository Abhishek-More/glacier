import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { and, eq, inArray, isNotNull, isNull, ne, notExists, sql, type Db, type Tx } from '@glacier/database';
import { accounts, meta_apps, workspaces } from '@glacier/database/schema';

export type Platform = 'youtube' | 'facebook' | 'instagram' | 'tiktok';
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
export async function workspaceId(db: Db | Tx): Promise<string> {
  const [row] = await db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.studio, true));
  if (!row) throw new Error('No workspace. Run the database migrations.');
  return row.id;
}

/** Always an id and secret from the same Google app: mixing the two pairs would fail every sign-in. */
export function googleClient(): { id: string; secret: string } | null {
  const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (YOUTUBE_CLIENT_ID && YOUTUBE_CLIENT_SECRET) return { id: YOUTUBE_CLIENT_ID, secret: YOUTUBE_CLIENT_SECRET };
  if (GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET) return { id: GOOGLE_CLIENT_ID, secret: GOOGLE_CLIENT_SECRET };
  return null;
}

/** Glacier's TikTok app, or null without one. TikTok calls its id a client key. */
export function tiktokClient(): { id: string; secret: string } | null {
  const { TIKTOK_CLIENT_KEY: id, TIKTOK_CLIENT_SECRET: secret } = process.env;
  return id && secret ? { id, secret } : null;
}
/** For TikTok's token endpoint. fetch would add a charset by itself, which TikTok calls a malformed request. */
export const TIKTOK_FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };

// The secret is tied to its workspace and app, like a token to its account.
const appOwner = (workspace_id: string, app_id: string): Owner => ({ workspace_id, platform: 'facebook', external_id: app_id });

/**
 * The Meta app behind a workspace's Facebook and Instagram accounts: the operator's comes from the environment, customers
 * bring their own. Null when there is none.
 */
export async function metaApp(db: Db, workspace_id: string): Promise<{ id: string; secret: string } | null> {
  const [row] = await db.select({ studio: workspaces.studio, app_id: meta_apps.app_id, app_secret: meta_apps.app_secret })
    .from(workspaces).leftJoin(meta_apps, eq(meta_apps.workspace_id, workspaces.id)).where(eq(workspaces.id, workspace_id));
  if (row?.studio) {
    const { FACEBOOK_APP_ID: id = '', FACEBOOK_APP_SECRET: secret } = process.env;
    return secret ? { id, secret } : null;
  }
  if (!row?.app_id || !row.app_secret) return null;
  return { id: row.app_id, secret: unseal(row.app_secret, appOwner(workspace_id, row.app_id), 'secret') };
}

/** Meta's appsecret_proof: shows that a call with this token comes from the app the token belongs to. */
export async function metaProof(db: Db, { workspace_id }: Owner, token: string): Promise<string> {
  const app = await metaApp(db, workspace_id);
  if (!app) throw new Error('No Meta app is set up for this account');
  return createHmac('sha256', app.secret).update(token).digest('hex');
}

/** Stores a customer's own Meta app. Sign-ins only work with the app that made them, so a different one signs its accounts out. */
export async function saveMetaApp(db: Db, app: { workspace_id: string; id: string; name: string; secret: string }): Promise<void> {
  const { workspace_id, id, name } = app;
  const values = { app_id: id, name, app_secret: seal(app.secret, appOwner(workspace_id, id), 'secret') };
  await db.transaction(async tx => {
    await tx.update(accounts).set({ access_token: null, reconnect: true, updated_at: sql`now()` }).where(and(
      eq(accounts.workspace_id, workspace_id), inArray(accounts.platform, ['facebook', 'instagram']), isNull(accounts.disconnected_at),
      notExists(tx.select().from(meta_apps).where(and(eq(meta_apps.workspace_id, workspace_id), eq(meta_apps.app_id, id)))),
    ));
    await tx.insert(meta_apps).values({ workspace_id, ...values }).onConflictDoUpdate({ target: meta_apps.workspace_id, set: { ...values, updated_at: sql`now()` } });
  });
}

/** Save a finished sign-in. Connecting the same account again keeps its id, so everything linked to it still works. */
export async function saveAccount(db: Db, input: Owner & {
  name: string; username: string; picture: string; accessToken: string; expiresAt: Date | null; refreshToken: string | null;
}): Promise<string> {
  const { workspace_id, platform, external_id, name, username, picture } = input;
  const values = { name, username, picture, access_token: seal(input.accessToken, input, 'access'), access_expires_at: input.expiresAt };
  const refresh_token = input.refreshToken ? seal(input.refreshToken, input, 'refresh') : null;
  // One statement, so it is already a transaction. Google leaves out the refresh token on some repeat sign-ins: keep the old one then.
  const [row] = await db.insert(accounts).values({ workspace_id, platform, external_id, ...values, refresh_token }).onConflictDoUpdate({
    target: [accounts.workspace_id, accounts.platform, accounts.external_id],
    set: { ...values, ...(refresh_token && { refresh_token }), disabled: false, reconnect: false, disconnected_at: null, updated_at: sql`now()` },
  }).returning({ id: accounts.id });
  return row.id;
}

// Longer than any run, because the cover is set after an upload that can take minutes.
const lasts = (expires: Date | null) => !expires || expires.getTime() - Date.now() > 330_000;

/** A plain token that works now. Renews and stores YouTube and TikTok access when needed; throws when the account must be reconnected. */
export async function accessToken(db: Db, account: Account): Promise<string> {
  const { id, access_token, access_expires_at, refresh_token } = account;
  if (access_token && lasts(access_expires_at)) return unseal(access_token, account, 'access');
  if (account.platform === 'tiktok') return renewTikTok(db, account);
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
  const same = and(eq(accounts.id, id), eq(accounts.refresh_token, refresh_token));
  if (result?.error === 'invalid_grant') {
    await db.update(accounts).set({ reconnect: true, updated_at: sql`now()` }).where(same);
    throw new SignInEnded('Google ended this sign-in.');
  }
  if (!response.ok || !result?.access_token || !result.expires_in) throw new Error(`YouTube sign-in renewal failed: HTTP ${response.status}`);
  await db.update(accounts).set({
    access_token: seal(result.access_token, account, 'access'), access_expires_at: new Date(Date.now() + result.expires_in * 1000), updated_at: sql`now()`,
  }).where(same);
  return result.access_token;
}

/**
 * Ends Glacier's access to a YouTube channel at Google, which YouTube's rules want as soon as someone disconnects it. Throws when Google
 * doesn't confirm it. Not while another workspace has the same channel connected, because Google would end that access too.
 */
export async function revokeYouTube(db: Db | Tx, id: string): Promise<void> {
  const [account] = await db.select().from(accounts).where(and(eq(accounts.id, id), eq(accounts.platform, 'youtube')));
  if (!account?.refresh_token && !account?.access_token) return;
  const { external_id, access_token, refresh_token } = account, owner: Owner = { ...account, platform: 'youtube' };
  const [shared] = await db.select({ id: accounts.id }).from(accounts).where(and(
    eq(accounts.platform, 'youtube'), eq(accounts.external_id, external_id), ne(accounts.id, id), isNull(accounts.disconnected_at), isNotNull(accounts.refresh_token),
  )).limit(1);
  if (shared) return;
  const token = refresh_token ? unseal(refresh_token, owner, 'refresh') : unseal(access_token!, owner, 'access');
  const response = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ token }),
  });
  if (response.ok) return;
  const result = await response.json().catch(() => null) as { error?: string } | null;
  // It had ended already, for example on Google's own page.
  if (result?.error !== 'invalid_token') throw new Error(`Google didn’t end the access to a YouTube channel: HTTP ${response.status}`);
}

/**
 * TikTok replaces the refresh token every time, and using a replaced one ends the sign-in. So only one caller renews while
 * the others wait for what it stored. Also updates `account`, whose refresh token is compared after a run.
 */
async function renewTikTok(db: Db, account: Account): Promise<string> {
  const client = tiktokClient();
  if (!client) throw new Error('Set TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET');
  const mine = eq(accounts.id, account.id);
  const fields = {
    access_token: accounts.access_token, access_expires_at: accounts.access_expires_at, refresh_token: accounts.refresh_token, reconnect: accounts.reconnect,
  };
  const renewed = await db.transaction(async tx => {
    // Not `for update`, which would hold up everyone scheduling a post on this account.
    const [now] = await tx.select(fields).from(accounts).where(mine).for('no key update');
    if (!now?.refresh_token || now.reconnect) throw new SignInEnded('This sign-in expired.');
    if (now.access_token && lasts(now.access_expires_at)) return now;

    const response = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST', headers: TIKTOK_FORM, redirect: 'error', signal: AbortSignal.timeout(20_000),
      body: new URLSearchParams({
        client_key: client.id, client_secret: client.secret, grant_type: 'refresh_token', refresh_token: unseal(now.refresh_token, account, 'refresh'),
      }),
    });
    const result = await response.json().catch(() => null) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string } | null;
    // Errors can come with HTTP 200.
    if (result?.error === 'invalid_grant') {
      await tx.update(accounts).set({ reconnect: true, updated_at: sql`now()` }).where(mine);
      // Thrown below instead, because throwing here would undo the update.
      return null;
    }
    if (!response.ok || !result?.access_token || !result.expires_in || !result.refresh_token) throw new Error(`TikTok sign-in renewal failed: HTTP ${response.status}`);
    const [saved] = await tx.update(accounts).set({
      access_token: seal(result.access_token, account, 'access'), access_expires_at: new Date(Date.now() + result.expires_in * 1000),
      refresh_token: seal(result.refresh_token, account, 'refresh'), updated_at: sql`now()`,
    }).where(mine).returning(fields);
    return saved;
  });
  if (!renewed?.access_token) throw new SignInEnded('TikTok ended this sign-in.');
  Object.assign(account, renewed);
  return unseal(renewed.access_token, account, 'access');
}
