import 'server-only';
import { createHmac, createPrivateKey, timingSafeEqual } from 'node:crypto';
import { cimd } from '@better-auth/cimd';
import { fetchClientMetadataResource } from '@better-auth/cimd/node';
import { drizzleAdapter } from '@better-auth/drizzle-adapter';
import { mcp } from '@better-auth/mcp';
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider';
import { and, eq, lt, notExists, sql } from '@glacier/database';
import * as tables from '@glacier/database/schema';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, createAuthMiddleware } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { nextCookies } from 'better-auth/next-js';
import { jwt } from 'better-auth/plugins';
import { z } from 'zod';
import { systemDb } from './db';

const {
  GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET: secret, DASHBOARD_URL,
  VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL, VERCEL_BRANCH_URL, VERCEL_URL, PORT = '3000',
} = process.env;
const { members, workspaces } = tables;
/** The Google account that signs in to the operator's own workspace. Other workspaces name theirs in the database. */
export const ADMIN = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '';
const vercel = VERCEL_ENV === 'production' ? VERCEL_PROJECT_PRODUCTION_URL : VERCEL_BRANCH_URL ?? VERCEL_URL;
/** Where people open this dashboard. Signing in only works there, because Google and AI apps are told one address. */
export const ORIGIN = new URL(DASHBOARD_URL || (vercel ? `https://${vercel}` : `http://localhost:${PORT}`)).origin;
/** Whether this is the service Glacier Socials LLC runs. Its terms and policies cover nobody else's Glacier. */
export const HOSTED = ORIGIN === 'https://dashboard.glaciersocials.com';
/** Display only (sidebar footer), readable by the browser; access is decided by the session alone. */
export const PROFILE = 'glacier-profile';
const DAY = 86_400;
const NO_TOKENS = { accessToken: null, refreshToken: null, idToken: null };

export function studioNeedsLogin() { return !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && secret && ADMIN); }

/** `kind` keeps one signed thing from passing as another. Changing AUTH_SECRET ends everything signed with it. */
export const signature = (value: string, kind: string) => createHmac('sha256', secret!).update(`${kind}:${value}`).digest('hex');

const invited = (email: string) => systemDb().select({ id: members.id }).from(members).where(eq(members.email, email)).then(rows => email === ADMIN || rows.length > 0);

/** The member a verified address signs in as, noting that they came. ADMIN always owns the operator's own workspace. */
async function memberOf(email: string) {
  const db = systemDb();
  if (email === ADMIN) {
    // The database makes the owner follow this address.
    const elsewhere = db.select({ id: members.id }).from(members).innerJoin(sql`workspaces w`, sql`w.id = ${members.workspace_id}`)
      .where(and(eq(members.email, email), sql`not (w.studio and ${members.role} = 'owner')`));
    const own = await db.update(workspaces).set({ email }).where(and(eq(workspaces.studio, true), notExists(elsewhere))).returning({ id: workspaces.id });
    if (!own.length) {
      console.error('ADMIN_EMAIL already belongs to another workspace');
      return undefined;
    }
  }
  const [row] = await db.update(members).set({ joined_at: sql`coalesce(${members.joined_at}, now())` }).where(eq(members.email, email))
    .returning({ id: members.id, workspace: members.workspace_id, role: members.role });
  if (row?.role === 'owner') {
    await db.update(workspaces).set({ joined_at: sql`coalesce(${workspaces.joined_at}, now())` }).where(and(eq(workspaces.id, row.workspace), eq(workspaces.studio, false)));
  }
  return row?.id;
}

/**
 * The key that signs AI apps' access, made from AUTH_SECRET instead of kept in the database: a new secret then ends that access,
 * as it ends sessions, and there is no stored key it can't open.
 */
function signingKey() {
  const seed = createHmac('sha256', secret!).update('mcp-signing-key').digest();
  // What stands before the 32 bytes of any Ed25519 private key in PKCS #8.
  const key = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
  const { crv, x, d } = key.export({ format: 'jwk' });
  return {
    id: signature(x!, 'mcp-key-id').slice(0, 16), alg: 'EdDSA' as const, crv: 'Ed25519' as const, createdAt: new Date(0),
    publicKey: JSON.stringify({ kty: 'OKP', crv, x }), privateKey: JSON.stringify({ kty: 'OKP', crv, x, d }),
  };
}

const REVIEWER = process.env.REVIEWER_EMAIL?.trim().toLowerCase() ?? '';
const REVIEWER_PASSWORD = process.env.REVIEWER_PASSWORD ?? '';
// ponytail: tries aren't limited, so a password short enough to guess counts as none. Limit them if people get passwords too.
export const reviewerLogin = () => studioNeedsLogin() && !!REVIEWER && REVIEWER !== ADMIN && REVIEWER_PASSWORD.length >= 24;

/** Signs in Meta's app reviewers, who have no invited Google account. Only ever opens the workspace of an invited person, never the operator's. */
const reviewer = {
  id: 'reviewer',
  endpoints: {
    signInReviewer: createAuthEndpoint('/sign-in/reviewer', { method: 'POST', body: z.object({ email: z.string(), password: z.string() }), metadata: { SERVER_ONLY: true } }, async ctx => {
      const { email, password } = ctx.body;
      const [given, expected] = [password, REVIEWER_PASSWORD].map(value => Buffer.from(signature(value, 'reviewer')));
      if (!reviewerLogin() || !timingSafeEqual(given, expected) || email.trim().toLowerCase() !== REVIEWER) throw ctx.error('UNAUTHORIZED');
      const [own] = await systemDb().select({ id: workspaces.id }).from(workspaces).where(and(eq(workspaces.email, REVIEWER), eq(workspaces.studio, false)));
      if (!own) throw ctx.error('UNAUTHORIZED');
      const { internalAdapter } = ctx.context;
      const user = (await internalAdapter.findUserByEmail(REVIEWER))?.user ?? await internalAdapter.createUser({ email: REVIEWER, name: 'Reviewer', emailVerified: true }, { method: 'reviewer' });
      const session = await internalAdapter.createSession(user.id);
      if (!session) throw ctx.error('UNAUTHORIZED');
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ ok: true });
    }),
  },
} satisfies BetterAuthPlugin;

/** The part of an address Better Auth signed, when it sent someone to one of our pages in the middle of an app's request. Null if there is none. */
export function signedQuery(params: URLSearchParams) {
  if (!params.has('sig')) return null;
  const signed = new Set(['sig', 'ba_param', ...params.getAll('ba_param')]);
  return new URLSearchParams([...params].filter(([key]) => signed.has(key))).toString();
}

/** An AI app's request as it arrived, or null if it was changed or is over. */
export const appRequest = async (query: string | null) => query && await verifyOAuthQueryParams(query, secret!).catch(() => false) ? new URLSearchParams(query) : null;

/** Clears what is over, which nothing else does. Apps that registered and were never allowed go after a day. */
export async function sweepSignIns() {
  const db = systemDb();
  const { sessionInBetter_auth: sessions, verificationInBetter_auth: checks, oauthRefreshTokenInBetter_auth: refresh, oauthClientInBetter_auth: clients, oauthConsentInBetter_auth: consents } = tables;
  const now = sql`now()`;
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(checks).where(lt(checks.expiresAt, now));
  await db.delete(refresh).where(lt(refresh.expiresAt, now));
  await db.delete(clients).where(and(lt(clients.createdAt, sql`now() - interval '1 day'`), notExists(db.select({ id: consents.id }).from(consents).where(eq(consents.clientId, clients.clientId)))));
}

const once = <T>(make: () => T) => { let made: T | undefined; return () => made ??= make(); };

/**
 * Sessions, Google sign-in and the OAuth 2.1 server AI apps connect through. Only the endpoints app/auth has a route for can be
 * reached. It keeps who someone is; members decides whether and where they may enter, checked in the hooks and in session().
 */
export const auth = once(() => betterAuth({
  baseURL: ORIGIN, basePath: '/auth', secret,
  database: drizzleAdapter(systemDb(), { provider: 'pg', transaction: true, schema: {
    user: tables.userInBetter_auth, session: tables.sessionInBetter_auth, account: tables.accountInBetter_auth, verification: tables.verificationInBetter_auth,
    jwks: tables.jwksInBetter_auth, oauthClient: tables.oauthClientInBetter_auth, oauthResource: tables.oauthResourceInBetter_auth,
    oauthClientResource: tables.oauthClientResourceInBetter_auth, oauthRefreshToken: tables.oauthRefreshTokenInBetter_auth,
    oauthAccessToken: tables.oauthAccessTokenInBetter_auth, oauthConsent: tables.oauthConsentInBetter_auth, oauthClientAssertion: tables.oauthClientAssertionInBetter_auth,
  } }),
  advanced: { cookiePrefix: 'glacier', database: { generateId: 'uuid' } },
  onAPIError: { errorURL: '/auth/login' },
  // 30 days from signing in. Pages can't renew a cookie while they render.
  session: { expiresIn: 30 * DAY, disableSessionRefresh: true },
  socialProviders: { google: {
    clientId: GOOGLE_CLIENT_ID!, clientSecret: GOOGLE_CLIENT_SECRET,
    // The address Google was given before Better Auth, which adds the provider's name to it.
    redirectURI: `${ORIGIN}/auth/callback`,
    // Someone's address can change at Google, and members goes by it.
    overrideUserInfoOnSignIn: true, disableIdTokenSignIn: true, includeGrantedScopes: false,
  } },
  databaseHooks: {
    // Signing in only needs to know who it is, so Google's tokens aren't kept.
    account: { create: { before: async account => ({ data: { ...account, ...NO_TOKENS } }) }, update: { before: async account => ({ data: { ...account, ...NO_TOKENS } }) } },
    user: { create: { before: async user => user.emailVerified && await invited(user.email) ? undefined : false } },
    session: { create: { before: async (session, ctx) => {
      const user = await ctx?.context.internalAdapter.findUserById(session.userId);
      if (!user?.emailVerified || !await memberOf(user.email)) return false;
    } } },
  },
  hooks: { after: createAuthMiddleware(async ctx => {
    const user = ctx.context.newSession?.user;
    if (user) ctx.setCookie(PROFILE, JSON.stringify({ name: user.name, email: user.email, picture: user.image ?? '' }), { path: '/', sameSite: 'lax', secure: ORIGIN.startsWith('https:'), maxAge: 30 * DAY });
  }) },
  plugins: [
    reviewer,
    jwt({ disableSettingJwtHeader: true, jwt: { issuer: ORIGIN }, jwks: { disablePrivateKeyEncryption: true }, adapter: { getJwks: async () => [signingKey()] } }),
    mcp({
      loginPage: '/auth/login', consentPage: '/auth/authorize', resource: `${ORIGIN}/mcp`,
      // ChatGPT only expects to renew its access when this is listed. What an app may do is up to the person's role.
      scopes: ['offline_access'], grantTypes: ['authorization_code', 'refresh_token'],
      codeExpiresIn: 60, accessTokenExpiresIn: 3600, refreshTokenExpiresIn: 90 * DAY,
      // The token before the current one still works for a minute, in case the app never got our answer.
      refreshTokenReuseInterval: 60,
      // A page with a sign-in and an Allow button can take a while.
      signedQueryExpiresIn: 1800,
      storeTokens: { hash: token => signature(token, 'mcp-token') },
      // Any app can ask. Someone signed in still has to press Allow.
      allowDynamicClientRegistration: true, allowUnauthenticatedClientRegistration: true, clientRegistrationDefaultApplicationType: 'infer',
    }),
    cimd({ fetchClientMetadataResource, metadataProfile: 'mcp-2026-07-28' }),
    // Last: hands cookies to Next when a server action signs in or out.
    nextCookies(),
  ],
}));
