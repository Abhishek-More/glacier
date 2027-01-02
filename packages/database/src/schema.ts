import { pgSchema, pgTable, text, uuid, boolean, bigint, date, timestamp, integer, numeric, customType, jsonb, real, time, doublePrecision, index, uniqueIndex, foreignKey, primaryKey, unique, check, pgPolicy, pgView } from "drizzle-orm/pg-core"
import { sql } from "drizzle-orm"

export const better_auth = pgSchema("better_auth");


export const accountInBetter_auth = better_auth.table("account", {
	id: uuid().defaultRandom().primaryKey(),
	accountId: text().notNull(),
	providerId: text().notNull(),
	userId: uuid().notNull(),
	accessToken: text(),
	refreshToken: text(),
	idToken: text(),
	accessTokenExpiresAt: timestamp({ withTimezone: true }),
	refreshTokenExpiresAt: timestamp({ withTimezone: true }),
	scope: text(),
	password: text(),
	createdAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updatedAt: timestamp({ withTimezone: true }).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "account_userId_fkey"
	}).onDelete("cascade"),
	index("account_userId_idx").using("btree", table.userId.asc().nullsLast()),
]);

export const jwksInBetter_auth = better_auth.table("jwks", {
	id: uuid().defaultRandom().primaryKey(),
	publicKey: text().notNull(),
	privateKey: text().notNull(),
	createdAt: timestamp({ withTimezone: true }).notNull(),
	expiresAt: timestamp({ withTimezone: true }),
	alg: text(),
	crv: text(),
});

export const oauthAccessTokenInBetter_auth = better_auth.table("oauthAccessToken", {
	id: uuid().defaultRandom().primaryKey(),
	token: text().notNull(),
	clientId: text().notNull(),
	sessionId: uuid(),
	userId: uuid(),
	referenceId: text(),
	authorizationCodeId: text(),
	resources: text().array(),
	requestedUserInfoClaims: text().array(),
	refreshId: uuid(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	createdAt: timestamp({ withTimezone: true }).notNull(),
	revoked: timestamp({ withTimezone: true }),
	confirmation: jsonb(),
	scopes: text().array().notNull(),
}, (table) => [
	foreignKey({
		columns: [table.clientId],
		foreignColumns: [oauthClientInBetter_auth.clientId],
		name: "oauthAccessToken_clientId_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.refreshId],
		foreignColumns: [oauthRefreshTokenInBetter_auth.id],
		name: "oauthAccessToken_refreshId_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.sessionId],
		foreignColumns: [sessionInBetter_auth.id],
		name: "oauthAccessToken_sessionId_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "oauthAccessToken_userId_fkey"
	}).onDelete("cascade"),
	index("oauthAccessToken_authorizationCodeId_idx").using("btree", table.authorizationCodeId.asc().nullsLast()),
	index("oauthAccessToken_clientId_idx").using("btree", table.clientId.asc().nullsLast()),
	index("oauthAccessToken_refreshId_idx").using("btree", table.refreshId.asc().nullsLast()),
	index("oauthAccessToken_sessionId_idx").using("btree", table.sessionId.asc().nullsLast()),
	index("oauthAccessToken_userId_idx").using("btree", table.userId.asc().nullsLast()),
	unique("oauthAccessToken_token_key").on(table.token),]);

export const oauthClientInBetter_auth = better_auth.table("oauthClient", {
	id: uuid().defaultRandom().primaryKey(),
	clientId: text().notNull(),
	clientSecret: text(),
	clientDiscoveryId: text(),
	disabled: boolean(),
	skipConsent: boolean(),
	enableEndSession: boolean(),
	subjectType: text(),
	scopes: text().array(),
	clientCredentialsScopes: text().array(),
	userId: uuid(),
	createdAt: timestamp({ withTimezone: true }),
	updatedAt: timestamp({ withTimezone: true }),
	name: text(),
	uri: text(),
	icon: text(),
	contacts: text().array(),
	tos: text(),
	policy: text(),
	softwareId: text(),
	softwareVersion: text(),
	softwareStatement: text(),
	redirectUris: text().array().notNull(),
	postLogoutRedirectUris: text().array(),
	backchannelLogoutUri: text(),
	backchannelLogoutSessionRequired: boolean(),
	tokenEndpointAuthMethod: text(),
	applicationType: text(),
	jwks: text(),
	jwksUri: text(),
	grantTypes: text().array(),
	responseTypes: text().array(),
	requirePKCE: boolean(),
	dpopBoundAccessTokens: boolean(),
	referenceId: text(),
	metadata: jsonb(),
}, (table) => [
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "oauthClient_userId_fkey"
	}).onDelete("cascade"),
	index("oauthClient_userId_idx").using("btree", table.userId.asc().nullsLast()),
	unique("oauthClient_clientId_key").on(table.clientId),]);

export const oauthClientAssertionInBetter_auth = better_auth.table("oauthClientAssertion", {
	id: uuid().defaultRandom().primaryKey(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
});

export const oauthClientResourceInBetter_auth = better_auth.table("oauthClientResource", {
	id: uuid().defaultRandom().primaryKey(),
	clientId: text().notNull(),
	resourceId: text().notNull(),
	metadata: jsonb(),
	createdAt: timestamp({ withTimezone: true }),
}, (table) => [
	foreignKey({
		columns: [table.clientId],
		foreignColumns: [oauthClientInBetter_auth.clientId],
		name: "oauthClientResource_clientId_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.resourceId],
		foreignColumns: [oauthResourceInBetter_auth.identifier],
		name: "oauthClientResource_resourceId_fkey"
	}).onDelete("cascade"),
	index("oauthClientResource_clientId_idx").using("btree", table.clientId.asc().nullsLast()),
	uniqueIndex("oauthClientResource_clientId_resourceId_uidx").using("btree", table.clientId.asc().nullsLast(), table.resourceId.asc().nullsLast()),
	index("oauthClientResource_resourceId_idx").using("btree", table.resourceId.asc().nullsLast()),
]);

export const oauthConsentInBetter_auth = better_auth.table("oauthConsent", {
	id: uuid().defaultRandom().primaryKey(),
	clientId: text().notNull(),
	userId: uuid(),
	referenceId: text(),
	resources: text().array(),
	requestedUserInfoClaims: text().array(),
	scopes: text().array().notNull(),
	createdAt: timestamp({ withTimezone: true }).notNull(),
	updatedAt: timestamp({ withTimezone: true }).notNull(),
	lastUsedAt: timestamp({ withTimezone: true }),
}, (table) => [
	foreignKey({
		columns: [table.clientId],
		foreignColumns: [oauthClientInBetter_auth.clientId],
		name: "oauthConsent_clientId_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "oauthConsent_userId_fkey"
	}).onDelete("cascade"),
	index("oauthConsent_clientId_idx").using("btree", table.clientId.asc().nullsLast()),
	uniqueIndex("oauthConsent_person_app").using("btree", table.userId.asc().nullsLast(), table.clientId.asc().nullsLast()),
	index("oauthConsent_userId_idx").using("btree", table.userId.asc().nullsLast()),
]);

export const oauthRefreshTokenInBetter_auth = better_auth.table("oauthRefreshToken", {
	id: uuid().defaultRandom().primaryKey(),
	token: text().notNull(),
	clientId: text().notNull(),
	sessionId: uuid(),
	userId: uuid().notNull(),
	referenceId: text(),
	authorizationCodeId: text(),
	resources: text().array(),
	requestedUserInfoClaims: text().array(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	createdAt: timestamp({ withTimezone: true }).notNull(),
	revoked: timestamp({ withTimezone: true }),
	rotatedAt: timestamp({ withTimezone: true }),
	rotationReplayResponse: text(),
	rotationReplayExpiresAt: timestamp({ withTimezone: true }),
	authTime: timestamp({ withTimezone: true }),
	confirmation: jsonb(),
	scopes: text().array().notNull(),
}, (table) => [
	foreignKey({
		columns: [table.clientId],
		foreignColumns: [oauthClientInBetter_auth.clientId],
		name: "oauthRefreshToken_clientId_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.sessionId],
		foreignColumns: [sessionInBetter_auth.id],
		name: "oauthRefreshToken_sessionId_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "oauthRefreshToken_userId_fkey"
	}).onDelete("cascade"),
	index("oauthRefreshToken_authorizationCodeId_idx").using("btree", table.authorizationCodeId.asc().nullsLast()),
	index("oauthRefreshToken_clientId_idx").using("btree", table.clientId.asc().nullsLast()),
	index("oauthRefreshToken_sessionId_idx").using("btree", table.sessionId.asc().nullsLast()),
	index("oauthRefreshToken_userId_idx").using("btree", table.userId.asc().nullsLast()),
	unique("oauthRefreshToken_token_key").on(table.token),]);

export const oauthResourceInBetter_auth = better_auth.table("oauthResource", {
	id: uuid().defaultRandom().primaryKey(),
	identifier: text().notNull(),
	name: text().notNull(),
	accessTokenTtl: integer(),
	refreshTokenTtl: integer(),
	signingAlgorithm: text(),
	signingKeyId: text(),
	allowedScopes: text().array(),
	customClaims: jsonb(),
	dpopBoundAccessTokensRequired: boolean(),
	disabled: boolean(),
	createdAt: timestamp({ withTimezone: true }),
	updatedAt: timestamp({ withTimezone: true }),
	policyVersion: integer(),
	metadata: jsonb(),
}, (table) => [
	unique("oauthResource_identifier_key").on(table.identifier),]);

export const sessionInBetter_auth = better_auth.table("session", {
	id: uuid().defaultRandom().primaryKey(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	token: text().notNull(),
	createdAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updatedAt: timestamp({ withTimezone: true }).notNull(),
	ipAddress: text(),
	userAgent: text(),
	userId: uuid().notNull(),
}, (table) => [
	foreignKey({
		columns: [table.userId],
		foreignColumns: [userInBetter_auth.id],
		name: "session_userId_fkey"
	}).onDelete("cascade"),
	index("session_userId_idx").using("btree", table.userId.asc().nullsLast()),
	unique("session_token_key").on(table.token),]);

export const userInBetter_auth = better_auth.table("user", {
	id: uuid().defaultRandom().primaryKey(),
	name: text().notNull(),
	email: text().notNull(),
	emailVerified: boolean().notNull(),
	image: text(),
	createdAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updatedAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	unique("user_email_key").on(table.email),]);

export const verificationInBetter_auth = better_auth.table("verification", {
	id: uuid().defaultRandom().primaryKey(),
	identifier: text().notNull(),
	value: text().notNull(),
	expiresAt: timestamp({ withTimezone: true }).notNull(),
	createdAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updatedAt: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	index("verification_identifier_idx").using("btree", table.identifier.asc().nullsLast()),
]);

export const accounts = pgTable.withRLS("accounts", {
	id: text().default(sql`(gen_random_uuid())`).primaryKey(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	platform: text().notNull(),
	external_id: text().notNull(),
	name: text().notNull(),
	username: text().default("").notNull(),
	picture: text().default("").notNull(),
	access_token: text(),
	access_expires_at: timestamp({ withTimezone: true }),
	refresh_token: text(),
	disabled: boolean().default(false).notNull(),
	reconnect: boolean().default(false).notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	disconnected_at: timestamp({ withTimezone: true }),
	followers: bigint({ mode: 'number' }),
	followers_at: timestamp({ withTimezone: true }),
	backfilled_to: date(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "accounts_workspace_id_fkey"
	}).onDelete("cascade"),
	unique("accounts_workspace_id_platform_external_id_key").on(table.workspace_id, table.platform, table.external_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("accounts_external_id_check", sql`(external_id <> ''::text)`),check("accounts_platform_check", sql`(platform = ANY (ARRAY['youtube'::text, 'facebook'::text, 'instagram'::text, 'tiktok'::text]))`),]);

export const alert_sends = pgTable.withRLS("alert_sends", {
	key: text().notNull(),
	sent_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
}, (table) => [
	primaryKey({ columns: [table.workspace_id, table.key], name: "alert_sends_pkey"}),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "alert_sends_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
]);

export const alert_settings = pgTable.withRLS("alert_settings", {
	email: text().notNull(),
	url: text().notNull(),
	post_failed: boolean().notNull(),
	channel_disconnected: boolean().notNull(),
	video_failed: boolean().default(false).notNull(),
	queue_low: boolean().notNull(),
	comments_waiting: boolean().notNull(),
	post_live: boolean().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	checked_at: timestamp({ withTimezone: true }),
	test_requested_at: timestamp({ withTimezone: true }),
	error: text(),
	workspace_id: uuid().default(sql`current_workspace()`).primaryKey(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "alert_settings_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
]);

export const app_errors = pgTable.withRLS("app_errors", {
	id: text().primaryKey(),
	place: text().notNull(),
	message: text().notNull(),
	stack: text().notNull(),
	release: text().default("").notNull(),
	count: integer().default(1).notNull(),
	first_seen: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	last_seen: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	emailed_at: timestamp({ withTimezone: true }),
});

export const audience = pgTable.withRLS("audience", {
	integration_id: text().notNull(),
	kind: text().notNull(),
	key: text().notNull(),
	percent: real().notNull(),
	synced_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	primaryKey({ columns: [table.integration_id, table.kind, table.key], name: "audience_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
check("audience_kind_check", sql`(kind = ANY (ARRAY['age'::text, 'gender'::text, 'country'::text]))`),]);

export const channel_jobs = pgTable.withRLS("channel_jobs", {
	account_id: text().notNull(),
	kind: text().notNull(),
	claim: uuid(),
	claimed_until: timestamp({ withTimezone: true }),
	next_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	last_run: timestamp({ withTimezone: true }),
	failures: integer().default(0).notNull(),
}, (table) => [
	primaryKey({ columns: [table.account_id, table.kind], name: "channel_jobs_pkey"}),
	foreignKey({
		columns: [table.account_id],
		foreignColumns: [accounts.id],
		name: "channel_jobs_account_id_fkey"
	}).onUpdate("cascade").onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(account_id IN ( SELECT accounts.id
   FROM accounts))` }),
check("channel_jobs_kind_check", sql`(kind = ANY (ARRAY['comments'::text, 'analytics'::text]))`),]);

export const channel_limits = pgTable.withRLS("channel_limits", {
	account_id: text().primaryKey(),
	limited_until: timestamp({ withTimezone: true }).notNull(),
	limited_from: timestamp({ withTimezone: true }),
}, (table) => [
	foreignKey({
		columns: [table.account_id],
		foreignColumns: [accounts.id],
		name: "channel_limits_account_id_fkey"
	}).onUpdate("cascade").onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(account_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const channels = pgTable.withRLS("channels", {
	id: uuid().defaultRandom().primaryKey(),
	niche_id: uuid().notNull(),
	platform: text().notNull(),
	integration_id: text().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	automated: boolean().default(true).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.niche_id],
		foreignColumns: [niches.id],
		name: "channels_niche_id_fkey"
	}).onDelete("cascade"),
	unique("channels_integration_id_key").on(table.integration_id),
	pgPolicy("own_account", { as: "restrictive", for: "insert", to: ["glacier_app"], withCheck: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(niche_id IN ( SELECT niches.id
   FROM niches))` }),
check("channels_platform_check", sql`(platform = ANY (ARRAY['youtube'::text, 'instagram'::text, 'facebook'::text, 'tiktok'::text]))`),]);

export const chat_changes = pgTable.withRLS("chat_changes", {
	id: uuid().primaryKey(),
	chat_id: uuid(),
	targets: text().array().notNull(),
	action: jsonb().notNull(),
	view: jsonb().notNull(),
	state: text().default("waiting").notNull(),
	results: jsonb(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	decided_at: timestamp({ withTimezone: true }),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	member_id: uuid().default(sql`current_member()`),
}, (table) => [
	foreignKey({
		columns: [table.chat_id],
		foreignColumns: [chats.id],
		name: "chat_changes_chat_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.member_id],
		foreignColumns: [members.id],
		name: "chat_changes_member_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "chat_changes_workspace_id_fkey"
	}).onDelete("cascade"),
	index("chat_changes_chat").using("btree", table.chat_id.asc().nullsLast(), table.created_at.asc().nullsLast()),

	pgPolicy("own", { as: "restrictive", to: ["glacier_app"], using: sql`((chat_id IS NOT NULL) OR (NOT (member_id IS DISTINCT FROM current_member())))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`((workspace_id = current_workspace()) AND ((chat_id IS NULL) OR (chat_id IN ( SELECT chats.id
   FROM chats))))` }),
check("chat_changes_state_check", sql`(state = ANY (ARRAY['waiting'::text, 'working'::text, 'done'::text, 'failed'::text, 'dismissed'::text, 'replaced'::text]))`),]);

export const chat_spend = pgTable.withRLS("chat_spend", {
	month: date().notNull(),
	usd: numeric({ mode: 'number' }).default(0).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
}, (table) => [
	primaryKey({ columns: [table.workspace_id, table.month], name: "chat_spend_pkey"}),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "chat_spend_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
]);

export const chats = pgTable.withRLS("chats", {
	id: uuid().primaryKey(),
	title: text().notNull(),
	messages: jsonb().default([]).notNull(),
	run: uuid(),
	run_at: timestamp({ withTimezone: true }),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	member_id: uuid().default(sql`current_member()`),
}, (table) => [
	foreignKey({
		columns: [table.member_id],
		foreignColumns: [members.id],
		name: "chats_member_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "chats_workspace_id_fkey"
	}).onDelete("cascade"),
	index("chats_recent").using("btree", table.updated_at.desc().nullsFirst()),

	pgPolicy("own", { as: "restrictive", to: ["glacier_app"], using: sql`(NOT (member_id IS DISTINCT FROM current_member()))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("chats_messages_check", sql`(jsonb_typeof(messages) = 'array'::text)`),]);

export const comment_settings = pgTable.withRLS("comment_settings", {
	channel_id: uuid().primaryKey(),
	account_id: text().notNull(),
	mode: text().default("off").notNull(),
	first_enabled: boolean().default(false).notNull(),
	replies_enabled: boolean().default(false).notNull(),
	daily_limit: integer().default(30).notNull(),
	enabled_at: timestamp({ withTimezone: true }),
	first_since: timestamp({ withTimezone: true }),
	replies_since: timestamp({ withTimezone: true }),
	last_poll_at: timestamp({ withTimezone: true }),
	last_sync_at: timestamp({ withTimezone: true }),
	limited_until: timestamp({ withTimezone: true }),
	error: text(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	last_full_at: timestamp({ withTimezone: true }),
}, (table) => [
	foreignKey({
		columns: [table.channel_id],
		foreignColumns: [channels.id],
		name: "comment_settings_channel_id_fkey"
	}).onDelete("cascade"),
	uniqueIndex("comment_settings_active").using("btree", table.account_id.asc().nullsLast()).where(sql`(mode <> 'off'::text)`),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(channel_id IN ( SELECT channels.id
   FROM channels))` }),
check("comment_settings_account_id_check", sql`(account_id <> ''::text)`),check("comment_settings_daily_limit_check", sql`((daily_limit >= 1) AND (daily_limit <= 500))`),check("comment_settings_mode_check", sql`(mode = ANY (ARRAY['off'::text, 'shadow'::text, 'live'::text]))`),]);

export const comment_templates = pgTable.withRLS("comment_templates", {
	id: uuid().defaultRandom().primaryKey(),
	niche_id: uuid().notNull(),
	video_id: uuid(),
	first_comment: text().default("").notNull(),
	replies: jsonb().default([]).notNull(),
	approved_at: timestamp({ withTimezone: true }),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.niche_id],
		foreignColumns: [niches.id],
		name: "comment_templates_niche_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "comment_templates_video_id_fkey"
	}).onDelete("cascade"),
	unique("comment_templates_niche_id_video_id_key").on(table.niche_id, table.video_id).nullsNotDistinct(),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`((niche_id IN ( SELECT niches.id
   FROM niches)) AND ((video_id IS NULL) OR (video_id IN ( SELECT videos.id
   FROM videos))))` }),
check("comment_templates_first_comment_check", sql`(length(first_comment) <= 500)`),check("comment_templates_replies_check", sql`((jsonb_typeof(replies) = 'array'::text) AND (jsonb_array_length(replies) <= 40))`),]);

export const comments = pgTable.withRLS("comments", {
	id: uuid().defaultRandom().primaryKey(),
	channel_id: uuid().notNull(),
	post_id: text().notNull(),
	video_id: uuid(),
	external_id: text(),
	author_id: text(),
	body: text().default("").notNull(),
	occurred_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	state: text().default("pending").notNull(),
	intent: text(),
	response: text(),
	manual: boolean().default(false).notNull(),
	reply_id: text(),
	error: text(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	no_suggestion: boolean().default(false).notNull(),
	thread_id: text(),
	post_title: text(),
	post_preview: text(),
}, (table) => [
	foreignKey({
		columns: [table.channel_id],
		foreignColumns: [comment_settings.channel_id],
		name: "comments_channel_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "comments_video_id_fkey"
	}).onDelete("set null"),
	index("comments_activity").using("btree", table.channel_id.asc().nullsLast(), table.updated_at.desc().nullsFirst()),
	uniqueIndex("comments_first").using("btree", table.channel_id.asc().nullsLast(), table.post_id.asc().nullsLast()).where(sql`(external_id IS NULL)`),
	index("comments_thread").using("btree", table.channel_id.asc().nullsLast(), table.thread_id.asc().nullsLast()).where(sql`(thread_id IS NOT NULL)`),
	index("comments_work").using("btree", table.channel_id.asc().nullsLast(), table.created_at.asc().nullsLast()).where(sql`(state = ANY (ARRAY['pending'::text, 'ready'::text, 'sending'::text]))`),
	unique("comments_channel_id_external_id_key").on(table.channel_id, table.external_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(channel_id IN ( SELECT channels.id
   FROM channels))` }),
check("comments_response_check", sql`((length(response) >= 1) AND (length(response) <= 500))`),check("comments_state_check", sql`(state = ANY (ARRAY['pending'::text, 'review'::text, 'quarantined'::text, 'ready'::text, 'shadow'::text, 'sending'::text, 'replied'::text, 'ignored'::text, 'failed'::text, 'unknown'::text, 'sent'::text, 'own'::text]))`),]);

export const cost_receipts = pgTable.withRLS("cost_receipts", {
	provider: text().notNull(),
	receipt_id: text().notNull(),
	received_at: timestamp({ withTimezone: true }).notNull(),
	usd: numeric({ precision: 12, scale: 2 }).notNull(),
}, (table) => [
	primaryKey({ columns: [table.provider, table.receipt_id], name: "cost_receipts_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(EXISTS ( SELECT
   FROM workspaces
  WHERE workspaces.studio))` }),
check("cost_receipts_usd_check", sql`(usd >= (0)::numeric)`),]);

export const cost_reports = pgTable.withRLS("cost_reports", {
	month: date().notNull(),
	provider: text().notNull(),
	lines: jsonb().default([]).notNull(),
	synced_at: timestamp({ withTimezone: true }),
	failed_at: timestamp({ withTimezone: true }),
}, (table) => [
	primaryKey({ columns: [table.month, table.provider], name: "cost_reports_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(EXISTS ( SELECT
   FROM workspaces
  WHERE workspaces.studio))` }),
check("cost_reports_lines_check", sql`(jsonb_typeof(lines) = 'array'::text)`),]);

export const deliveries = pgTable.withRLS("deliveries", {
	id: uuid().defaultRandom().primaryKey(),
	request_id: uuid().notNull(),
	integration_id: text().notNull(),
	video_id: uuid(),
	media_id: text().notNull(),
	media_path: text().notNull(),
	post_id: text(),
	state: text().notNull(),
	error: text(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "deliveries_video_id_fkey"
	}),
	index("deliveries_unresolved").using("btree", table.created_at.asc().nullsLast()).where(sql`(state = ANY (ARRAY['pending'::text, 'unknown'::text]))`),
	uniqueIndex("deliveries_video_account").using("btree", table.video_id.asc().nullsLast(), table.integration_id.asc().nullsLast()).where(sql`((video_id IS NOT NULL) AND (state <> ALL (ARRAY['cancelled'::text, 'rejected'::text])))`),
	unique("deliveries_post_id_key").on(table.post_id),	unique("deliveries_request_id_integration_id_key").on(table.request_id, table.integration_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(video_id IN ( SELECT videos.id
   FROM videos))` }),
check("deliveries_state_check", sql`(state = ANY (ARRAY['pending'::text, 'confirmed'::text, 'unknown'::text, 'rejected'::text, 'cancelled'::text]))`),]);

export const facebook_daily = pgTable.withRLS("facebook_daily", {
	integration_id: text().notNull(),
	day: date().notNull(),
	views: bigint({ mode: 'number' }).notNull(),
	likes: bigint({ mode: 'number' }),
	followers: bigint({ mode: 'number' }),
	synced_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	reach: bigint({ mode: 'number' }),
}, (table) => [
	primaryKey({ columns: [table.integration_id, table.day], name: "facebook_daily_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const facebook_videos = pgTable.withRLS("facebook_videos", {
	post_id: text().primaryKey(),
	integration_id: text().notNull(),
	video_id: text().notNull(),
	published_at: timestamp({ withTimezone: true }).notNull(),
	checked_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	views: bigint({ mode: 'number' }),
	likes: bigint({ mode: 'number' }),
	comments: bigint({ mode: 'number' }),
	shares: bigint({ mode: 'number' }),
	saves: bigint({ mode: 'number' }),
	reach: bigint({ mode: 'number' }),
	follows: bigint({ mode: 'number' }),
	watch_seconds: bigint({ mode: 'number' }),
	average_seconds: real(),
	average_percent: real(),
	skip_percent: real(),
	retention: real().array(),
	details_at: timestamp({ withTimezone: true }),
	gone: boolean().default(false).notNull(),
}, (table) => [
	index("facebook_videos_account").using("btree", table.integration_id.asc().nullsLast(), table.published_at.desc().nullsFirst()),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const follower_daily = pgTable.withRLS("follower_daily", {
	integration_id: text().notNull(),
	day: date().notNull(),
	followers: bigint({ mode: 'number' }).notNull(),
}, (table) => [
	primaryKey({ columns: [table.integration_id, table.day], name: "follower_daily_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const generation_usage = pgTable.withRLS("generation_usage", {
	id: bigint({ mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
	recorded_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	video_id: uuid(),
	script_request_id: uuid(),
	provider: text().notNull(),
	model: text(),
	input_tokens: bigint({ mode: 'number' }),
	cached_tokens: bigint({ mode: 'number' }),
	output_tokens: bigint({ mode: 'number' }),
	equivalent_usd: numeric(),
	credits: numeric(),
	seconds: numeric(),
}, (table) => [
	foreignKey({
		columns: [table.script_request_id],
		foreignColumns: [script_requests.id],
		name: "generation_usage_script_request_id_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "generation_usage_video_id_fkey"
	}).onDelete("set null"),
	index("generation_usage_recorded").using("btree", table.recorded_at.asc().nullsLast()),
check("generation_usage_provider_check", sql`(provider = ANY (ARRAY['claude'::text, 'codex'::text, 'openai'::text, 'elevenlabs'::text, 'kokoro'::text, 'render'::text]))`),]);

export const generator_health = pgTable.withRLS("generator_health", {
	singleton: boolean().default(true).primaryKey(),
	last_seen: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`true` }),
check("generator_health_singleton_check", sql`singleton`),]);

export const instagram_daily = pgTable.withRLS("instagram_daily", {
	integration_id: text().notNull(),
	day: date().notNull(),
	views: bigint({ mode: 'number' }),
	likes: bigint({ mode: 'number' }),
	comments: bigint({ mode: 'number' }),
	followers: bigint({ mode: 'number' }),
	synced_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	reach: bigint({ mode: 'number' }),
}, (table) => [
	primaryKey({ columns: [table.integration_id, table.day], name: "instagram_daily_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const instagram_videos = pgTable.withRLS("instagram_videos", {
	post_id: text().primaryKey(),
	integration_id: text().notNull(),
	video_id: text().notNull(),
	published_at: timestamp({ withTimezone: true }).notNull(),
	checked_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	views: bigint({ mode: 'number' }),
	likes: bigint({ mode: 'number' }),
	comments: bigint({ mode: 'number' }),
	shares: bigint({ mode: 'number' }),
	saves: bigint({ mode: 'number' }),
	reach: bigint({ mode: 'number' }),
	follows: bigint({ mode: 'number' }),
	watch_seconds: bigint({ mode: 'number' }),
	average_seconds: real(),
	average_percent: real(),
	skip_percent: real(),
	retention: real().array(),
	details_at: timestamp({ withTimezone: true }),
	gone: boolean().default(false).notNull(),
}, (table) => [
	index("instagram_videos_account").using("btree", table.integration_id.asc().nullsLast(), table.published_at.desc().nullsFirst()),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const manual_uploads = pgTable.withRLS("manual_uploads", {
	id: uuid().defaultRandom().primaryKey(),
	media_id: text().notNull(),
	path: text().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	size: bigint({ mode: 'number' }),
	kind: text().default("video").notNull(),
	still_url: text(),
	name: text(),
	uploaded_by: uuid(),
	still_bytes: integer().default(0).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.uploaded_by],
		foreignColumns: [members.id],
		name: "manual_uploads_uploaded_by_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "manual_uploads_workspace_id_fkey"
	}).onDelete("cascade"),
	index("manual_uploads_path").using("btree", table.path.asc().nullsLast()),
	unique("manual_uploads_workspace_id_id_key").on(table.workspace_id, table.id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("manual_uploads_kind_check", sql`(kind = ANY (ARRAY['video'::text, 'cover'::text]))`),check("manual_uploads_still_bytes_check", sql`(still_bytes >= 0)`),]);

export const mcp_connections = pgTable.withRLS("mcp_connections", {
	id: uuid().defaultRandom().primaryKey(),
	client_id: text().notNull(),
	redirect_uri: text().notNull(),
	challenge: text().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	connected_at: timestamp({ withTimezone: true }),
	version: integer().default(0).notNull(),
	refreshed_at: timestamp({ withTimezone: true }),
	last_used_at: timestamp({ withTimezone: true }),
	name: text().default("").notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	member_id: uuid().default(sql`current_member()`),
}, (table) => [
	foreignKey({
		columns: [table.member_id],
		foreignColumns: [members.id],
		name: "mcp_connections_member_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "mcp_connections_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("own", { as: "restrictive", to: ["glacier_app"], using: sql`(NOT (member_id IS DISTINCT FROM current_member()))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
]);

export const members = pgTable.withRLS("members", {
	id: uuid().defaultRandom().primaryKey(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	email: text().notNull(),
	role: text().notNull(),
	invited_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	joined_at: timestamp({ withTimezone: true }),
	storage_limit: bigint({ mode: 'number' }),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "members_workspace_id_fkey"
	}).onDelete("cascade"),
	uniqueIndex("members_owner").using("btree", table.workspace_id.asc().nullsLast()).where(sql`(role = 'owner'::text)`),
	unique("members_email_key").on(table.email),
	pgPolicy("keep_owner", { as: "restrictive", for: "update", to: ["glacier_app"], using: sql`(role <> 'owner'::text)`, withCheck: sql`(role <> 'owner'::text)` }),

	pgPolicy("keep_owner_row", { as: "restrictive", for: "delete", to: ["glacier_app"], using: sql`(role <> 'owner'::text)` }),

	pgPolicy("one_owner", { as: "restrictive", for: "insert", to: ["glacier_app"], withCheck: sql`(role <> 'owner'::text)` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("members_email_check", sql`(email = lower(email))`),check("members_role_check", sql`(role = ANY (ARRAY['owner'::text, 'editor'::text, 'contributor'::text, 'viewer'::text]))`),check("members_storage_limit_check", sql`(storage_limit >= 0)`),]);

export const meta_apps = pgTable.withRLS("meta_apps", {
	workspace_id: uuid().primaryKey(),
	app_id: text().notNull(),
	name: text().notNull(),
	app_secret: text().notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "meta_apps_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("meta_apps_app_id_check", sql`(app_id <> ''::text)`),]);

export const native_posts = pgTable.withRLS("native_posts", {
	id: text().primaryKey(),
	integration_id: text().notNull(),
	video_id: text().notNull(),
	title: text().default("").notNull(),
	url: text(),
	thumbnail_url: text(),
	published_at: timestamp({ withTimezone: true }).notNull(),
	listed_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	index("native_posts_recent").using("btree", table.integration_id.asc().nullsLast(), table.published_at.desc().nullsFirst()),
	unique("native_posts_integration_id_video_id_key").on(table.integration_id, table.video_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const niches = pgTable.withRLS("niches", {
	id: uuid().defaultRandom().primaryKey(),
	slug: text().notNull(),
	name: text().notNull(),
	voice: text().notNull(),
	status: text().default("active").notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	publish_times: time().array().default([]).notNull(),
	brand_name: text().default("").notNull(),
	default_caption: text().default("").notNull(),
	hashtags: text().default("").notNull(),
	disclosure: text().default("I earn commissions from qualifying purchases.").notNull(),
	approval_required: boolean().default(false).notNull(),
	cloud_pilot_start: date(),
	time_zone: text().default("UTC").notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "niches_workspace_id_fkey"
	}).onDelete("cascade"),
	unique("niches_workspace_id_slug_key").on(table.workspace_id, table.slug),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("niches_cloud_pilot_check", sql`((cloud_pilot_start IS NULL) OR (slug = ANY (ARRAY['beauty'::text, 'pickleball'::text])))`),check("niches_status_check", sql`(status = ANY (ARRAY['active'::text, 'paused'::text]))`),]);

export const post_operations = pgTable.withRLS("post_operations", {
	post_id: text().primaryKey(),
	operation: text().notNull(),
	started_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
});

export const post_tags = pgTable.withRLS("post_tags", {
	post_id: text().notNull(),
	tag_id: uuid().notNull(),
}, (table) => [
	primaryKey({ columns: [table.post_id, table.tag_id], name: "post_tags_pkey"}),
	foreignKey({
		columns: [table.post_id],
		foreignColumns: [posts.id],
		name: "post_tags_post_id_fkey"
	}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
		columns: [table.tag_id],
		foreignColumns: [tags.id],
		name: "post_tags_tag_id_fkey"
	}).onDelete("cascade"),
	index("post_tags_tag").using("btree", table.tag_id.asc().nullsLast()),

	pgPolicy("own_post", { as: "restrictive", for: "insert", to: ["glacier_app"], withCheck: sql`(post_id IN ( SELECT posts.id
   FROM posts))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(tag_id IN ( SELECT tags.id
   FROM tags))` }),
]);

export const posts = pgTable.withRLS("posts", {
	id: text().default(sql`(gen_random_uuid())`).primaryKey(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	account_id: text().notNull(),
	video_id: uuid(),
	state: text().default("draft").notNull(),
	publish_at: timestamp({ withTimezone: true }).notNull(),
	title: text().default("").notNull(),
	caption: text().default("").notNull(),
	visibility: text().default("public").notNull(),
	media_url: text().notNull(),
	upload: jsonb(),
	upload_started_at: timestamp({ withTimezone: true }),
	attempts: integer().default(0).notNull(),
	next_at: timestamp({ withTimezone: true }),
	claim: uuid(),
	claimed_until: timestamp({ withTimezone: true }),
	release_id: text(),
	release_url: text(),
	published_at: timestamp({ withTimezone: true }),
	error: text(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	request_id: uuid(),
	made_with_ai: boolean().default(true).notNull(),
	cover_url: text(),
	cover_ms: integer(),
	created_by: uuid().default(sql`current_member()`),
	needs_approval: boolean().default(false).notNull(),
	options: jsonb().default({}).notNull(),
	first_comment: text().default("").notNull(),
	upload_id: uuid(),
	cover_upload_id: uuid(),
	media_expired: boolean().default(false).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.account_id],
		foreignColumns: [accounts.id],
		name: "posts_account_id_fkey"
	}).onUpdate("cascade").onDelete("cascade"),
	foreignKey({
		columns: [table.created_by],
		foreignColumns: [members.id],
		name: "posts_created_by_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "posts_video_id_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.workspace_id, table.cover_upload_id],
		foreignColumns: [manual_uploads.workspace_id, manual_uploads.id],
		name: "posts_workspace_id_cover_upload_id_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "posts_workspace_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.workspace_id, table.upload_id],
		foreignColumns: [manual_uploads.workspace_id, manual_uploads.id],
		name: "posts_workspace_id_upload_id_fkey"
	}).onDelete("set null"),
	index("posts_account").using("btree", table.account_id.asc().nullsLast(), table.publish_at.desc().nullsFirst()),
	index("posts_cover_upload").using("btree", table.cover_upload_id.asc().nullsLast()).where(sql`(cover_upload_id IS NOT NULL)`),
	index("posts_due").using("btree", table.publish_at.asc().nullsLast()).where(sql`(state = ANY (ARRAY['queued'::text, 'publishing'::text]))`),
	index("posts_release").using("btree", table.account_id.asc().nullsLast(), table.release_id.asc().nullsLast()).where(sql`(release_id IS NOT NULL)`),
	index("posts_upload").using("btree", table.upload_id.asc().nullsLast()).where(sql`(upload_id IS NOT NULL)`),
	uniqueIndex("posts_video_account").using("btree", table.video_id.asc().nullsLast(), table.account_id.asc().nullsLast()).where(sql`(video_id IS NOT NULL)`),
	index("posts_waiting").using("btree", table.workspace_id.asc().nullsLast(), table.state.asc().nullsLast(), table.publish_at.asc().nullsLast()).where(sql`(state = ANY (ARRAY['draft'::text, 'failed'::text]))`),
	index("posts_workspace").using("btree", table.workspace_id.asc().nullsLast(), table.publish_at.asc().nullsLast()),
	unique("posts_request_id_account_id_key").on(table.request_id, table.account_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`((workspace_id = current_workspace()) AND (account_id IN ( SELECT accounts.id
   FROM accounts)) AND ((video_id IS NULL) OR (video_id IN ( SELECT videos.id
   FROM videos))))` }),
check("posts_cover_ms_check", sql`(cover_ms >= 0)`),check("posts_first_comment_check", sql`(length(first_comment) <= 500)`),check("posts_media_url_check", sql`(media_url <> ''::text)`),check("posts_state_check", sql`(state = ANY (ARRAY['draft'::text, 'queued'::text, 'publishing'::text, 'published'::text, 'failed'::text]))`),check("posts_visibility_check", sql`(visibility = ANY (ARRAY['public'::text, 'unlisted'::text, 'private'::text]))`),]);

export const products = pgTable.withRLS("products", {
	id: uuid().defaultRandom().primaryKey(),
	niche_id: uuid().notNull(),
	name: text().notNull(),
	asin: text().notNull(),
	url: text().notNull(),
	category: text().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	affiliate_url: text().default("").notNull(),
}, (table) => [
	foreignKey({
		columns: [table.niche_id],
		foreignColumns: [niches.id],
		name: "products_niche_id_fkey"
	}).onDelete("cascade"),
	unique("products_niche_id_asin_key").on(table.niche_id, table.asin),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(niche_id IN ( SELECT niches.id
   FROM niches))` }),
]);

export const publication_control = pgTable.withRLS("publication_control", {
	paused: boolean().default(false).notNull(),
	comments_paused: boolean().default(false).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).primaryKey(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "publication_control_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
]);

export const publisher_health = pgTable.withRLS("publisher_health", {
	singleton: boolean().default(true).primaryKey(),
	last_seen: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`true` }),
check("publisher_health_singleton_check", sql`singleton`),]);

export const schema_migrations = pgTable.withRLS("schema_migrations", {
	name: text().primaryKey(),
	applied_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
});

export const script_requests = pgTable.withRLS("script_requests", {
	id: uuid().defaultRandom().primaryKey(),
	tip_id: uuid().notNull(),
	brief: text().default("").notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	started_at: timestamp({ withTimezone: true }),
	narration: jsonb(),
	error: text(),
	video_id: uuid(),
}, (table) => [
	foreignKey({
		columns: [table.tip_id],
		foreignColumns: [tips.id],
		name: "script_requests_tip_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.video_id],
		foreignColumns: [videos.id],
		name: "script_requests_video_id_fkey"
	}),
	index("script_requests_pending").using("btree", table.created_at.asc().nullsLast()).where(sql`((narration IS NULL) AND (error IS NULL))`),
	unique("script_requests_video_id_key").on(table.video_id),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`((tip_id IN ( SELECT tips.id
   FROM tips)) AND ((video_id IS NULL) OR (video_id IN ( SELECT videos.id
   FROM videos))))` }),
check("script_requests_brief_check", sql`(length(brief) <= 500)`),check("script_requests_check", sql`((narration IS NULL) OR (error IS NULL))`),check("script_requests_check1", sql`((video_id IS NULL) OR (narration IS NOT NULL))`),]);

export const storage_cleanup = pgTable("storage_cleanup", {
	path: text().primaryKey(),
	workspace_id: uuid().notNull(),
	uploaded_by: uuid(),
	bytes: bigint({ mode: 'number' }).notNull(),
	multipart_id: text(),
	original: text(),
	due: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	attempts: integer().default(0).notNull(),
}, (table) => [
	index("storage_cleanup_due").using("btree", table.due.asc().nullsLast()),
check("storage_cleanup_bytes_check", sql`(bytes >= 0)`),]);

export const storage_library = pgTable("storage_library", {
	path: text().primaryKey(),
	workspace_id: uuid().notNull(),
	bytes: bigint({ mode: 'number' }).notNull(),
}, (table) => [
check("storage_library_bytes_check", sql`(bytes >= 0)`),]);

export const storage_policy = pgTable("storage_policy", {
	singleton: boolean().default(true).primaryKey(),
	capacity: bigint({ mode: 'number' }).default(9000000000).notNull(),
	unmanaged: bigint({ mode: 'number' }).default(0).notNull(),
	bucket: text(),
	audited_at: timestamp({ withTimezone: true }),
	installed_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	maintenance_at: timestamp({ withTimezone: true }),
	maintenance_ok: boolean(),
}, (table) => [
check("storage_policy_capacity_check", sql`(capacity >= 0)`),check("storage_policy_singleton_check", sql`singleton`),check("storage_policy_unmanaged_check", sql`(unmanaged >= 0)`),]);

export const tags = pgTable.withRLS("tags", {
	id: uuid().defaultRandom().primaryKey(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	name: text().notNull(),
	color: integer().default(1).notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "tags_workspace_id_fkey"
	}).onDelete("cascade"),
	uniqueIndex("tags_name").using("btree", table.workspace_id.asc().nullsLast(), sql`lower(name)`),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("tags_color_check", sql`((color >= 1) AND (color <= 6))`),check("tags_name_check", sql`((name = btrim(name)) AND ((length(name) >= 1) AND (length(name) <= 40)))`),]);

export const tip_products = pgTable.withRLS("tip_products", {
	tip_id: uuid().notNull(),
	product_id: uuid().notNull(),
}, (table) => [
	primaryKey({ columns: [table.tip_id, table.product_id], name: "tip_products_pkey"}),
	foreignKey({
		columns: [table.product_id],
		foreignColumns: [products.id],
		name: "tip_products_product_id_fkey"
	}).onDelete("cascade"),
	foreignKey({
		columns: [table.tip_id],
		foreignColumns: [tips.id],
		name: "tip_products_tip_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(tip_id IN ( SELECT tips.id
   FROM tips))` }),
]);

export const tips = pgTable.withRLS("tips", {
	id: uuid().defaultRandom().primaryKey(),
	niche_id: uuid().notNull(),
	slug: text().notNull(),
	mistake: text().notNull(),
	fix: text().notNull(),
	why: text().notNull(),
	source_url: text().notNull(),
	visuals: text().array().default([]).notNull(),
	status: text().default("draft").notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.niche_id],
		foreignColumns: [niches.id],
		name: "tips_niche_id_fkey"
	}).onDelete("cascade"),
	unique("tips_niche_id_slug_key").on(table.niche_id, table.slug),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(niche_id IN ( SELECT niches.id
   FROM niches))` }),
check("tips_status_check", sql`(status = ANY (ARRAY['draft'::text, 'approved'::text, 'retired'::text]))`),]);

export const upload_chunks = pgTable.withRLS("upload_chunks", {
	upload_id: uuid().notNull(),
	seq: integer().notNull(),
	data: customType({ dataType: () => 'bytea' })().notNull(),
}, (table) => [
	primaryKey({ columns: [table.upload_id, table.seq], name: "upload_chunks_pkey"}),
	foreignKey({
		columns: [table.upload_id],
		foreignColumns: [upload_staging.id],
		name: "upload_chunks_upload_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(upload_id IN ( SELECT upload_staging.id
   FROM upload_staging))` }),
check("upload_chunks_seq_check", sql`(seq >= 0)`),]);

export const upload_staging = pgTable.withRLS("upload_staging", {
	id: uuid().defaultRandom().primaryKey(),
	name: text().notNull(),
	size: bigint({ mode: 'number' }).notNull(),
	received: bigint({ mode: 'number' }).default(0).notNull(),
	next_seq: integer().default(0).notNull(),
	finishing_at: timestamp({ withTimezone: true }),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	workspace_id: uuid().default(sql`current_workspace()`).notNull(),
	multipart_id: text(),
	object_key: text(),
	uploaded_by: uuid(),
	reserved_still: integer().default(0).notNull(),
	target_path: text(),
	preview_path: text(),
	writing: boolean().default(false).notNull(),
}, (table) => [
	foreignKey({
		columns: [table.uploaded_by],
		foreignColumns: [members.id],
		name: "upload_staging_uploaded_by_fkey"
	}).onDelete("set null"),
	foreignKey({
		columns: [table.workspace_id],
		foreignColumns: [workspaces.id],
		name: "upload_staging_workspace_id_fkey"
	}).onDelete("cascade"),

	pgPolicy("own_upload", { as: "restrictive", to: ["glacier_app"], using: sql`(NOT (uploaded_by IS DISTINCT FROM current_member()))` }),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(workspace_id = current_workspace())` }),
check("multipart_pair", sql`((multipart_id IS NULL) = (object_key IS NULL))`),check("upload_staging_check", sql`(received <= size)`),check("upload_staging_name_check", sql`((length(name) >= 5) AND (length(name) <= 100))`),check("upload_staging_reserved_still_check", sql`((reserved_still >= 0) AND (reserved_still <= 262144))`),check("upload_staging_size_check", sql`(size > 0)`),]);

export const videos = pgTable.withRLS("videos", {
	id: uuid().defaultRandom().primaryKey(),
	tip_id: uuid().notNull(),
	status: text().notNull(),
	artifact_dir: text(),
	post_ids: text().array().default([]).notNull(),
	error: text(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	updated_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	script: jsonb(),
	stage: text(),
	progress: integer(),
	stages: jsonb().default([]).notNull(),
	duration_seconds: doublePrecision(),
	preview_url: text(),
	rendered_at: timestamp({ withTimezone: true }),
	pipeline_niche_id: uuid(),
	scheduled_at: timestamp({ withTimezone: true }),
	qa_passed_at: timestamp({ withTimezone: true }),
	submission_started_at: timestamp({ withTimezone: true }),
	distribution_lease: uuid(),
	distribution_lease_until: timestamp({ withTimezone: true }),
	narration: jsonb(),
	preview_requested_at: timestamp({ withTimezone: true }),
	preview_error: text(),
	thumbnail_url: text(),
}, (table) => [
	foreignKey({
		columns: [table.pipeline_niche_id],
		foreignColumns: [niches.id],
		name: "videos_pipeline_niche_id_fkey"
	}),
	foreignKey({
		columns: [table.tip_id],
		foreignColumns: [tips.id],
		name: "videos_tip_id_fkey"
	}),
	uniqueIndex("videos_pipeline_slot_key").using("btree", table.pipeline_niche_id.asc().nullsLast(), table.scheduled_at.asc().nullsLast()),
	uniqueIndex("videos_pipeline_tip_key").using("btree", table.tip_id.asc().nullsLast()).where(sql`(pipeline_niche_id IS NOT NULL)`),
	index("videos_preview_pending").using("btree", table.preview_requested_at.asc().nullsLast()).where(sql`(preview_requested_at IS NOT NULL)`),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(tip_id IN ( SELECT tips.id
   FROM tips))` }),
check("videos_pipeline_slot_check", sql`((pipeline_niche_id IS NULL) OR (scheduled_at IS NOT NULL))`),check("videos_progress_check", sql`((progress >= 0) AND (progress <= 100))`),check("videos_status_check", sql`(status = ANY (ARRAY['generating'::text, 'rendered'::text, 'drafted'::text, 'scheduled'::text, 'published'::text, 'failed'::text]))`),]);

export const workspaces = pgTable.withRLS("workspaces", {
	id: uuid().defaultRandom().primaryKey(),
	name: text().notNull(),
	created_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	email: text(),
	studio: boolean().default(false).notNull(),
	joined_at: timestamp({ withTimezone: true }),
	ai_budget: numeric({ mode: 'number' }).default(3).notNull(),
	storage_limit: bigint({ mode: 'number' }).default(1000000000).notNull(),
	time_zone: text().default("America/New_York").notNull(),
	plan: text().default("beta").notNull(),
	stripe_customer: text(),
	stripe_subscription: text(),
}, (table) => [
	uniqueIndex("workspaces_studio").using("btree", table.studio.asc().nullsLast()).where(sql`studio`),
	unique("workspaces_email_key").on(table.email),	unique("workspaces_stripe_customer_key").on(table.stripe_customer),	unique("workspaces_stripe_subscription_key").on(table.stripe_subscription),
	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(id = current_workspace())` }),
check("workspaces_ai_budget_check", sql`(ai_budget >= (0)::numeric)`),check("workspaces_email_check", sql`(email = lower(email))`),check("workspaces_plan_check", sql`(plan = ANY (ARRAY['beta'::text, 'free'::text, 'creator'::text, 'team'::text]))`),check("workspaces_storage_limit_check", sql`(storage_limit >= 0)`),]);

export const youtube_daily = pgTable.withRLS("youtube_daily", {
	integration_id: text().notNull(),
	day: date().notNull(),
	views: bigint({ mode: 'number' }).notNull(),
	shorts_engaged: bigint({ mode: 'number' }).notNull(),
	watch_minutes: bigint({ mode: 'number' }).notNull(),
	average_seconds: integer().notNull(),
	likes: bigint({ mode: 'number' }).notNull(),
	comments: bigint({ mode: 'number' }).notNull(),
	shares: bigint({ mode: 'number' }).notNull(),
	subscribers_gained: bigint({ mode: 'number' }).notNull(),
	subscribers_lost: bigint({ mode: 'number' }).notNull(),
	synced_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
}, (table) => [
	primaryKey({ columns: [table.integration_id, table.day], name: "youtube_daily_pkey"}),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);

export const youtube_videos = pgTable.withRLS("youtube_videos", {
	post_id: text().primaryKey(),
	integration_id: text().notNull(),
	video_id: text().notNull(),
	published_at: timestamp({ withTimezone: true }).notNull(),
	checked_at: timestamp({ withTimezone: true }).default(sql`now()`).notNull(),
	views: bigint({ mode: 'number' }),
	likes: bigint({ mode: 'number' }),
	comments: bigint({ mode: 'number' }),
	shares: bigint({ mode: 'number' }),
	saves: bigint({ mode: 'number' }),
	reach: bigint({ mode: 'number' }),
	follows: bigint({ mode: 'number' }),
	watch_seconds: bigint({ mode: 'number' }),
	average_seconds: real(),
	average_percent: real(),
	skip_percent: real(),
	retention: real().array(),
	details_at: timestamp({ withTimezone: true }),
	gone: boolean().default(false).notNull(),
}, (table) => [
	index("youtube_videos_account").using("btree", table.integration_id.asc().nullsLast(), table.published_at.desc().nullsFirst()),

	pgPolicy("workspace", { to: ["glacier_app"], using: sql`(integration_id IN ( SELECT accounts.id
   FROM accounts))` }),
]);
export const media_assets = pgView("media_assets", {	source: text(),
	id: uuid(),
	workspace_id: uuid(),
	kind: text(),
	object_key: text(),
	path: text(),
	still_url: text(),
	bytes: bigint({ mode: 'number' }),
	duration_seconds: doublePrecision(),
	created_at: timestamp({ withTimezone: true }),
}).with({"securityInvoker":true}).as(sql`SELECT 'upload'::text AS source, manual_uploads.id, manual_uploads.workspace_id, manual_uploads.kind, manual_uploads.media_id AS object_key, manual_uploads.path, manual_uploads.still_url, manual_uploads.size AS bytes, NULL::double precision AS duration_seconds, manual_uploads.created_at FROM manual_uploads UNION ALL SELECT 'library'::text AS source, v.id, n.workspace_id, 'video'::text AS kind, "substring"(v.preview_url, '[^/]+$'::text) AS object_key, v.preview_url AS path, v.thumbnail_url AS still_url, NULL::bigint AS bytes, v.duration_seconds, v.created_at FROM videos v JOIN tips t ON v.tip_id = t.id JOIN niches n ON n.id = t.niche_id`);

export const retained_stills = pgView("retained_stills", {	path: text(),
	still: text(),
}).as(sql`SELECT original AS path, path AS still FROM storage_cleanup WHERE workspace_id = current_workspace() AND original IS NOT NULL AND due > now()`);

export const storage_usage = pgView("storage_usage", {	workspace_id: uuid(),
	uploaded_by: uuid(),
	bytes: bigint({ mode: 'number' }),
	pending: boolean(),
}).as(sql`SELECT manual_uploads.workspace_id, manual_uploads.uploaded_by, COALESCE(manual_uploads.size, 0::bigint) AS bytes, false AS pending FROM manual_uploads UNION ALL SELECT upload_staging.workspace_id, upload_staging.uploaded_by, upload_staging.size + upload_staging.reserved_still AS bytes, true AS pending FROM upload_staging UNION ALL SELECT storage_cleanup.workspace_id, storage_cleanup.uploaded_by, storage_cleanup.bytes, false AS pending FROM storage_cleanup UNION ALL SELECT storage_library.workspace_id, NULL::uuid AS uploaded_by, storage_library.bytes, false AS pending FROM storage_library`);