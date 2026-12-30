-- Keep public URLs as snapshots for legacy posts and platforms that fetch them.
-- A workspace cannot reference an upload owned by another workspace.
alter table manual_uploads add unique (workspace_id, id);
alter table posts
  add column upload_id uuid,
  add column cover_upload_id uuid,
  add foreign key (workspace_id, upload_id) references manual_uploads(workspace_id, id) on delete set null (upload_id),
  add foreign key (workspace_id, cover_upload_id) references manual_uploads(workspace_id, id) on delete set null (cover_upload_id);
create index posts_upload on posts(upload_id) where upload_id is not null;
create index posts_cover_upload on posts(cover_upload_id) where cover_upload_id is not null;

-- Do not guess where old imports share a path.
with known as (select workspace_id, path, min(id::text)::uuid as id from manual_uploads
  where kind = 'video' group by workspace_id, path having count(*) = 1)
update posts p set upload_id = u.id from known u
  where p.workspace_id = u.workspace_id and p.media_url = u.path and p.video_id is null;
with known as (select workspace_id, path, min(id::text)::uuid as id from manual_uploads
  where kind = 'cover' group by workspace_id, path having count(*) = 1)
update posts p set cover_upload_id = u.id from known u
  where p.workspace_id = u.workspace_id and p.cover_url = u.path;

-- A common read model keyed by (source, id). Source tables own file retention.
create view media_assets with (security_invoker = true) as
  select 'upload'::text as source, id, workspace_id, kind, media_id as object_key, path, still_url,
    size as bytes, null::double precision as duration_seconds, created_at
  from manual_uploads
  union all
  select 'library', v.id, n.workspace_id, 'video', substring(v.preview_url from '[^/]+$'), v.preview_url, v.thumbnail_url,
    null::bigint, v.duration_seconds::double precision, v.created_at
  from videos v join tips t on v.tip_id = t.id join niches n on n.id = t.niche_id;
grant select on media_assets to glacier_app;
