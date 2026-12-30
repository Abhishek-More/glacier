import 'server-only';
import { sql, type Tx } from '@glacier/database';
import { heartbeat } from '@glacier/distributor/jobs';
import { nextDue, publishDue } from '@glacier/publisher';
import { cacheLife, cacheTag, revalidateTag } from 'next/cache';
import { systemDb } from './db';

const DUE = 'posts-due';

const UPLOADS = 'glacier-uploads';
/** Call before reading an upload a post is about to use, in the transaction that saves the post, or the sweep may delete its file meanwhile. */
export const keepUploads = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext(${UPLOADS}))`);

// The timer asks every minute. Remembering the next due time answers most of those without waking the database, which would
// otherwise never sleep. Writes from elsewhere show within 15 minutes. Each real check also records that the timer is alive.
async function due() {
  'use cache: remote';
  cacheLife({ stale: 60, revalidate: 900, expire: 86_400 });
  cacheTag(DUE);
  const db = systemDb();
  await heartbeat(db);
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
