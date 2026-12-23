-- Run as the Postiz database owner with psql -v org=... -v integrations=id1,id2 ... or integrations='*' for all.
-- No password in this file. Set it separately with \password glacier_comments.
\set ON_ERROR_STOP on
begin;
select 'create role glacier_comments login connection limit 4'
  where not exists (select from pg_roles where rolname = 'glacier_comments') \gexec
create schema if not exists glacier_comments;
revoke all on schema glacier_comments from public;

-- Expose only explicitly included connections, never a user login or unrelated workspace.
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
commit;
