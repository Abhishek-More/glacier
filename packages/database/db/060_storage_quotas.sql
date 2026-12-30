-- Decimal bytes. Preserve operator overrides and charge pre-attribution uploads to the owner.
alter table workspaces alter column storage_limit set default 1000000000;
update workspaces set storage_limit = case when studio then 3000000000 else 1000000000 end
  where storage_limit = 2147483648;
alter table members add column storage_limit bigint check (storage_limit >= 0);
alter table manual_uploads add column uploaded_by uuid references members on delete set null,
  add column still_bytes integer not null default 0 check (still_bytes >= 0);
alter table upload_staging add column uploaded_by uuid references members on delete set null,
  add column reserved_still integer not null default 0 check (reserved_still between 0 and 262144),
  add column target_path text, add column preview_path text, add column writing boolean not null default false;
alter table posts add column media_expired boolean not null default false;

-- No direct tenant access. Only the operator can change the budget. A single short lock
-- serializes admissions across workspaces. No lock is held while sending file bytes.
create table storage_policy (
  singleton boolean primary key default true check(singleton),
  capacity bigint not null default 9000000000 check (capacity >= 0),
  unmanaged bigint not null default 0 check (unmanaged >= 0),
  bucket text, audited_at timestamptz,
  installed_at timestamptz not null default now()
);
insert into storage_policy default values;
-- Survives workspace removal. Failed deletions stay charged until storage confirms.
create table storage_cleanup (
  path text primary key, workspace_id uuid not null, uploaded_by uuid,
  bytes bigint not null check (bytes >= 0), multipart_id text,
  original text, due timestamptz not null default now(), attempts integer not null default 0
);
create index storage_cleanup_due on storage_cleanup(due);
-- Library files have no per-member attribution. Reconcile them to the owning workspace.
create table storage_library (
  path text primary key, workspace_id uuid not null, bytes bigint not null check(bytes >= 0)
);
create view storage_usage as
  select workspace_id, uploaded_by, coalesce(size,0) as bytes, false as pending from manual_uploads
  union all select workspace_id, uploaded_by, size + reserved_still, true from upload_staging
  union all select workspace_id, uploaded_by, bytes, false from storage_cleanup
  union all select workspace_id, null::uuid, bytes, false from storage_library;
create view retained_stills as select original as path, path as still from storage_cleanup
  where workspace_id = current_workspace() and original is not null and due > now();
grant select on retained_stills to glacier_app;

-- Do not let teammates append to, complete or cancel another member's reservation.
create policy own_upload on upload_staging as restrictive to glacier_app
  using (uploaded_by is not distinct from current_member());
-- Only the reservation function can start a transfer.
revoke insert on upload_staging from glacier_app;

create function reserve_upload(filename text, amount bigint, dest text, preview text, bucket_name text)
returns table(id uuid, problem text) language plpgsql security definer set search_path = pg_catalog, public, pg_temp as $$
declare
  ws uuid := current_workspace(); actor uuid := current_member(); policy storage_policy;
  w workspaces; m members; total bigint; used bigint; personal bigint; staged bigint;
  member_cap bigint; room bigint; extra int := 0;
begin
  if ws is null or amount is null or amount < 1 or amount > 268435456 or dest is null then
    raise exception 'Invalid reservation';
  end if;
  select * into strict policy from storage_policy where singleton for update;
  select * into strict w from workspaces where workspaces.id = ws;
  if actor is not null then
    select * into strict m from members where members.id = actor and workspace_id = ws;
    if m.role = 'viewer' then raise exception 'Write access required'; end if;
  elsif not w.studio then raise exception 'Missing member';
  end if;
  member_cap := coalesce(m.storage_limit, case when w.studio and (actor is null or m.role = 'owner')
    then 3000000000 else 500000000 end);
  select coalesce(sum(bytes),0), coalesce(sum(bytes) filter(where workspace_id=ws),0),
    coalesce(sum(bytes) filter(where workspace_id=ws and (uploaded_by is not distinct from actor or
      (uploaded_by is null and m.role='owner'))),0),
    coalesce(sum(bytes) filter(where workspace_id=ws and pending),0)
    into total,used,personal,staged from storage_usage;
  room := least(policy.capacity - policy.unmanaged - total, w.storage_limit - used, member_cap - personal);
  if bucket_name is not null and (policy.bucket is distinct from bucket_name or policy.audited_at is null
      or policy.audited_at < now() - interval '3 hours') then
    problem := 'Waiting for the hourly R2 storage check. Ask the operator to run the costs job.';
  elsif amount > member_cap - personal then problem := 'Your storage limit would be exceeded. Check Storage in Settings.';
  elsif amount > w.storage_limit - used then problem := 'Your workspace is out of storage. Check Storage in Settings.';
  elsif amount > room then problem := 'Glacier is out of storage. Try again after cleanup.';
  elsif staged + amount > 536870912 then problem := 'Another upload is in progress. Try again when it finishes.';
  else
    if preview is not null and room - amount >= 262144 then extra := 262144; end if;
    insert into upload_staging(workspace_id, uploaded_by, name, size, target_path, preview_path, reserved_still)
      values(ws, actor, filename, amount, dest, case when extra > 0 then preview end, extra)
      returning upload_staging.id into id;
  end if;
  return next;
end $$;
revoke all on function reserve_upload(text,bigint,text,text,text) from public;
grant execute on function reserve_upload(text,bigint,text,text,text) to glacier_app;

-- Keep a durable record on every removal, including crashes and workspace cascades.
create function queue_storage_cleanup() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  if tg_table_name = 'manual_uploads' then
    insert into storage_cleanup(path,workspace_id,uploaded_by,bytes)
      values(old.path,old.workspace_id,old.uploaded_by,greatest(0,coalesce(old.size,0)-old.still_bytes)) on conflict do nothing;
    if old.still_url is not null then
      insert into storage_cleanup(path,workspace_id,uploaded_by,bytes,original,due)
        values(old.still_url,old.workspace_id,old.uploaded_by,old.still_bytes,old.path,
          case when old.still_bytes > 0 and exists(select from posts where media_url=old.path and state='published')
            then greatest(now(),old.created_at + interval '90 days') else now() end) on conflict do nothing;
    end if;
  elsif not exists(select from manual_uploads where id=old.id) and old.target_path is not null then
    if old.writing or old.multipart_id is not null then
      insert into storage_cleanup(path,workspace_id,uploaded_by,bytes,multipart_id)
        values(old.target_path,old.workspace_id,old.uploaded_by,old.size,old.multipart_id) on conflict do nothing;
      if old.writing and old.preview_path is not null then
        insert into storage_cleanup(path,workspace_id,uploaded_by,bytes)
          values(old.preview_path,old.workspace_id,old.uploaded_by,old.reserved_still) on conflict do nothing;
      end if;
    end if;
  end if;
  return old;
end $$;
create trigger clean_file after delete on manual_uploads for each row execute function queue_storage_cleanup();
create trigger clean_reservation after delete on upload_staging for each row execute function queue_storage_cleanup();

-- A stale draft must receive a new video before any route can queue it.
create function check_expired_media() returns trigger language plpgsql as $$
begin
  if new.media_url <> old.media_url then new.media_expired := false; end if;
  if new.media_expired and new.state in ('queued','publishing') then
    raise exception 'Replace the expired video before scheduling.' using errcode='P0601';
  end if;
  return new;
end $$;
create trigger require_media before update on posts for each row execute function check_expired_media();
