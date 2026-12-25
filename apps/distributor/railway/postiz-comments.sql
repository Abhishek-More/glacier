-- Run as the Postiz database owner with psql -v org=... -v integrations=id1,id2 ... or integrations='*' for all.
-- No password in this file. Set it separately with \password glacier_comments.
\set ON_ERROR_STOP on
begin;
select 'create role glacier_comments login connection limit 4'
  where not exists (select from pg_roles where rolname = 'glacier_comments') \gexec
create schema if not exists glacier_comments;
revoke all on schema glacier_comments from public;

-- Both views expose only explicitly included connections, never a user login or unrelated workspace.
-- `connections` serves comments services deployed before Glacier kept its own accounts.
-- Postiz v2.30.0 renews YouTube grants on demand. Permit an ephemeral exchange only
-- when the current access token is about to expire.
create or replace view glacier_comments.connections with (security_barrier = true) as
  select id, "providerIdentifier" as platform, "internalId" as account_id,
    case when ("tokenExpiration" is null or "tokenExpiration" > timezone('UTC', clock_timestamp()) + interval '2 minutes')
      and token <> '' and token not like 'enc:%' then token end as token,
    case when "providerIdentifier" = 'youtube' and "tokenExpiration" <= timezone('UTC', clock_timestamp()) + interval '2 minutes'
      and "refreshToken" <> '' and "refreshToken" not like 'enc:%' then "refreshToken" end as renewal
  from public."Integration"
  where "organizationId" = :'org' and (:'integrations' = '*' or id = any(string_to_array(:'integrations', ',')))
    and "providerIdentifier" in ('facebook','instagram','youtube')
    and "deletedAt" is null and not disabled and not "inBetweenSteps" and not "refreshNeeded"
    and "internalId" <> '';
revoke all on glacier_comments.connections from public;
grant usage on schema glacier_comments to glacier_comments;
grant select on glacier_comments.connections to glacier_comments;

-- Hands over the lasting sign-ins on purpose, so Glacier can take over from Postiz: import-accounts.mjs
-- copies them into Glacier, encrypted. Disabled and signed-out accounts are included so their state carries
-- over too. This view goes away with Postiz.
create or replace view glacier_comments.accounts with (security_barrier = true) as
  select id, "providerIdentifier" as platform, "internalId" as external_id, name,
    coalesce(profile, '') as username, coalesce(picture, '') as picture,
    case when s.value not like 'enc:%' then nullif(s.value, '') end as secret,
    disabled, "refreshNeeded" as reconnect
  from public."Integration"
    cross join lateral (select case when "providerIdentifier" = 'youtube' then "refreshToken" else token end as value) s
  where "organizationId" = :'org' and (:'integrations' = '*' or id = any(string_to_array(:'integrations', ',')))
    and "providerIdentifier" in ('facebook','instagram','youtube')
    and "deletedAt" is null and not "inBetweenSteps"
    and "internalId" <> '';
revoke all on glacier_comments.accounts from public;
grant select on glacier_comments.accounts to glacier_comments;

-- For import-posts.mjs, once: every post, so the calendar, history and queue move over. Includes accounts Glacier can't
-- take over, so it can say which posts are left behind.
create or replace view glacier_comments.posts with (security_barrier = true) as
  select p.id, p."integrationId" as account_id, p.state::text as state, p."publishDate" at time zone 'UTC' as publish_at,
    p."publishedAt" at time zone 'UTC' as published_at, p.content, p.settings, p.image, p."releaseId" as release_id,
    p."releaseURL" as release_url, p.error, coalesce(p."intervalInDays", 0) > 0 as repeats, i."providerIdentifier" as platform
  from public."Post" p join public."Integration" i on i.id = p."integrationId"
  where p."organizationId" = :'org' and (:'integrations' = '*' or i.id = any(string_to_array(:'integrations', ','))) and i."deletedAt" is null and p."deletedAt" is null and p."parentPostId" is null;
revoke all on glacier_comments.posts from public;
grant select on glacier_comments.posts to glacier_comments;
commit;
