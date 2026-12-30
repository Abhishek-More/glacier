import 'server-only';
import { lt, sql, type Db, type Tx } from '@glacier/database';
import { publisher_health, upload_staging } from '@glacier/database/schema';
import { nextDue, publishDue } from '@glacier/publisher';
import { remove } from '@glacier/storage';
import { cacheLife, cacheTag, revalidateTag } from 'next/cache';
import { sweepSignIns } from './auth';
import { systemDb } from './db';

const DUE = 'posts-due';

const UPLOADS = 'glacier-uploads';
/** Call before reading an upload a post is about to use, in the transaction that saves the post, or the sweep may delete its file meanwhile. */
export const keepUploads = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${UPLOADS}))`);

/** Frees customers' storage: videos and covers no post uses after a week, and the rest 30 days after their posts went out, when the calendar stops showing them. */
async function sweepUploads(db: Db) {
  const old = await db.transaction(async tx => {
    // In a statement of its own, so the next one sees every post that was being saved.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${UPLOADS}))`);
    return tx.execute<{ path: string }>(sql`with old as (delete from manual_uploads where id in (
      select u.id from manual_uploads u join workspaces w on w.id = u.workspace_id and not w.studio
      where u.created_at < now() - interval '7 days' and not exists (select 1 from posts p cross join lateral (values (p.media_url), (p.cover_url)) used(path)
        where used.path = u.path and (p.state <> 'published' or p.publish_at > now() - interval '30 days')) limit 20) returning path, still_url)
      select file.path from old cross join lateral (values (old.path), (old.still_url)) file(path) where file.path is not null`);
  });
  // ponytail: a file that can't be deleted now is left behind for good. List the bucket against the table if that ever adds up.
  await removeAll(old);
}

/**
 * Deletes a library video's file two days after its last post went out. The video itself stays, with its script and thumbnail,
 * so one without a thumbnail is kept. The public demo plays some of them, so those are kept too.
 */
async function sweepLibrary(db: Db) {
  await removeAll(await db.execute<{ path: string }>(sql`
    with old as (select v.id, v.preview_url from videos v
      where v.preview_url is not null and v.thumbnail_url is not null and not exists (select from demo.clips c where c.preview_url = v.preview_url)
        and exists (select from posts p where p.media_url = v.preview_url)
        and not exists (select from posts p where p.media_url = v.preview_url and (p.state <> 'published' or p.publish_at > now() - interval '2 days'))
      limit 20 for update of v skip locked)
    update videos v set preview_url = null, updated_at = now() from old where v.id = old.id returning old.preview_url as path`));
}

const removeAll = (files: { path: string }[]) =>
  Promise.all(files.map(({ path }) => remove(path).catch(error => console.error('Could not delete an old upload:', error.message))));

// The timer asks every minute. Remembering the next due time answers most of those without waking the database, which would
// otherwise never sleep. Writes from elsewhere show within 15 minutes. Each real check also records that the timer is alive.
async function due() {
  'use cache: remote';
  cacheLife({ stale: 60, revalidate: 900, expire: 86_400 });
  cacheTag(DUE);
  const db = systemDb();
  await db.insert(publisher_health).values({}).onConflictDoUpdate({ target: publisher_health.singleton, set: { last_seen: sql`now()` } });
  // Uploads their owner never finished. Starting another one only clears that workspace's.
  await db.delete(upload_staging).where(lt(upload_staging.updated_at, sql`now() - interval '1 hour'`));
  // Never in the way of publishing.
  await sweepUploads(db).catch(console.error);
  await sweepLibrary(db).catch(console.error);
  await sweepSignIns().catch(console.error);
  return (await nextDue(db))?.getTime() ?? null;
}

/** Call after anything that queues or moves a post, or the timer may sleep through it. */
export const expireDue = () => revalidateTag(DUE, { expire: 0 });

/** One tick of the timer. `ms` is how long it may take. The timer reads `published` to add first comments right away. */
export async function tick(ms: number) {
  const next = await due();
  if (next === null || next > Date.now()) return { idle: true };
  try {
    return await publishDue(systemDb(), ms);
  } finally {
    expireDue();
  }
}

/** Brings a video's status, posts and history in line with the queue, in the transaction that changed its posts. */
export const syncVideo = (tx: Tx, videoId: string, stage: string) => tx.execute(sql`
  update videos v set post_ids = p.ids, stage = ${stage}, updated_at = now(),
    stages = v.stages || jsonb_build_array(jsonb_build_object('name', ${stage}::text, 'at', now())),
    status = case when v.status not in ('rendered', 'drafted', 'scheduled') then v.status
      when p.queued then 'scheduled' when p.draft then 'drafted' when p.ids = '{}' then 'rendered' else v.status end
  from (select coalesce(array_agg(id order by created_at, id), '{}') as ids, coalesce(bool_or(state in ('queued', 'publishing')), false) as queued,
      coalesce(bool_or(state = 'draft'), false) as draft from posts
      where video_id = ${videoId} or id = any((select post_ids from videos where id = ${videoId})::text[])) p
  where v.id = ${videoId}`);
