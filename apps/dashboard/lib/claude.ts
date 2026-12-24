import 'server-only';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { signature, studioNeedsLogin } from './session';
import { writeDb } from './studio';

// OAuth 2.1 for /mcp, for Claude only: the admin allows it once, then it renews its own access.
// ponytail: Anthropic's two published clients are listed here instead of fetched. Fetch client metadata if other apps should connect.
export const CLIENTS = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': { name: 'Claude', app: 'web', redirect: /^https:\/\/claude\.ai\/api\/mcp\/auth_callback$/ },
  // Listens on a different local port each time.
  'https://claude.ai/oauth/claude-code-client-metadata': { name: 'Claude Code', app: 'code', redirect: /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}\/callback$/ },
} as const;
type ClientId = keyof typeof CLIENTS;
const IDS = Object.keys(CLIENTS) as [ClientId, ...ClientId[]];
export type App = (typeof CLIENTS)[ClientId]['app'];

const CODE_MS = 60_000;
const ACCESS_S = 3600;
const IDLE = '90 days';

type Kind = 'code' | 'access' | 'refresh';
/** `n` is when a code or access token expires, and which version a refresh token is. */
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

const Request = z.object({
  response_type: z.literal('code'), client_id: z.enum(IDS), redirect_uri: z.string(), state: z.string().max(4000).optional(),
  code_challenge: z.string().regex(/^[\w-]{43}$/), code_challenge_method: z.literal('S256'), resource: z.string().optional(),
});
export type SignIn = z.infer<typeof Request>;

/** What Claude asks for when it opens the Allow page. Null unless it is Claude, going back to Claude, for this Glacier. */
export function readSignIn(params: unknown, origin: string): SignIn | null {
  const { data } = Request.safeParse(params);
  if (!data || !CLIENTS[data.client_id].redirect.test(data.redirect_uri)) return null;
  return data.resource === undefined || data.resource === `${origin}/mcp` ? data : null;
}

/** The address that returns the browser to Claude with an answer. */
export function backToClaude({ redirect_uri, state }: SignIn, origin: string, answer: Record<string, string>) {
  const url = new URL(redirect_uri);
  url.search = new URLSearchParams({ ...answer, ...(state !== undefined && { state }), iss: origin }).toString();
  return url.href;
}

/** Records the admin's yes and returns the one-time code. Call requireWrite() first. */
export async function grant({ client_id, redirect_uri, code_challenge }: SignIn) {
  const sql = writeDb();
  await sql`delete from mcp_connections where connected_at is null and created_at < now() - interval '10 minutes'`;
  const [{ id }] = await sql<{ id: string }[]>`insert into mcp_connections (client_id, redirect_uri, challenge)
    values (${client_id}, ${redirect_uri}, ${code_challenge}) returning id`;
  return issue('code', id, Date.now() + CODE_MS);
}

const tokens = (id: string, version: number) => ({
  access_token: issue('access', id, Date.now() + ACCESS_S * 1000), token_type: 'Bearer', expires_in: ACCESS_S, refresh_token: issue('refresh', id, version),
});

/** Trades a code or a refresh token for new tokens, or names the OAuth error. */
export async function exchange(form: URLSearchParams) {
  const sql = writeDb();
  const client = form.get('client_id') ?? '';
  switch (form.get('grant_type')) {
    case 'authorization_code': {
      const code = verify('code', form.get('code'));
      if (!code) return { error: 'invalid_grant' };
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      const [row] = await sql<{ version: number }[]>`update mcp_connections set connected_at = now(), refreshed_at = now()
        where id = ${code.id} and connected_at is null and client_id = ${client} and redirect_uri = ${form.get('redirect_uri') ?? ''} and challenge = ${challenge}
        returning version`;
      return row ? tokens(code.id, row.version) : { error: 'invalid_grant' };
    }
    case 'refresh_token': {
      const token = verify('refresh', form.get('refresh_token'));
      if (!token) return { error: 'invalid_grant' };
      // The token before the current one still works for a minute and returns the current one, in case Claude never got our answer.
      const [row] = await sql<{ version: number }[]>`update mcp_connections set
          version = ${token.n + 1}, refreshed_at = case when version = ${token.n} then now() else refreshed_at end
        where id = ${token.id} and client_id = ${client} and connected_at is not null and refreshed_at > now() - ${IDLE}::interval
          and (version = ${token.n} or (version = ${token.n + 1} and refreshed_at > now() - interval '1 minute'))
        returning version`;
      if (row) return tokens(token.id, row.version);
      // An older one coming back means someone else has a copy.
      await sql`delete from mcp_connections where id = ${token.id} and version > ${token.n}`;
      return { error: 'invalid_grant' };
    }
    default: return { error: 'unsupported_grant_type' };
  }
}

/** Whether an /mcp request carries access the admin gave and hasn't taken back. */
export async function isClaude(token: string) {
  const access = verify('access', token);
  if (!access) return false;
  return (await writeDb()`update mcp_connections set last_used_at = now() where id = ${access.id} and connected_at is not null`).count > 0;
}

export const connections = () => writeDb()<{ client_id: ClientId; since: Date; used: Date | null }[]>`
  select client_id, min(connected_at) as since, max(last_used_at) as used from mcp_connections
  where refreshed_at > now() - ${IDLE}::interval group by client_id`;

/** Call requireWrite() first. */
export const disconnectApp = (app: App) => writeDb()`delete from mcp_connections where client_id = any(${IDS.filter(id => CLIENTS[id].app === app)}::text[])`;
