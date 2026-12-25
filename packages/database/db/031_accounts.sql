-- Whoever owns a set of connected accounts. There is one for now.
create table workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
insert into workspaces (name) values ('Glacier');

-- Connected social accounts. Tokens are sealed by @glacier/accounts, so a copy of this table alone can't post anything.
create table accounts (
  -- Equals channels.postiz_integration_id for accounts copied from Postiz.
  id text primary key default gen_random_uuid()::text,
  workspace_id uuid not null references workspaces,
  platform text not null check (platform in ('youtube', 'facebook', 'instagram')),
  -- YouTube channel id (UC...), Facebook Page id or Instagram account id.
  external_id text not null check (external_id <> ''),
  name text not null,
  username text not null default '',
  picture text not null default '',
  access_token text,
  -- Null means the token does not expire.
  access_expires_at timestamptz,
  refresh_token text,
  disabled boolean not null default false,
  -- The platform ended the sign-in, so someone has to connect the account again.
  reconnect boolean not null default false,
  -- When it was first copied from Postiz. Null once someone signed in through Glacier, and the import then leaves its tokens alone.
  imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, platform, external_id)
);

-- The hosted analytics job has its own restricted login. It reads accounts and saves the YouTube tokens it renews.
do $$
begin
  if exists (select from pg_roles where rolname = 'glacier_youtube') then
    grant select on accounts to glacier_youtube;
    grant update (access_token, access_expires_at, reconnect, updated_at) on accounts to glacier_youtube;
  end if;
end
$$;
