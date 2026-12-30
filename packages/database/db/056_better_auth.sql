-- Better Auth's tables: who signed in, their sessions, and the AI apps they connected. It makes and reads them; the names are its
-- own. Only the owner role gets in, so nothing a workspace runs can see them. members still decides who may enter which workspace,
-- by email. From `auth generate`, with text[] for lists as its Drizzle adapter wants them.
create schema better_auth;

create table better_auth."user" (
  "id" uuid default gen_random_uuid() primary key,
  "name" text not null,
  "email" text not null unique,
  "emailVerified" boolean not null,
  "image" text,
  "createdAt" timestamptz default now() not null,
  "updatedAt" timestamptz default now() not null
);
create table better_auth."session" (
  "id" uuid default gen_random_uuid() primary key,
  "expiresAt" timestamptz not null,
  "token" text not null unique,
  "createdAt" timestamptz default now() not null,
  "updatedAt" timestamptz not null,
  "ipAddress" text,
  "userAgent" text,
  "userId" uuid not null references better_auth."user" ("id") on delete cascade
);
create table better_auth."account" (
  "id" uuid default gen_random_uuid() primary key,
  "accountId" text not null,
  "providerId" text not null,
  "userId" uuid not null references better_auth."user" ("id") on delete cascade,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" timestamptz,
  "refreshTokenExpiresAt" timestamptz,
  "scope" text,
  "password" text,
  "createdAt" timestamptz default now() not null,
  "updatedAt" timestamptz not null
);
create table better_auth."verification" (
  "id" uuid default gen_random_uuid() primary key,
  "identifier" text not null,
  "value" text not null,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz default now() not null,
  "updatedAt" timestamptz default now() not null
);
create table better_auth."jwks" (
  "id" uuid default gen_random_uuid() primary key,
  "publicKey" text not null,
  "privateKey" text not null,
  "createdAt" timestamptz not null,
  "expiresAt" timestamptz,
  "alg" text,
  "crv" text
);
create table better_auth."oauthClient" (
  "id" uuid default gen_random_uuid() primary key,
  "clientId" text not null unique,
  "clientSecret" text,
  "clientDiscoveryId" text,
  "disabled" boolean,
  "skipConsent" boolean,
  "enableEndSession" boolean,
  "subjectType" text,
  "scopes" text[],
  "clientCredentialsScopes" text[],
  "userId" uuid references better_auth."user" ("id") on delete cascade,
  "createdAt" timestamptz,
  "updatedAt" timestamptz,
  "name" text,
  "uri" text,
  "icon" text,
  "contacts" text[],
  "tos" text,
  "policy" text,
  "softwareId" text,
  "softwareVersion" text,
  "softwareStatement" text,
  "redirectUris" text[] not null,
  "postLogoutRedirectUris" text[],
  "backchannelLogoutUri" text,
  "backchannelLogoutSessionRequired" boolean,
  "tokenEndpointAuthMethod" text,
  "applicationType" text,
  "jwks" text,
  "jwksUri" text,
  "grantTypes" text[],
  "responseTypes" text[],
  "requirePKCE" boolean,
  "dpopBoundAccessTokens" boolean,
  "referenceId" text,
  "metadata" jsonb
);
create table better_auth."oauthResource" (
  "id" uuid default gen_random_uuid() primary key,
  "identifier" text not null unique,
  "name" text not null,
  "accessTokenTtl" integer,
  "refreshTokenTtl" integer,
  "signingAlgorithm" text,
  "signingKeyId" text,
  "allowedScopes" text[],
  "customClaims" jsonb,
  "dpopBoundAccessTokensRequired" boolean,
  "disabled" boolean,
  "createdAt" timestamptz,
  "updatedAt" timestamptz,
  "policyVersion" integer,
  "metadata" jsonb
);
create table better_auth."oauthClientResource" (
  "id" uuid default gen_random_uuid() primary key,
  "clientId" text not null references better_auth."oauthClient" ("clientId") on delete cascade,
  "resourceId" text not null references better_auth."oauthResource" ("identifier") on delete cascade,
  "metadata" jsonb,
  "createdAt" timestamptz
);
create table better_auth."oauthRefreshToken" (
  "id" uuid default gen_random_uuid() primary key,
  "token" text not null unique,
  "clientId" text not null references better_auth."oauthClient" ("clientId") on delete cascade,
  "sessionId" uuid references better_auth."session" ("id") on delete set null,
  "userId" uuid not null references better_auth."user" ("id") on delete cascade,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null,
  "revoked" timestamptz,
  "rotatedAt" timestamptz,
  "rotationReplayResponse" text,
  "rotationReplayExpiresAt" timestamptz,
  "authTime" timestamptz,
  "confirmation" jsonb,
  "scopes" text[] not null
);
create table better_auth."oauthAccessToken" (
  "id" uuid default gen_random_uuid() primary key,
  "token" text not null unique,
  "clientId" text not null references better_auth."oauthClient" ("clientId") on delete cascade,
  "sessionId" uuid references better_auth."session" ("id") on delete set null,
  "userId" uuid references better_auth."user" ("id") on delete cascade,
  "referenceId" text,
  "authorizationCodeId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "refreshId" uuid references better_auth."oauthRefreshToken" ("id") on delete cascade,
  "expiresAt" timestamptz not null,
  "createdAt" timestamptz not null,
  "revoked" timestamptz,
  "confirmation" jsonb,
  "scopes" text[] not null
);
create table better_auth."oauthConsent" (
  "id" uuid default gen_random_uuid() primary key,
  "clientId" text not null references better_auth."oauthClient" ("clientId") on delete cascade,
  "userId" uuid references better_auth."user" ("id") on delete cascade,
  "referenceId" text,
  "resources" text[],
  "requestedUserInfoClaims" text[],
  "scopes" text[] not null,
  "createdAt" timestamptz not null,
  "updatedAt" timestamptz not null,
  -- Ours: when the app last called /mcp.
  "lastUsedAt" timestamptz
);
create table better_auth."oauthClientAssertion" (
  "id" uuid default gen_random_uuid() primary key,
  "expiresAt" timestamptz not null
);

create index "session_userId_idx" on better_auth."session" ("userId");
create index "account_userId_idx" on better_auth."account" ("userId");
create index "verification_identifier_idx" on better_auth."verification" ("identifier");
create index "oauthClient_userId_idx" on better_auth."oauthClient" ("userId");
create index "oauthClientResource_clientId_idx" on better_auth."oauthClientResource" ("clientId");
create index "oauthClientResource_resourceId_idx" on better_auth."oauthClientResource" ("resourceId");
create index "oauthRefreshToken_clientId_idx" on better_auth."oauthRefreshToken" ("clientId");
create index "oauthRefreshToken_sessionId_idx" on better_auth."oauthRefreshToken" ("sessionId");
create index "oauthRefreshToken_userId_idx" on better_auth."oauthRefreshToken" ("userId");
create index "oauthRefreshToken_authorizationCodeId_idx" on better_auth."oauthRefreshToken" ("authorizationCodeId");
create index "oauthAccessToken_clientId_idx" on better_auth."oauthAccessToken" ("clientId");
create index "oauthAccessToken_sessionId_idx" on better_auth."oauthAccessToken" ("sessionId");
create index "oauthAccessToken_userId_idx" on better_auth."oauthAccessToken" ("userId");
create index "oauthAccessToken_authorizationCodeId_idx" on better_auth."oauthAccessToken" ("authorizationCodeId");
create index "oauthAccessToken_refreshId_idx" on better_auth."oauthAccessToken" ("refreshId");
create index "oauthConsent_clientId_idx" on better_auth."oauthConsent" ("clientId");
create index "oauthConsent_userId_idx" on better_auth."oauthConsent" ("userId");
create unique index "oauthClientResource_clientId_resourceId_uidx" on better_auth."oauthClientResource" ("clientId", "resourceId");
-- One yes per person and app, so taking it back can't leave another behind.
create unique index "oauthConsent_person_app" on better_auth."oauthConsent" ("userId", "clientId");
