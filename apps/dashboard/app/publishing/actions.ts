'use server';

import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { z } from 'zod';
import { read } from '../../lib/data';
import { freshPosts, invalidatePostiz, postiz, PostizError, type Post } from '../../lib/postiz';
import { isDemo } from '../../lib/session';
import { requireWrite, writeDb } from '../../lib/studio';

type Operation = 'publish' | 'schedule' | 'draft' | 'cancel' | 'retry';
type Result = { ok: boolean; message: string };
// Stored as post_operations.operation, so a later call can tell what an unconfirmed change was meant to do.
type Claim = { operation: Operation; date: string; at?: string; token: string };

const iso = z.iso.datetime({ offset: true });
const Input = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  date: iso,
  operation: z.enum(['publish', 'schedule', 'draft', 'cancel', 'retry']),
  at: iso.optional(),
});

const DAY = 86_400_000;
// A queued post this close to its time may already be publishing; a new time must be at least this far ahead.
const LEAD_MS = 2 * 60_000;
// Longer than any Postiz request we make, so an older claim's outcome is already visible in Postiz.
const SETTLE = '2 minutes';
const BUSY: Result = { ok: false, message: 'Another change to this post is still in progress. Try again in a few minutes.' };
const LABEL: Record<Operation, string> = {
  draft: 'Moved to draft', schedule: 'Scheduled', publish: 'Publishing now', cancel: 'Cancelled', retry: 'Retrying',
};

const same = (a?: string, b?: string) => !!a && !!b && Date.parse(a) === Date.parse(b);
const fail = (message: string): Result => ({ ok: false, message });

function parse(operation: string): Claim | null {
  try {
    const claim = JSON.parse(operation);
    return claim && typeof claim.operation === 'string' && typeof claim.date === 'string' ? claim : null;
  } catch {
    return null;
  }
}

// Postiz's post list is filtered by publish date; 'now' writes move a post to the current minute.
function lookup(...dates: (string | undefined)[]) {
  const times = [Date.now(), ...dates.filter(d => d !== undefined).map(d => Date.parse(d))];
  return freshPosts(new Date(Math.min(...times) - DAY), new Date(Math.max(...times) + DAY));
}

// Whether a claimed change shows in Postiz's live state.
function applied(claim: Claim, post: Post | undefined) {
  switch (claim.operation) {
    case 'cancel': return !post;
    case 'draft': return post?.state === 'DRAFT';
    case 'schedule': return !!post && post.state !== 'DRAFT' && (!claim.at || same(post.publishDate, claim.at));
    case 'publish': return !!post && post.state !== 'DRAFT';
    case 'retry': return !!post && !same(post.publishDate, claim.date);
  }
}

function problem(operation: Operation, post: Post, at: string | undefined) {
  const soon = Date.parse(post.publishDate) < Date.now() + LEAD_MS ? 'This post is about to publish and can no longer be changed.' : null;
  switch (operation) {
    case 'draft':
      return post.state !== 'QUEUE' ? 'Only scheduled posts can move to drafts.' : soon;
    case 'schedule':
      if (post.state === 'DRAFT') return !at && soon ? 'This draft\u2019s time has passed. Pick a new time or publish it now.' : null;
      if (post.state !== 'QUEUE') return 'Only drafts and scheduled posts can be scheduled.';
      return soon ?? (!at || same(at, post.publishDate) ? 'Pick a different time to reschedule.' : null);
    case 'publish':
      return post.state === 'DRAFT' ? null : 'Only drafts can be published now.';
    case 'cancel':
      return post.state === 'DRAFT' ? null : post.state === 'QUEUE' ? soon : 'Only drafts and scheduled posts can be cancelled.';
    case 'retry':
      if (post.state !== 'ERROR') return 'Only failed posts can be retried.';
      return post.releaseURL || post.releaseId
        ? 'This post reached the platform already, so a retry could post it twice. Check it on the platform.' : null;
  }
}

/** Records a change in Glacier: cancelled deliveries, the video's history and its status. Pipeline slots
 * (pipeline_niche_id, scheduled_at) never change, so a cancelled slot is never refilled or retried. */
async function record(tx: postgres.TransactionSql, id: string, operation: Operation, name: string, posts: Post[], after: Post['state'] | null) {
  if (operation === 'cancel') await tx`update deliveries set state = 'cancelled' where post_id = ${id} and state <> 'cancelled'`;
  const [video] = await tx<{ id: string; status: string; ids: string[] }[]>`
    select v.id, v.status,
      array(select unnest(v.postiz_post_ids) union select d.post_id from deliveries d
        where d.video_id = v.id and d.post_id is not null and d.state not in ('cancelled', 'rejected')) as ids
    from videos v
    where ${id} = any(v.postiz_post_ids) or v.id = (select video_id from deliveries where post_id = ${id})
    for update of v`;
  if (!video) return;
  const ids = video.ids.filter(post => post !== id || after);
  const states = new Map(posts.map(post => [post.id, post.state]));
  if (after) states.set(id, after);
  const known = ids.map(post => states.get(post));
  let status = video.status;
  // ponytail: only drafted/scheduled rows follow their posts; others (published, failed) keep their status.
  if (status === 'drafted' || status === 'scheduled') {
    // Fully cancelled: back to rendered. A pipeline row keeps its slot and submission_started_at, so it never reposts.
    if (!ids.length) status = 'rendered';
    else if (known.every(Boolean)) status = known.includes('QUEUE') ? 'scheduled' : known.includes('DRAFT') ? 'drafted' : status;
  }
  await tx`
    update videos set
      postiz_post_ids = array_remove(postiz_post_ids, ${operation === 'cancel' ? id : ''}::text),
      status = ${status}, stage = ${name}, stages = stages || jsonb_build_array(jsonb_build_object('name', ${name}::text, 'at', now())),
      updated_at = now()
    where id = ${video.id}`;
}

/** Changes one Postiz post. `date` is the publishDate the page showed; `at` (schedule only) is the new UTC time.
 * One change per post at a time: a change Postiz didn't confirm stays claimed until a later call, after it
 * settled, reads Postiz and records what happened. */
export async function changePost(input: { id: string; date: string; operation: Operation; at?: string }): Promise<Result> {
  try {
    await requireWrite();
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Sign in to make changes.');
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return fail('Choose a valid post and time.');
  const { id, date, operation, at } = parsed.data;
  if (at && operation !== 'schedule') return fail('Only scheduling takes a new time.');
  if (at && !(Date.parse(at) >= Date.now() + LEAD_MS && Date.parse(at) <= Date.now() + 365 * DAY)) {
    return fail('Pick a time at least 2 minutes ahead and within a year.');
  }

  const db = writeDb();
  const key = JSON.stringify({ operation, date, at, token: randomUUID() } satisfies Claim);
  const claim = (sql: postgres.Sql | postgres.TransactionSql) =>
    sql`insert into post_operations (post_id, operation) values (${id}, ${key}) on conflict do nothing`;
  let held = false;
  try {
    let posts: Post[];
    try {
      if ((await claim(db)).count) {
        held = true;
        posts = await lookup(date, at);
      } else {
        const [row] = await db<{ operation: string; stale: boolean }[]>`
          select operation, started_at < now() - ${SETTLE}::interval as stale from post_operations where post_id = ${id}`;
        if (row && !row.stale) return BUSY;
        const prior = row ? parse(row.operation) : null;
        posts = await lookup(date, at, prior?.date, prior?.at);
        // Settle the abandoned claim from live state and take over, atomically.
        const took = await db.begin(async tx => {
          if (row) {
            if (!(await tx`delete from post_operations where post_id = ${id} and operation = ${row.operation}`).count) return false;
            const post = posts.find(p => p.id === id);
            if (prior && applied(prior, post)) {
              const name = post ? `${LABEL[prior.operation]} \u00b7 ${post.integration.name}` : LABEL[prior.operation];
              await record(tx, id, prior.operation, name, posts, post?.state ?? null);
            }
          }
          return (await claim(tx)).count === 1;
        });
        if (!took) return BUSY;
        held = true;
      }
    } catch (error) {
      console.error(error);
      return fail('Could not load this post. Nothing was changed.');
    }

    const post = posts.find(p => p.id === id);
    if (!post) return fail('This post is no longer in Postiz. Refresh to see its current state.');
    if (!same(post.publishDate, date)) return fail('This post changed since the page loaded. Refresh and try again.');
    const why = problem(operation, post, at);
    if (why) return fail(why);

    // Status changes keep the post's date; everything else rewrites the post, which needs its media and group.
    const upsert = operation === 'publish' || operation === 'retry' || (operation === 'schedule' && !!at && !same(at, post.publishDate));
    let body: string | undefined;
    if (upsert || operation === 'cancel') {
      // Postiz deletes every post of the group on cancel, and the rest of the old group on rewrite.
      if (!post.group || posts.some(p => p.group === post.group && p.id !== id)) {
        return fail('This post is grouped with other posts in Postiz, so changing it here could remove them. Use Postiz.');
      }
    }
    if (upsert) {
      // ponytail: a repeating post would lose its interval on rewrite; ours never repeat.
      if ('intervalInDays' in post && post.intervalInDays) return fail('Repeating posts can only be changed in Postiz.');
      let settings: unknown = post.settings;
      try {
        if (typeof settings === 'string') settings = JSON.parse(settings);
      } catch {
        settings = null;
      }
      if (!settings || typeof settings !== 'object') return fail('Postiz did not return this post\u2019s settings. Use Postiz.');
      // Postiz's post list has no media, and a rewrite replaces it: send the exact upload recorded at posting time.
      const rows = await read(tx => tx<{ id: string; path: string }[]>`
        select media_id as id, media_path as path from deliveries where post_id = ${id}
        union all
        select postiz_media_id, preview_url from videos
        where ${id} = any(postiz_post_ids) and postiz_media_id is not null and preview_url is not null
        limit 1`).catch(error => void console.error(error));
      if (!rows) return fail('Could not reach the database. Nothing was changed.');
      const [media] = rows;
      if (!media) return fail('Glacier has no record of this post\u2019s video, so changing it here could drop the video. Use Postiz.');
      // Postiz replaces the post's tags with the ones sent, matched by name.
      const names: unknown[] = 'tags' in post && Array.isArray(post.tags) ? post.tags.map(t => t?.tag?.name) : [];
      const tags = names.filter(name => typeof name === 'string').map(name => ({ value: name, label: name }));
      body = JSON.stringify({
        type: operation === 'schedule' ? 'schedule' : 'now',
        date: operation === 'schedule' ? at : new Date().toISOString(),
        shortLink: false, tags,
        posts: [{
          integration: { id: post.integration.id }, group: post.group, settings,
          value: [{ id, content: post.content, image: [{ id: media.id, path: media.path }] }],
        }],
      });
    }

    const path = `posts/${encodeURIComponent(id)}`;
    try {
      if (body) {
        const result = await postiz<{ postId?: string }[]>('posts', { method: 'POST', body });
        if (!Array.isArray(result) || result.length !== 1 || result[0].postId !== id) {
          console.error('Unexpected Postiz upsert result', id, result);
          held = false;
          return fail('Postiz answered unexpectedly. Check this account in Postiz before changing the post again.');
        }
      } else if (operation === 'cancel') {
        await postiz(path, { method: 'DELETE' });
      } else {
        await postiz(`${path}/status`, { method: 'PUT', body: JSON.stringify({ status: operation === 'draft' ? 'draft' : 'schedule' }) });
      }
    } catch (error) {
      // A 4xx was refused outright; anything else may have applied, so the claim stays until it is reconciled.
      if (error instanceof PostizError && error.status < 500) return fail(`Postiz refused the change. ${error.message}`);
      console.error(error);
      held = false;
      return fail('Postiz did not confirm the change. Refresh in a few minutes to see whether it applied.');
    }

    try {
      await db.begin(async tx => {
        await record(tx, id, operation, `${LABEL[operation]} \u00b7 ${post.integration.name}`, posts,
          operation === 'cancel' ? null : operation === 'draft' ? 'DRAFT' : 'QUEUE');
        await tx`delete from post_operations where post_id = ${id} and operation = ${key}`;
      });
      held = false;
    } catch (error) {
      console.error(error);
      // The kept claim records it on the next change to this post.
      held = false;
      return { ok: true, message: 'Done in Postiz, but the video history could not be updated yet.' };
    }
    return { ok: true, message: operation === 'cancel' ? 'Post cancelled.' : 'Post updated.' };
  } finally {
    if (held) await db`delete from post_operations where post_id = ${id} and operation = ${key}`.catch(console.error);
    invalidatePostiz();
  }
}

/** Reads Postiz again on the next render. */
export async function refreshPublishing(): Promise<void> {
  if (await isDemo()) return;
  await requireWrite();
  invalidatePostiz();
}
