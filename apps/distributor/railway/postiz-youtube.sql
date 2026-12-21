-- Run on Postiz with psql -v org=... as owner, then set the login with \password glacier_youtube.
\set ON_ERROR_STOP on
begin;
select 'create role glacier_youtube login connection limit 2'
  where not exists (select from pg_roles where rolname = 'glacier_youtube') \gexec
create schema if not exists glacier_youtube;
revoke all on schema glacier_youtube from public;
-- Postiz renews YouTube grants on demand. Permit an ephemeral exchange only
-- when the current access token is missing or about to expire.
create or replace view glacier_youtube.connections with (security_barrier = true) as
  select id, "internalId" as channel_id,
    case when "tokenExpiration" > timezone('UTC', now()) + interval '2 minutes' and token not like 'enc:%' then token end as token,
    case when ("tokenExpiration" is null or "tokenExpiration" <= timezone('UTC', now()) + interval '2 minutes')
      and "refreshToken" not like 'enc:%' then "refreshToken" end as renewal
  from public."Integration"
  where "organizationId" = :'org' and "providerIdentifier" = 'youtube'
    and "deletedAt" is null and not disabled and not "inBetweenSteps" and not "refreshNeeded";
create or replace view glacier_youtube.published with (security_barrier = true) as
  select p.id as post_id, p."integrationId" as integration_id, p."releaseId" as video_id,
    coalesce(p."publishedAt", p."publishDate") at time zone 'UTC' as published_at
  from public."Post" p join glacier_youtube.connections c on c.id = p."integrationId"
  where p."organizationId" = :'org' and p.state = 'PUBLISHED' and p."deletedAt" is null
    and p."parentPostId" is null and p."releaseId" ~ '^[a-zA-Z0-9_-]{11}$';
-- Only Page access tokens; never expose the Facebook user grant.
create or replace view glacier_youtube.facebook_pages with (security_barrier = true) as
  select id, "internalId" as page_id,
    case when ("tokenExpiration" is null or "tokenExpiration" > timezone('UTC', now()))
      and token not like 'enc:%' then token end as token
  from public."Integration"
  where "organizationId" = :'org' and "providerIdentifier" = 'facebook'
    and "deletedAt" is null and not disabled and not "inBetweenSteps" and not "refreshNeeded";
create or replace view glacier_youtube.facebook_published with (security_barrier = true) as
  select p.id as post_id, p."integrationId" as integration_id, p."releaseId" as video_id,
    coalesce(p."publishedAt", p."publishDate") at time zone 'UTC' as published_at
  from public."Post" p join glacier_youtube.facebook_pages c on c.id = p."integrationId"
  where p."organizationId" = :'org' and p.state = 'PUBLISHED' and p."deletedAt" is null
    and p."parentPostId" is null and p."releaseId" ~ '^[0-9]+$'
    and p."releaseURL" ~ '/reel/|/videos/|/watch/';
revoke all on glacier_youtube.facebook_pages, glacier_youtube.facebook_published from public;
grant select on glacier_youtube.facebook_pages, glacier_youtube.facebook_published to glacier_youtube;
revoke all on glacier_youtube.connections, glacier_youtube.published from public;
grant usage on schema glacier_youtube to glacier_youtube;
grant select on glacier_youtube.connections, glacier_youtube.published to glacier_youtube;
commit;
