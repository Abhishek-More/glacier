import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns';
import { get } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { and, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from '@glacier/database';
import { mcp_connections, members, workspaces } from '@glacier/database/schema';
import { z } from 'zod';
import { read, write } from './data';
import { systemDb } from './db';
import { signature, studioNeedsLogin, type Role, type Session } from './session';

// OAuth 2.1 for /mcp: someone signed in allows an app once to act as them, then it renews its own access.
/** The apps Glacier knows, by the client metadata address each one publishes. Any other app can ask too, and is shown as unknown. */
const CLIENTS = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': { name: 'Claude', app: 'claude', redirect_uris: ['https://claude.ai/api/mcp/auth_callback'] },
  'https://claude.ai/oauth/claude-code-client-metadata': { name: 'Claude Code', app: 'claude-code', redirect_uris: ['http://localhost/callback', 'http://127.0.0.1/callback'] },
  // ChatGPT uses these fixed addresses because the server metadata promises `iss` in every answer.
  'https://chatgpt.com/oauth/client.json': { name: 'ChatGPT', app: 'chatgpt', redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'] },
} as const;
export type App = (typeof CLIENTS)[keyof typeof CLIENTS]['app'];
type Client = { name: string; app: App | null; redirect_uris: readonly string[] };

const known = (id: string): Client | null => Object.hasOwn(CLIENTS, id) ? CLIENTS[id as keyof typeof CLIENTS] : null;

const CODE_MS = 60_000;
const ACCESS_S = 3600;
const inUse = gt(mcp_connections.refreshed_at, sql`now() - interval '90 days'`);

type Kind = 'code' | 'access' | 'refresh' | 'upload';
/** `n` is when a code, access token or upload key expires, and which version a refresh token is. */
function issue(kind: Kind, id: string, n: number) {
  const value = `${id}.${n}`;
  return `${value}.${signature(value, `mcp-${kind}`)}`;
}

function verify(kind: Kind, token: string | null) {
  const [, id, n, given] = /^([0-9a-f-]{36})\.(\d{1,15})\.([0-9a-f]{64})$/.exec(token ?? '') ?? [];
  if (!given || !studioNeedsLogin()) return null;
  if (!timingSafeEqual(Buffer.from(given), Buffer.from(signature(`${id}.${n}`, `mcp-${kind}`)))) return null;
  if (kind !== 'refresh' && Number(n) <= Date.now()) return null;
  return { id, n: Number(n) };
}

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const loopback = (url: URL) => url.protocol === 'http:' && LOOPBACK.includes(url.hostname);
/** Websites, programs on this computer, and app links such as cursor://. Never an address that runs or reads something in the browser. */
const canReturn = (uri: string) => {
  const url = URL.parse(uri);
  return !!url && !url.hash && !url.username && !url.password && (url.protocol === 'https:' || loopback(url)
    || !/^(https?|wss?|ftp|file|filesystem|blob|data|javascript|vbscript|about|view-source|intent|content):$/.test(url.protocol));
};

const Metadata = z.object({
  // Written by the app. Invisible and direction-changing characters could make it read as something else.
  client_name: z.string().optional().transform(name => name?.replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim().slice(0, 60) || 'Unnamed app'),
  redirect_uris: z.array(z.string().max(500).refine(canReturn)).min(1).max(10),
});
// Sign-in passes the whole request through a cookie, which holds 4 KB.
const MAX_REGISTRATION = 1200;

/** Signs what an app says about itself into its id, so nothing is stored until someone allows it. Null if it can't be used. */
export function register(body: unknown) {
  const { data } = Metadata.safeParse(body);
  if (!data || !studioNeedsLogin()) return null;
  const value = Buffer.from(JSON.stringify(data)).toString('base64url');
  if (value.length > MAX_REGISTRATION) return null;
  return { client_id: `app.${value}.${signature(value, 'mcp-client')}`, ...data };
}

function registered(id: string): Client | null {
  const [, value, given] = /^app\.([\w-]+)\.([0-9a-f]{64})$/.exec(id) ?? [];
  if (!given || !studioNeedsLogin() || !timingSafeEqual(Buffer.from(given), Buffer.from(signature(value, 'mcp-client')))) return null;
  const { client_name, redirect_uris } = JSON.parse(Buffer.from(value, 'base64url').toString()) as z.infer<typeof Metadata>;
  return { name: client_name, app: null, redirect_uris };
}

const PRIVATE = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) PRIVATE.addSubnet(net, bits);
// Public IPv6 is 2000::/3, less the parts that can carry an IPv4 address.
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet('2000::', 3, 'ipv6');
const WRAPPED = new BlockList();
WRAPPED.addSubnet('2001::', 23, 'ipv6');
WRAPPED.addSubnet('2002::', 16, 'ipv6');
const isPublic = (address: string, family: number) => family === 4 ? !PRIVATE.check(address) : PUBLIC6.check(address, 'ipv6') && !WRAPPED.check(address, 'ipv6');

/** Resolves only to public addresses, and the connection uses exactly what was checked. */
const publicLookup: LookupFunction = (host, options, done) => lookup(host, { ...options, all: true }, (error, found) => {
  if (error) return done(error, '', 4);
  if (!found.length || found.some(a => !isPublic(a.address, a.family))) return done(new Error(`${host} is not a public address`), '', 4);
  return options.all ? done(null, found) : done(null, found[0].address, found[0].family);
});

/** Reads the metadata an app publishes at its client id. Only for someone signed in: this makes the server open an address someone else chose. */
async function published(id: string): Promise<Client | null> {
  const url = URL.parse(id);
  if (!url || url.protocol !== 'https:' || url.href !== id || url.port || url.username || url.password || url.hash || url.pathname === '/' || isIP(url.hostname.replace(/^\[|\]$/g, ''))) return null;
  try {
    const text = await new Promise<string>((resolve, reject) => {
      const request = get(url, { lookup: publicLookup, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(5000), agent: false }, response => {
        // Redirects count as a refusal.
        if (response.statusCode !== 200) return void request.destroy(new Error(`${url.host} answered ${response.statusCode}`));
        let body = '';
        response.setEncoding('utf8').on('data', chunk => {
          body += chunk;
          if (body.length > 20_000) request.destroy(new Error(`${url.host} sent too much`));
        }).on('end', () => resolve(body)).on('error', reject);
      }).on('error', reject);
    });
    const { data } = Metadata.extend({ client_id: z.literal(id) }).safeParse(JSON.parse(text));
    return data ? { name: data.client_name, app: null, redirect_uris: data.redirect_uris } : null;
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** Exactly an address the app listed. Programs on this computer listen on a different port each time. */
function listed(uri: string, { redirect_uris }: Client) {
  if (redirect_uris.includes(uri)) return true;
  const url = URL.parse(uri);
  if (!url || !loopback(url) || !canReturn(uri)) return false;
  url.port = '';
  return redirect_uris.some(allowed => {
    const other = URL.parse(allowed);
    if (!other || !loopback(other)) return false;
    other.port = '';
    return other.href === url.href;
  });
}

const Request = z.object({
  response_type: z.literal('code'), client_id: z.string().max(2000), redirect_uri: z.string().max(500), state: z.string().max(4000).optional(),
  code_challenge: z.string().regex(/^[\w-]{43}$/), code_challenge_method: z.literal('S256'), resource: z.string().optional(),
});
export type SignIn = z.infer<typeof Request>;

/** What an app asks for when it opens the Allow page. Null unless it is complete and for this Glacier. */
export function readSignIn(params: unknown, origin: string): SignIn | null {
  const { data } = Request.safeParse(params);
  return data && (data.resource === undefined || data.resource === `${origin}/mcp`) ? data : null;
}

/** Who is asking. Null unless it returns to an address the app itself listed. Only call it for someone signed in; see published(). */
export async function findClient({ client_id, redirect_uri }: SignIn): Promise<Client | null> {
  const client = known(client_id) ?? registered(client_id) ?? await published(client_id);
  return client && listed(redirect_uri, client) ? client : null;
}

/** The address that returns the browser to the app with an answer. */
export function backToApp({ redirect_uri, state }: SignIn, origin: string, answer: Record<string, string>) {
  const url = new URL(redirect_uri);
  for (const [key, value] of Object.entries({ ...answer, ...(state !== undefined && { state }), iss: origin })) url.searchParams.set(key, value);
  return url.href;
}

/** Records the signed-in member's yes and returns the one-time code. Call requireWrite() first. */
export async function grant({ client_id, redirect_uri, code_challenge }: SignIn, name: string) {
  const id = await write(async tx => {
    await tx.delete(mcp_connections).where(and(isNull(mcp_connections.connected_at), lt(mcp_connections.created_at, sql`now() - interval '10 minutes'`)));
    const [row] = await tx.insert(mcp_connections).values({ client_id, name, redirect_uri, challenge: code_challenge }).returning({ id: mcp_connections.id });
    return row.id;
  });
  return issue('code', id, Date.now() + CODE_MS);
}

const tokens = (id: string, version: number) => ({
  access_token: issue('access', id, Date.now() + ACCESS_S * 1000), token_type: 'Bearer', expires_in: ACCESS_S, refresh_token: issue('refresh', id, version),
});

/** Trades a code or a refresh token for new tokens, or names the OAuth error. */
export async function exchange(form: URLSearchParams) {
  const db = systemDb();
  const client = form.get('client_id') ?? '';
  switch (form.get('grant_type')) {
    case 'authorization_code': {
      const code = verify('code', form.get('code'));
      if (!code) return { error: 'invalid_grant' };
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      const [row] = await db.update(mcp_connections).set({ connected_at: sql`now()`, refreshed_at: sql`now()` }).where(and(
        eq(mcp_connections.id, code.id), isNull(mcp_connections.connected_at), eq(mcp_connections.client_id, client),
        eq(mcp_connections.redirect_uri, form.get('redirect_uri') ?? ''), eq(mcp_connections.challenge, challenge),
      )).returning({ version: mcp_connections.version });
      return row ? tokens(code.id, row.version) : { error: 'invalid_grant' };
    }
    case 'refresh_token': {
      const token = verify('refresh', form.get('refresh_token'));
      if (!token) return { error: 'invalid_grant' };
      // The token before the current one still works for a minute and returns the current one, in case the app never got our answer.
      const { version, refreshed_at } = mcp_connections;
      const [row] = await db.update(mcp_connections).set({
        version: token.n + 1, refreshed_at: sql`case when ${version} = ${token.n} then now() else ${refreshed_at} end`,
      }).where(and(
        eq(mcp_connections.id, token.id), eq(mcp_connections.client_id, client), isNotNull(mcp_connections.connected_at), inUse,
        or(eq(version, token.n), and(eq(version, token.n + 1), gt(refreshed_at, sql`now() - interval '1 minute'`))),
      )).returning({ version });
      if (row) return tokens(token.id, row.version);
      // An older one coming back means someone else has a copy.
      await db.delete(mcp_connections).where(and(eq(mcp_connections.id, token.id), gt(version, token.n)));
      return { error: 'invalid_grant' };
    }
    default: return { error: 'unsupported_grant_type' };
  }
}

/** Lets whoever holds it upload files for an hour as this connection, and nothing else. The app's model sees it, unlike the access token. */
export const uploadKey = (connection: string) => issue('upload', connection, Date.now() + ACCESS_S * 1000);

/**
 * The member an /mcp request acts for, with their role as it is now. Null when access was never given or was taken back,
 * or once that member was removed.
 */
export async function accessWorkspace(token: string, kind: 'access' | 'upload' = 'access') {
  const access = verify(kind, token);
  if (!access) return null;
  const [row] = await systemDb().update(mcp_connections).set({ last_used_at: sql`now()` }).from(members).innerJoin(workspaces, eq(workspaces.id, members.workspace_id))
    .where(and(eq(mcp_connections.id, access.id), isNotNull(mcp_connections.connected_at), eq(members.id, mcp_connections.member_id), eq(members.workspace_id, mcp_connections.workspace_id)))
    .returning({ workspace: workspaces.id, member: members.id, role: members.role, studio: workspaces.studio, zone: workspaces.time_zone, connection: mcp_connections.id });
  return row ? { ...row, role: row.role as Role } satisfies Session & { connection: string } : null;
}

/** Every app this member allowed, oldest first. `app` is null for apps Glacier doesn't know. */
export async function connections() {
  const rows = await read(tx => tx.select({
    id: mcp_connections.id, client_id: mcp_connections.client_id, name: mcp_connections.name, since: sql<Date>`${mcp_connections.connected_at}`, used: mcp_connections.last_used_at,
  }).from(mcp_connections).where(inUse).orderBy(mcp_connections.connected_at));
  return rows.map(({ client_id, ...row }) => ({ ...row, app: null, ...known(client_id) }));
}

/** Call requireWrite() first. */
export const endAccess = (ids: string[]) => write(tx => tx.delete(mcp_connections).where(inArray(mcp_connections.id, ids)));
