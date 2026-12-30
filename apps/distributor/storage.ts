import { sql, type Db } from '@glacier/database';
import { remove, storageBucket } from '@glacier/storage';
import { cancelMultipart, inventory } from '@glacier/storage/multipart';

// Only the service role sees all workspaces. Match by exact URL. Account for untracked objects,
// including legacy library renders, without assuming that Glacier is allowed to delete them.
export async function reconcile(db: Db, bucket: string, files: { path: string; bytes: number }[]) {
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glacier-inventory'))`);
    await tx.execute(sql`select singleton from storage_policy for update`);
    const incoming = sql`jsonb_to_recordset(${JSON.stringify(files)}::text::jsonb) as f(path text, bytes bigint)`;
    await tx.execute(sql`with files as (select * from ${incoming})
      update manual_uploads u set size = f.bytes + coalesce(s.bytes,0), still_bytes = coalesce(s.bytes,0)
      from manual_uploads k join files f on f.path=k.path
      left join files s on k.still_url=s.path
      where u.id=k.id and u.path=f.path and (u.still_url is null or s.path is not null)
        and (u.size is null or (u.still_url is not null and u.still_bytes=0))`);
    await tx.execute(sql`delete from storage_library`);
    await tx.execute(sql`insert into storage_library(path,workspace_id,bytes)
      select distinct on (f.path) f.path, a.workspace_id, f.bytes from ${incoming}
      join media_assets a on a.source='library' and (a.path=f.path or a.still_url=f.path)
      where not exists(select from manual_uploads u where u.path=f.path or u.still_url=f.path)
        and not exists(select from storage_cleanup d where d.path=f.path)
      order by f.path, a.workspace_id`);
    await tx.execute(sql`with known as (
        select path, coalesce(size,0)-still_bytes as bytes from manual_uploads
        union all select still_url, still_bytes from manual_uploads where still_url is not null
        union all select target_path, size from upload_staging
        union all select preview_path, reserved_still from upload_staging where preview_path is not null
        union all select path, bytes from storage_cleanup
        union all select path, bytes from storage_library)
      update storage_policy set bucket=${bucket}, audited_at=now(), unmanaged=(
        select coalesce(sum(greatest(0, f.bytes-coalesce(k.bytes,0))),0) from ${incoming}
        left join (select path, max(bytes) as bytes from known group by path) k using(path))`);
  });
}

/** The exclusive lock pairs with keepUploads(). Lock post rows too, then recheck after
 * waiting for concurrent edits. Only a file whose last destination is done may expire. */
export async function expireFiles(db: Db) {
  await db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glacier-uploads'))`);
    await tx.execute(sql`delete from upload_staging where updated_at < now() - interval '1 hour'`);
    // Transfer the bytes and the only deletion handle in the same transaction.
    // Serialize against reconciliation so a file cannot be charged twice or missed.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glacier-inventory'))`);
    await tx.execute(sql`with eligible as (
        select v.id, v.preview_url as path, n.workspace_id
        from videos v join tips t on t.id=v.tip_id join niches n on n.id=t.niche_id
        where v.preview_url is not null and v.thumbnail_url is not null
          and not exists (select from demo.clips where preview_url=v.preview_url)
          and not exists (select from manual_uploads where path=v.preview_url or still_url=v.preview_url)
          and not exists (select from videos other where (other.id<>v.id and other.preview_url=v.preview_url)
            or other.thumbnail_url=v.preview_url)
          and exists (select from posts where media_url=v.preview_url)
          and not exists (select from posts p where (p.media_url=v.preview_url or p.cover_url=v.preview_url)
            and (p.state<>'published' or coalesce(p.published_at,p.updated_at)>now()-interval '48 hours'))
        order by v.id limit 20 for update of v skip locked
      ), released as (
        update videos v set preview_url=null, updated_at=now() from eligible e
        where v.id=e.id returning e.path,e.workspace_id
      ), charged as (
        delete from storage_library using released where storage_library.path=released.path
        returning storage_library.path,storage_library.bytes
      )
      insert into storage_cleanup(path,workspace_id,bytes)
        select r.path,r.workspace_id,coalesce(c.bytes,0) from released r left join charged c using(path)
        on conflict(path) do update set bytes=greatest(storage_cleanup.bytes, excluded.bytes)`);
    const match = sql`(p.upload_id=u.id or p.cover_upload_id=u.id or p.media_url=u.path or p.cover_url=u.path)`;
    const eligible = sql`u.created_at <= now()-interval '24 hours'
      and not exists (select from demo.clips where preview_url=u.path)
      and not exists (select from videos where preview_url=u.path or thumbnail_url=u.path)
      and not exists (select from manual_uploads other where other.path=u.path and other.id<>u.id)
      and not exists (select from posts p where ${match} and case p.state
        when 'published' then coalesce(p.published_at,p.updated_at) > now()-interval '48 hours'
        when 'draft' then p.updated_at > now()-interval '14 days' or p.upload is not null
          or now() < (select installed_at from storage_policy) + interval '48 hours'
        when 'failed' then p.updated_at > now()-interval '7 days' or p.upload is not null
          or now() < (select installed_at from storage_policy) + interval '48 hours'
        else true end)`;
    const [pressure] = await tx.execute<{high: boolean}>(sql`select
      unmanaged + coalesce((select sum(bytes) from storage_usage),0) >= least(8000000000, capacity*0.9) as high from storage_policy`);
    const candidates = await tx.execute<{id: string}>(sql`select u.id from manual_uploads u
      where ${eligible} order by u.created_at limit ${pressure.high ? 100 : 25} for update`);
    if (!candidates.length) return;
    const ids = sql`u.id=any(${sql.param(candidates.map(u => u.id))}::uuid[])`;
    await tx.execute(sql`select p.id from posts p where exists(select from manual_uploads u where ${ids} and ${match})
      order by p.id for update`);
    // Do not lose the post, its caption, analytics, or a platform publication link.
    await tx.execute(sql`update posts p set media_expired=true
      where p.state in ('draft','failed') and exists(select from manual_uploads u where ${ids} and ${eligible}
        and (p.upload_id=u.id or p.media_url=u.path))`);
    await tx.execute(sql`update posts p set cover_url=null, cover_ms=null, cover_upload_id=null
      where p.state in ('draft','failed') and exists(select from manual_uploads u where ${ids} and ${eligible}
        and (p.cover_upload_id=u.id or p.cover_url=u.path))`);
    await tx.execute(sql`delete from manual_uploads u where ${ids} and ${eligible}`);
  });
}

// A lease lets another worker retry a crash. Storage deletion is idempotent. Keep every
// byte charged until confirmation and bound concurrency to protect the publishing pool.
export async function drainCleanup(db: Db, erase = remove, abort = cancelMultipart) {
  const rows = await db.execute<{path: string; multipart_id: string | null}>(sql`update storage_cleanup
    set attempts=attempts+1, due=now()+interval '15 minutes' where path in
      (select path from storage_cleanup where due<=now() order by due limit 100 for update skip locked)
    returning path, multipart_id`);
  let failures = 0;
  for (let i=0; i<rows.length; i+=8) {
    await Promise.all(rows.slice(i,i+8).map(async row => {
      try {
        if (row.multipart_id) await abort(row.path.split('/').pop()!, row.multipart_id);
        else await erase(row.path);
        await db.execute(sql`delete from storage_cleanup where path=${row.path}`);
      } catch { failures++; }
    }));
  }
  return failures;
}

export async function maintainStorage(db: Db) {
  const bucket = storageBucket();
  await expireFiles(db);
  const failures = await drainCleanup(db);
  // Always refresh the audit, even if a single deletion must wait for the next sweep.
  if (bucket) await reconcile(db, bucket, await inventory());
  if (failures) throw new Error('Storage deletions pending retry');
}
