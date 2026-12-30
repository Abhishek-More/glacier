-- Migration 059 recorded the session and object key, but not the public URL.
-- Enqueue these on expiry, cancellation and workspace removal. Aborts use only
-- the final path segment and the session, just as for new multipart transfers.
create function queue_legacy_multipart() returns trigger language plpgsql
security definer set search_path=pg_catalog,public,pg_temp as $$
begin
  insert into storage_cleanup (path,workspace_id,uploaded_by,bytes,multipart_id)
    values ('legacy-multipart/' || old.object_key,old.workspace_id,old.uploaded_by,old.size,old.multipart_id)
    on conflict do nothing;
  return old;
end $$;
create trigger clean_legacy_session after delete on upload_staging for each row
  when (old.target_path is null and old.multipart_id is not null)
  execute function queue_legacy_multipart();

alter table storage_policy add column maintenance_at timestamptz, add column maintenance_ok boolean;
