import 'server-only';
import { nextDue, publishDue } from '@glacier/publisher';
import { remove } from '@glacier/storage';
import { cacheLife, cacheTag, revalidateTag } from 'next/cache';
import type postgres from 'postgres';
import { systemDb } from './db';

const DUE = 'posts-due';

/** Frees customers' storage: videos and covers no post uses after a week, and the rest 30 days after their posts went out, when the calendar stops showing them. */
async function sweepUploads(sql: postgres.Sql) {
  const old = await sql<{ path: string }[]>`delete from manual_uploads where id in (
    select u.id from manual_uploads u join workspaces w on w.id = u.workspace_id and not w.studio
    where u.created_at < now() - interval '7 days' and not exists (select 1 from posts p cross join lateral (values (p.media_url), (p.cover_url)) used(path)
      where used.path = u.path and (p.state <> 'published' or p.publish_at > now() - interval '30 days')) limit 20) returning path`;
  // ponytail: a file that can't be deleted now is left behind for good. List the bucket against the table if that ever adds up.
  await Promise.all(old.map(({ path }) => remove(path).catch(error => console.error('Could not delete an old upload:', error.message))));
}

// The timer asks every minute. Remembering the next due time answers most of those without waking the database, which would
// otherwise never sleep. Writes from elsewhere show within 15 minutes. Each real check also records that the timer is alive.
async function due() {
  'use cache: remote';
  cacheLife({ stale: 60, revalidate: 900, expire: 86_400 });
  cacheTag(DUE);
  const sql = systemDb();
  await sql`insert into publisher_health default values on conflict (singleton) do update set last_seen = now()`;
  // Uploads their owner never finished. Starting another one only clears that workspace's.
  await sql`delete from upload_staging where updated_at < now() - interval '1 hour'`;
  // Never in the way of publishing.
  await sweepUploads(sql).catch(console.error);
  return (await nextDue(sql))?.getTime() ?? null;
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
export const syncVideo = (tx: postgres.TransactionSql, videoId: string, stage: string) => tx`
  update videos v set post_ids = p.ids, stage = ${stage}, updated_at = now(),
    stages = v.stages || jsonb_build_array(jsonb_build_object('name', ${stage}::text, 'at', now())),
    status = case when v.status not in ('rendered', 'drafted', 'scheduled') then v.status
      when p.queued then 'scheduled' when p.draft then 'drafted' when p.ids = '{}' then 'rendered' else v.status end
  from (select coalesce(array_agg(id order by created_at, id), '{}') as ids, coalesce(bool_or(state in ('queued', 'publishing')), false) as queued,
      coalesce(bool_or(state = 'draft'), false) as draft from posts where video_id = ${videoId}) p
  where v.id = ${videoId}`;
