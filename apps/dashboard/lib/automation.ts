import 'server-only';
import type postgres from 'postgres';
import { savedChannels } from './channel-mapping';
import { read } from './data';
import { ZONE } from './format';
import { freshPosts, invalidatePostiz, postiz, PostizError, type Post } from './postiz';
import { writeDb } from './studio';

export type Brand = {
  id: string;
  version: string;
  /** Display name: brand_name, else the niche name. */
  name: string;
  /** The niche's own name, the fallback for an empty brand_name. */
  niche: string;
  brand_name: string;
  status: 'active' | 'paused';
  /** 'HH:MM' slots in ZONE; empty opts the brand out of automation. */
  times: string[];
  /** False for a schedule saved in UTC, which moves an hour in ZONE when the clocks change. Saving fixes it. */
  local: boolean;
  default_caption: string;
  hashtags: string;
  approval_required: boolean;
  channels: { id: string; platform: string; automated: boolean }[];
};
/** Outcomes: moved to drafts, refused by Postiz, locked by another change, unconfirmed, and left alone because due. */
export type Hold = { held: number; failed: string[]; busy: number; unknown: number; due: number };

const HOLD = 'hold';

// Read through to_jsonb so pages keep working until migration 025 reaches the database.
const zone = (tx: postgres.TransactionSql) => tx`coalesce(to_jsonb(n)->>'time_zone', 'UTC')`;
/** A niche's (alias n) daily times as today's 'HH:MM' in ZONE. */
export const localTimes = (tx: postgres.TransactionSql) => tx`array(select to_char(((now() at time zone ${zone(tx)})::date + t)
  at time zone ${zone(tx)} at time zone ${ZONE}, 'HH24:MI') from unnest(n.publish_times) t order by 1)`;

// Automated posts are the ones the pipeline recorded on videos with a niche slot; manual posts never appear here.
export const automation = () => read(async tx => {
  const [brands, [control], posts, holds] = await Promise.all([
    tx<Brand[]>`select n.id, n.xmin::text as version, coalesce(nullif(n.brand_name, ''), n.name) as name, n.name as niche, n.brand_name, n.status,
        ${localTimes(tx)} as times, ${zone(tx)} = ${ZONE} as local,
        n.default_caption, n.hashtags, n.approval_required,
        ${savedChannels(tx)} as channels
      from niches n order by 3`,
    tx<{ paused: boolean }[]>`select paused from publication_control`,
    tx<{ post: string; niche: string }[]>`select p as post, v.pipeline_niche_id as niche
      from videos v cross join unnest(v.postiz_post_ids) p
      where v.pipeline_niche_id is not null`,
    tx<{ post_id: string }[]>`select post_id from post_operations where operation = ${HOLD}`,
  ]);
  return {
    brands: [...brands],
    paused: control?.paused ?? false,
    /** Postiz post id -> brand (niche) id, automated posts only. */
    pipeline: new Map(posts.map(row => [row.post, row.niche])),
    unconfirmed: holds.length,
  };
});

// Postiz accepts any ISO date. Queued posts already due within the last week are reported, not changed.
const END = new Date('9999-12-31T23:59:59.999Z');
const live = async () => new Map((await freshPosts(new Date(Date.now() - 7 * 86_400_000), END)).map(post => [post.id, post]));
// Postiz may already be publishing a post this close to its time; changing it could overwrite the outcome.
const DUE_MS = 2 * 60_000;

/**
 * Moves queued automated posts (every brand, or one niche) to Postiz drafts, keeping their dates. Never touches manual
 * posts or posts that are due. Each post is locked in post_operations and re-read under the lock before it changes; a
 * lock left behind means Postiz never answered, and the next run checks Postiz before trying again.
 * Server actions only, after requireWrite().
 */
export async function holdQueued(niche?: string): Promise<Hold> {
  const sql = writeDb();
  // A fresh fragment per query; postgres.js fragments are single-use.
  const scope = () => (niche ? sql`and v.pipeline_niche_id = ${niche}` : sql``);
  const rows = await sql<{ post: string; lock: string | null }[]>`
    select p as post, o.operation as lock
    from videos v cross join unnest(v.postiz_post_ids) p left join post_operations o on o.post_id = p
    where v.pipeline_niche_id is not null ${scope()}`;
  const result: Hold = { held: 0, failed: [], busy: 0, unknown: 0, due: 0 };
  if (!rows.length) return result;
  const release = (id: string) => sql`delete from post_operations where post_id = ${id} and operation = ${HOLD}`;
  const due = (post: Post) => Date.parse(post.publishDate) <= Date.now() + DUE_MS;
  // Newest full Postiz read, plus drafts Postiz confirmed since it.
  let latest = new Map<string, Post>();
  const confirmed = new Set<string>();

  async function move() {
    // 1. Snapshot: settle earlier holds and pick the queued posts.
    const before = latest = await live();
    const wanted: string[] = [];
    for (const row of rows) {
      const post = before.get(row.post);
      // Another change owns this post; leave it to that change.
      if (row.lock && row.lock !== HOLD) {
        if (post?.state === 'QUEUE') result.busy++;
        continue;
      }
      if (post?.state === 'QUEUE') {
        if (due(post)) result.due++;
        else wanted.push(row.post);
        continue;
      }
      if (!row.lock) continue;
      if (!post) {
        result.unknown++;
        continue;
      }
      // An earlier hold's outcome, now known.
      await release(row.post);
      if (post.state === 'DRAFT') result.held++;
    }
    if (!wanted.length) return;

    // 2. Lock (or take over an abandoned hold of ours after a minute), then re-read under the locks: the snapshot may
    // be stale, and while locked only Postiz itself can still change these posts, and only once they're due.
    const locked = new Set<string>();
    const unsure: Post[] = [];
    let changed = false;
    try {
      for (const id of wanted) {
        const [taken] = await sql`
          insert into post_operations (post_id, operation) values (${id}, ${HOLD})
          on conflict (post_id) do update set started_at = now()
            where post_operations.operation = ${HOLD} and post_operations.started_at < now() - interval '1 minute'
          returning post_id`;
        if (taken) locked.add(id);
        else result.busy++;
      }
      if (!locked.size) return;
      const current = latest = await live();
      for (const id of locked) {
        const post = current.get(id);
        // Published, failed, deleted or (an earlier hold landing) drafted since the snapshot: nothing to do.
        if (post?.state !== 'QUEUE') {
          if (post?.state === 'DRAFT') result.held++;
          continue;
        }
        if (due(post)) {
          result.due++;
          continue;
        }
        // From here the lock records this request's outcome.
        locked.delete(id);
        changed = true;
        try {
          await postiz(`posts/${encodeURIComponent(id)}/status`, { method: 'PUT', body: JSON.stringify({ status: 'draft' }) });
          await release(id);
          confirmed.add(id);
          result.held++;
        } catch (error) {
          // Only a 4xx answer proves nothing changed; timeouts and 5xx may have applied.
          if (!(error instanceof PostizError) || error.status >= 500) {
            unsure.push(post);
            continue;
          }
          await release(id);
          result.failed.push(`${post.integration.name}, ${post.publishDate.slice(0, 16).replace('T', ' ')} UTC: ${error.message}`);
        }
      }

      if (unsure.length) {
        // Recheck once; anything still unconfirmed keeps its lock so nobody retries it blindly.
        const again = await live().catch(() => null);
        if (again) {
          latest = again;
          confirmed.clear();
        }
        for (const post of unsure) {
          if (again?.get(post.id)?.state !== 'DRAFT') {
            result.unknown++;
            continue;
          }
          await release(post.id);
          result.held++;
        }
      }
    } finally {
      // Locks taken but never sent to Postiz: nothing changed, so free them.
      if (locked.size) await sql`delete from post_operations where post_id in ${sql([...locked])} and operation = ${HOLD}`;
      if (changed) invalidatePostiz();
    }
  }

  // 3. Scheduled automated videos whose every post is now a confirmed draft become 'drafted', including ones held by
  // earlier runs or drafted in Postiz directly. One statement: the video must still be scheduled with exactly these
  // posts, and no post may have a change in flight. Its slot (scheduled_at) is kept.
  async function reconcile() {
    const drafts = rows.map(row => row.post).filter(id => confirmed.has(id) || latest.get(id)?.state === 'DRAFT');
    if (!drafts.length) return;
    const entry = sql`jsonb_build_array(jsonb_build_object('name', 'Held as draft', 'at', now()))`;
    await sql`
      update videos v set status = 'drafted', stage = 'Held as draft', stages = v.stages || ${entry}, updated_at = now()
      where v.pipeline_niche_id is not null ${scope()} and v.status = 'scheduled'
        and cardinality(v.postiz_post_ids) > 0 and v.postiz_post_ids <@ ${drafts}::text[]
        and not exists (select 1 from post_operations o where o.post_id = any(v.postiz_post_ids))`;
  }

  try {
    await move();
  } catch (error) {
    // Drafts confirmed before the failure still count.
    await reconcile().catch(console.error);
    throw error;
  }
  await reconcile();
  return result;
}
