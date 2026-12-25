-- A customer's own Meta app, which signs their Facebook and Instagram accounts in. Meta lets an app work for its owner without
-- business verification or review. The operator's app stays in the environment.
create table meta_apps (
  workspace_id uuid primary key references workspaces on delete cascade,
  app_id text not null check (app_id <> ''),
  -- As Meta shows it, so people can tell which app they saved.
  name text not null,
  -- Sealed by @glacier/accounts.
  app_secret text not null,
  updated_at timestamptz not null default now()
);

-- The dashboard can show and remove the app, but not read its secret. saveMetaApp() stores it as the owner.
alter table meta_apps enable row level security;
create policy workspace on meta_apps to glacier_app using (workspace_id = current_workspace());
grant select (workspace_id, app_id, name, updated_at), delete on meta_apps to glacier_app;

-- A sign-in only works with the app that made it, and customers no longer use the operator's.
update accounts set reconnect = true, updated_at = now()
  where platform in ('facebook', 'instagram') and workspace_id not in (select id from workspaces where studio);
