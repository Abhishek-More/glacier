-- More than one person per workspace, and each workspace's own time zone.

-- Posting times are shown and saved in this zone.
alter table workspaces add column time_zone text not null default 'America/New_York';
grant update (time_zone) on workspaces to glacier_app;

create table members (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null default current_workspace() references workspaces on delete cascade,
  -- ponytail: an address belongs to one workspace, so signing in never has to ask which. Allow more once an agency needs it.
  email text not null unique check (email = lower(email)),
  -- viewer reads. contributor also writes drafts, which wait for approval. editor runs posts, comments and brands.
  -- owner also connects channels and manages people.
  role text not null check (role in ('owner', 'editor', 'contributor', 'viewer')),
  invited_at timestamptz not null default now(),
  -- First sign-in.
  joined_at timestamptz
);
create unique index members_owner on members (workspace_id) where role = 'owner';
insert into members (workspace_id, email, role, invited_at, joined_at)
  select id, email, 'owner', created_at, case when studio then now() else joined_at end from workspaces where email is not null;

-- workspaces.email names the owner. A new address gets a new row, which ends the old one's sessions and connected apps.
-- Chats stay with the owner, along with ones from before there was an owner.
create function set_owner() returns trigger language plpgsql as $$
declare
  owner uuid;
begin
  if new.email is null then return null; end if;
  update public.chats c set member_id = null from public.members m where m.id = c.member_id and m.workspace_id = new.id and m.role = 'owner';
  delete from public.members where workspace_id = new.id and role = 'owner';
  insert into public.members (workspace_id, email, role) values (new.id, new.email, 'owner') returning id into owner;
  update public.chats set member_id = owner where workspace_id = new.id and member_id is null;
  update public.mcp_connections set member_id = owner where workspace_id = new.id and member_id is null;
  return null;
end $$;
create trigger owner_added after insert on workspaces for each row execute function set_owner();
create trigger owner_changed after update of email on workspaces for each row when (old.email is distinct from new.email) execute function set_owner();

-- The person asking, set beside app.workspace. Null for the timer and for local development without sign-in.
create function current_member() returns uuid language sql stable as
  $$ select nullif(current_setting('app.member', true), '')::uuid $$;

alter table members enable row level security;
create policy workspace on members to glacier_app using (workspace_id = current_workspace());
-- The owner's row only changes with the workspace. These narrow the policy above.
create policy keep_owner on members as restrictive for update to glacier_app using (role <> 'owner') with check (role <> 'owner');
create policy keep_owner_row on members as restrictive for delete to glacier_app using (role <> 'owner');
create policy one_owner on members as restrictive for insert to glacier_app with check (role <> 'owner');
grant select, insert, delete, update (role) on members to glacier_app;

alter table posts
  add column created_by uuid default current_member() references members on delete set null,
  -- A contributor's draft. Someone who may publish has to approve it.
  add column needs_approval boolean not null default false;

-- Chats and connected apps are personal. Ones from before belong to the owner.
alter table chats add column member_id uuid default current_member() references members on delete cascade;
update chats c set member_id = m.id from members m where m.workspace_id = c.workspace_id and m.role = 'owner';
create policy own on chats as restrictive to glacier_app using (member_id is not distinct from current_member());

alter table mcp_connections add column member_id uuid default current_member() references members on delete cascade;
update mcp_connections c set member_id = m.id from members m where m.workspace_id = c.workspace_id and m.role = 'owner';
create policy own on mcp_connections as restrictive to glacier_app using (member_id is not distinct from current_member());

-- So is a change prepared for a connected app. One in a chat goes by its chat.
alter table chat_changes add column member_id uuid default current_member() references members on delete cascade;
create policy own on chat_changes as restrictive to glacier_app using (chat_id is not null or member_id is not distinct from current_member());

create or replace view demo.posts as
  select id, integration_id as account_id, demo.id('video:' || slug) as video_id, publish_at,
    case state when 'QUEUE' then 'queued' when 'ERROR' then 'failed' else lower(state) end as state, true as made_with_ai,
    null::text as cover_url, null::int as cover_ms, null::uuid as created_by, false as needs_approval,
    case when state = 'PUBLISHED' then id end as release_id
  from demo.calendar_posts;
