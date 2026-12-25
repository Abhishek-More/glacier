-- Separates customers. The dashboard runs every request as glacier_app with app.workspace set (within() in @glacier/accounts), and
-- the policies below then hide every other workspace's rows, even from a query that forgets to ask. Services that work for
-- everyone, such as the publisher, connect as the owner, which policies don't apply to.
-- A new table is closed to the dashboard until it gets a policy and a grant here.

alter table workspaces
  -- The one Google account that signs in to it, in lower case. Null until the admin's first sign-in.
  -- ponytail: one person per workspace. Move this to a members table when teams need it.
  add column email text unique check (email = lower(email)),
  -- The operator's own: makes videos and sees what running Glacier costs.
  add column studio boolean not null default false;
update workspaces set studio = true where id = (select id from workspaces order by created_at, id limit 1);
create unique index workspaces_studio on workspaces (studio) where studio;

create function current_workspace() returns uuid language sql stable as
  $$ select nullif(current_setting('app.workspace', true), '')::uuid $$;

do $$
declare
  t text;
begin
  foreach t in array array['niches', 'publication_control', 'alert_settings', 'alert_sends', 'chats', 'chat_changes', 'chat_spend',
    'mcp_connections', 'manual_uploads', 'upload_staging']
  loop
    execute format('alter table %I add column workspace_id uuid references workspaces on delete cascade', t);
    execute format('update %I set workspace_id = (select id from workspaces where studio)', t);
    execute format('alter table %I alter column workspace_id set not null, alter column workspace_id set default current_workspace()', t);
  end loop;
end
$$;
alter table accounts alter column workspace_id set default current_workspace();
alter table posts alter column workspace_id set default current_workspace();
create index posts_workspace on posts (workspace_id, publish_at);

alter table niches drop constraint niches_slug_key, add unique (workspace_id, slug);
alter table publication_control drop column singleton, add primary key (workspace_id);
alter table alert_settings drop column singleton, add primary key (workspace_id);
alter table alert_sends drop constraint alert_sends_pkey, add primary key (workspace_id, key);
alter table chat_spend drop constraint chat_spend_pkey, add primary key (workspace_id, month);

-- Two workspaces can connect the same account, but only one may answer its comments, or viewers would get two replies.
alter table comment_settings drop constraint comment_settings_account_id_key;
create unique index comment_settings_active on comment_settings (account_id) where mode <> 'off';

-- Pausing updates this row, so a workspace without one could never be paused.
create function add_publication_control() returns trigger language plpgsql as
  $$ begin insert into public.publication_control (workspace_id) values (new.id); return null; end $$;
create trigger publication_control after insert on workspaces for each row execute function add_publication_control();

do $$
declare
  rule record;
  service text;
begin
  if not exists (select from pg_roles where rolname = 'glacier_app') then
    create role glacier_app nologin;
  end if;
  execute format('grant glacier_app to %I with inherit false, set true', current_user);

  for rule in select * from (values
    -- What belongs to a workspace directly.
    ('workspaces', 'select', 'id = current_workspace()'),
    ('niches', 'select, update', 'workspace_id = current_workspace()'),
    ('publication_control', 'select, update', 'workspace_id = current_workspace()'),
    ('alert_settings', 'select, insert, update', 'workspace_id = current_workspace()'),
    ('alert_sends', 'select, insert, delete', 'workspace_id = current_workspace()'),
    ('chats', 'select, insert, update', 'workspace_id = current_workspace()'),
    ('chat_changes', 'select, insert, update', 'workspace_id = current_workspace() and (chat_id is null or chat_id in (select id from chats))'),
    ('chat_spend', 'select, insert, update', 'workspace_id = current_workspace()'),
    ('mcp_connections', 'select, insert, delete', 'workspace_id = current_workspace()'),
    ('manual_uploads', 'select, insert', 'workspace_id = current_workspace()'),
    ('upload_staging', 'select, insert, update, delete', 'workspace_id = current_workspace()'),
    -- The sealed tokens can be cleared but not read. saveAccount() stores new ones as the owner.
    ('accounts', 'select (id, workspace_id, platform, external_id, name, username, picture, disabled, reconnect, imported_at, created_at,
      updated_at, disconnected_at, followers, followers_at), update', 'workspace_id = current_workspace()'),
    ('posts', 'select, insert, update, delete', 'workspace_id = current_workspace() and account_id in (select id from accounts)
      and (video_id is null or video_id in (select id from videos))'),
    -- What belongs to one of those. The inner query is filtered by its own table's policy.
    ('channels', 'select, insert, update, delete', 'niche_id in (select id from niches)'),
    ('tips', 'select', 'niche_id in (select id from niches)'),
    ('products', 'select', 'niche_id in (select id from niches)'),
    ('tip_products', 'select', 'tip_id in (select id from tips)'),
    ('videos', 'select, insert, update', 'tip_id in (select id from tips)'),
    ('script_requests', 'select, insert, update', 'tip_id in (select id from tips) and (video_id is null or video_id in (select id from videos))'),
    ('comment_settings', 'select, update', 'channel_id in (select id from channels)'),
    ('comment_templates', 'select, insert, update', 'niche_id in (select id from niches) and (video_id is null or video_id in (select id from videos))'),
    ('comments', 'select, update', 'channel_id in (select id from channels)'),
    ('deliveries', 'select', 'video_id in (select id from videos)'),
    ('upload_chunks', 'select, insert', 'upload_id in (select id from upload_staging)'),
    ('youtube_daily', 'select', 'integration_id in (select id from accounts)'),
    ('youtube_videos', 'select', 'integration_id in (select id from accounts)'),
    ('facebook_daily', 'select', 'integration_id in (select id from accounts)'),
    ('facebook_videos', 'select', 'integration_id in (select id from accounts)'),
    ('instagram_daily', 'select', 'integration_id in (select id from accounts)'),
    ('instagram_videos', 'select', 'integration_id in (select id from accounts)'),
    -- The operator's bills, and whether the shared services are running.
    ('cost_reports', 'select', 'exists (select from workspaces where studio)'),
    ('cost_receipts', 'select', 'exists (select from workspaces where studio)'),
    ('generator_health', 'select', 'true'),
    ('publisher_health', 'select', 'true'),
    -- Nothing in the dashboard uses these.
    ('generation_usage', null, null),
    ('post_operations', null, null),
    ('schema_migrations', null, null)
  ) rules (name, privileges, condition)
  loop
    execute format('alter table %I enable row level security', rule.name);
    if rule.privileges is not null then
      execute format('grant %s on %I to glacier_app', rule.privileges, rule.name);
      execute format('create policy workspace on %I to glacier_app using (%s)', rule.name, rule.condition);
    end if;
    -- The hosted pipeline and analytics logins work for every workspace, within their own grants.
    foreach service in array array['glacier_glow', 'glacier_youtube'] loop
      if exists (select from pg_roles where rolname = service) then
        execute format('create policy %I on %I to %I using (true)', service, rule.name, service);
      end if;
    end loop;
  end loop;

  -- The pipeline locks this row while it hands a video over, which needs update on some column. It had the one dropped above.
  if exists (select from pg_roles where rolname = 'glacier_glow') then
    grant update (workspace_id) on publication_control to glacier_glow;
  end if;

  -- Only an account of the same workspace can be given to a brand. Kept apart from reading, so a route whose account is gone can be removed.
  create policy own_account on channels as restrictive for insert to glacier_app with check (postiz_integration_id in (select id from accounts));
end
$$;
