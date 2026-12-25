import 'server-only';
import { nextDue, publishDue } from '@glacier/publisher';
import { cacheLife, cacheTag, revalidateTag } from 'next/cache';
import type postgres from 'postgres';
import { systemDb } from './db';

const DUE = 'posts-due';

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
  return (await nextDue(sql))?.getTime() ?? null;
}

/** Call after anything that queues or moves a post, or the timer may sleep through it. */
export const expireDue = () => revalidateTag(DUE, { expire: 0 });

/** Lets the comments service add first comments right away. Without this it finds new posts on its own within 15 minutes. */
async function announce() {
  const url = process.env.PUBLISHED_WEBHOOK_URL;
  if (!url) return;
  // Never the URL in the log: it holds the secret.
  await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000) }).catch(() => console.error('Could not reach the comments service'));
}

/** One tick of the timer. `ms` is how long it may take. */
export async function tick(ms: number) {
  const next = await due();
  if (next === null || next > Date.now()) return { idle: true };
  try {
    const summary = await publishDue(systemDb(), ms);
    if (summary.published) await announce();
    return summary;
  } finally {
    expireDue();
  }
}

/** Brings a video's status, posts and history in line with the queue, in the transaction that changed its posts. */
export const syncVideo = (tx: postgres.TransactionSql, videoId: string, stage: string) => tx`
  update videos v set postiz_post_ids = p.ids, stage = ${stage}, updated_at = now(),
    stages = v.stages || jsonb_build_array(jsonb_build_object('name', ${stage}::text, 'at', now())),
    -- A pipeline video keeps its slot and submission_started_at, so a cancelled one is never made or posted again.
    status = case when v.status not in ('rendered', 'drafted', 'scheduled') then v.status
      when p.queued then 'scheduled' when p.draft then 'drafted' when p.ids = '{}' then 'rendered' else v.status end
  from (select coalesce(array_agg(id order by created_at, id), '{}') as ids, coalesce(bool_or(state in ('queued', 'publishing')), false) as queued,
      coalesce(bool_or(state = 'draft'), false) as draft from posts where video_id = ${videoId}) p
  where v.id = ${videoId}`;
