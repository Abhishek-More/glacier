import { RateLimit, throttle } from '@glacier/accounts/jobs';
import { randomUUID } from 'node:crypto';
import { accessToken, metaProof, SignInEnded, type Account, type Platform } from '@glacier/accounts';
import { and, eq, lt, reason, sql, type Db, type Tx } from '@glacier/database';
import { accounts, posts } from '@glacier/database/schema';
import { facebook, facebookCover, instagram } from './meta.ts';
import { call, Refused, SignedOut, type Job, type Release, type Upload } from './platform.ts';
import { tiktok, Unsure } from './tiktok.ts';
import { youtube, youtubeCover } from './youtube.ts';

export { Refused, SignedOut } from './platform.ts';
export { tiktokCreator, type TikTokCreator } from './tiktok.ts';

const PLATFORMS: Record<Platform, (job: Job) => Promise<Release>> = { youtube, facebook, instagram, tiktok };
// Set once the post is live. Instagram and TikTok take the cover along with the video.
const COVERS: Partial<Record<Platform, (job: Job, id: string, image: Blob) => Promise<void>>> = { youtube: youtubeCover, facebook: facebookCover };
// Retries after 2, 4, 8, 16 and 32 minutes, then a person decides.
const ATTEMPTS = 6;
// Five at once keeps a run inside its time. It takes five more for a minute, and then the next run does, so a busy hour isn't
// held to five posts a minute.
// ponytail: more than an hour of posts in line still counts as missed below. Take more at once if a workspace ever queues thousands.
const BATCH = 5;
const TAKE_MS = 60_000;

// Files this app serves itself are read over loopback: a home network often can't reach its own public address.
function readable(url: string) {
  const { UPLOAD_DIRECTORY, MEDIA_URL, PORT } = process.env;
  if (!UPLOAD_DIRECTORY || !MEDIA_URL || !url.startsWith(`${MEDIA_URL}/`)) return url;
  const origin = process.env.GLACIER_MEDIA_ORIGIN || `http://127.0.0.1:${PORT || 3000}`;
  return `${origin}/media${url.slice(MEDIA_URL.length)}`;
}

/** Sets a live post's cover, or says why it couldn't. Never throws: nothing about a cover may fail or repeat a post that is out. */
async function setCover(platform: Platform, job: Job, id: string | null): Promise<string | null> {
  const set = COVERS[platform];
  if (!set || !job.cover || !id) return null;
  try {
    // Not the run's own signal, which a long upload may have used up. The claim lasts longer than this.
    const signal = AbortSignal.timeout(20_000);
    const image = await call(readable(job.cover.url), {}, signal);
    if (!image.ok) throw new Error(`Could not read the image (${image.status})`);
    await set({ ...job, signal }, id, await image.blob());
    return null;
  } catch (error) {
    return `The video is out, but its cover wasn’t accepted. ${(error as Error).message}`.slice(0, 500);
  }
}

type Post = {
  id: string; account_id: string; title: string; caption: string; visibility: Job['visibility']; made_with_ai: boolean; options: Job['options']; media_url: string;
  cover_url: string | null; cover_ms: number | null;
  upload: Upload | null; upload_started_at: Date | null; attempts: number;
};
export type Summary = { published: number; waiting: number; failed: number };

/** When a run next has something to do, or null. Runs before then can be skipped. */
export async function nextDue(db: Db): Promise<Date | null> {
  const [{ at }] = await db.execute<{ at: Date | null }>(sql`
    select min(greatest(case when state = 'queued' then publish_at else coalesce(next_at, publish_at) end, claimed_until, l.limited_until)) as at
    from posts p left join channel_limits l on l.account_id = p.account_id where state in ('queued', 'publishing')`);
  return at;
}

/** The next few due posts, which now belong to `claim`. */
const take = (db: Db, claim: string, ms: number) => db.execute<Post>(sql`
    update posts set state = 'publishing', claim = ${claim}, claimed_until = now() + ${ms + 60_000} * interval '1 millisecond', updated_at = now()
    where id in (
      select p.id from posts p join (
        -- Workspaces take turns, so one with hundreds of posts can't hold up the others. Within one, longest waiting first,
        -- so posts a platform keeps processing take turns with new ones.
        select id, due, row_number() over (partition by workspace_id order by due, id) as turn
        from (select id, workspace_id, case when state = 'queued' then publish_at else coalesce(next_at, publish_at) end as due from posts candidate
          where not exists (select from channel_limits l where l.account_id = candidate.account_id and l.limited_until > now())
            and state in ('queued', 'publishing') and (claimed_until is null or claimed_until < now())) waiting
        where due <= now()) next on next.id = p.id
      -- Again on the locked row: another run, or a person, may have changed it since the ranking.
      where case when p.state = 'queued' then p.publish_at else coalesce(p.next_at, p.publish_at) end <= now()
        and p.state in ('queued', 'publishing') and (p.claimed_until is null or p.claimed_until < now())
      order by next.turn, next.due limit ${BATCH} for update of p skip locked)
    returning id, account_id, title, caption, visibility, made_with_ai, options, media_url, cover_url, cover_ms, upload, upload_started_at, attempts`);

/**
 * Publishes what is due and carries on with posts a platform is still processing. Safe to call at any time and more than
 * once: each post belongs to one run, and a crashed run's posts are picked up when its claim ends.
 * `ms` is how long this run may take; claims outlast it.
 */
export async function publishDue(db: Db, ms: number): Promise<Summary> {
  // After a long outage a burst of old posts would be worse than none, so a person picks new times.
  const missed = await db.update(posts).set({
    state: 'failed', updated_at: sql`now()`,
    error: 'Glacier wasn’t running when this was due, so it didn’t go out. Publish it now or pick a new time.',
  }).where(and(eq(posts.state, 'queued'), lt(posts.publish_at, sql`now() - interval '1 hour'`),
    // Give the timer its normal hour from the end of a cooldown that overlapped
    // the original publishing window, even when another channel wakes it sooner.
    sql`not exists (select from channel_limits l where l.account_id = ${posts.account_id}
      and l.limited_until >= now() - interval '1 hour'
      and (l.limited_from is null or l.limited_from <= ${posts.publish_at} + interval '1 hour'))`));
  const signal = AbortSignal.timeout(ms), until = Date.now() + TAKE_MS;
  const summary: Summary = { published: 0, waiting: 0, failed: missed.count };
  do {
    const claim = randomUUID(), taken = await take(db, claim, ms);
    if (!taken.length) break;
    // One post losing the database must not cut the others short. Its claim ends and the next run asks the platform.
    for (const result of await Promise.allSettled(taken.map(post => publish(db, post, claim, signal)))) {
      if (result.status === 'rejected') console.error('Could not record a post:', result.reason);
      summary[result.status === 'fulfilled' ? result.value : 'waiting']++;
    }
  } while (Date.now() < until);
  return summary;
}

async function publish(db: Db, post: Post, claim: string, signal: AbortSignal): Promise<'published' | 'waiting' | 'failed'> {
  // Every write checks the claim, so a run that lost its post can't change it.
  const mine = and(eq(posts.id, post.id), eq(posts.claim, claim));
  const release = { claim: null, claimed_until: null, updated_at: sql`now()` };
  const fail = async (error: string, cleared: boolean) => {
    await db.update(posts).set({
      state: 'failed', error: error.slice(0, 500), next_at: null, ...release, ...(cleared && { upload: null, upload_started_at: null }),
    }).where(mine);
    return 'failed' as const;
  };
  // Asked to go live by an earlier run, so it may be live whatever goes wrong now.
  let asked = !!post.upload?.asked;
  let startedAt = post.upload_started_at;
  const [account] = await db.select().from(accounts).where(eq(accounts.id, post.account_id)) as Account[];
  try {
    if (account.disabled && !asked) return await fail('This channel is disabled. Turn it back on, then retry.', false);
    if (account.reconnect) return await fail(`This channel is signed out. Reconnect it, then retry.${asked ? ' The post may already be live; retrying checks first.' : ''}`, false);
    const token = await accessToken(db, account);
    const proof = account.platform === 'facebook' || account.platform === 'instagram' ? await metaProof(db, account, token) : '';
    const job: Job = {
      account: account.external_id, username: account.username, token, proof, title: post.title, caption: post.caption,
      visibility: post.visibility, madeWithAi: post.made_with_ai, options: post.options, mediaUrl: readable(post.media_url),
      // As stored: Instagram downloads it itself.
      cover: post.cover_url === null ? null : { url: post.cover_url, ms: post.cover_ms },
      upload: post.upload, startedAt: post.upload_started_at, signal,
      async save(upload) {
        startedAt = new Date();
        const { count } = await db.update(posts).set({ upload, upload_started_at: startedAt, updated_at: sql`now()` }).where(mine);
        if (!count) throw new Error('Another run took over this post');
        if (upload.asked) asked = true;
      },
    };
    const done = await PLATFORMS[account.platform](job);
    if (!done) {
      // Meta finishes a reel within minutes. After a day it won't, and only a person can tell what happened.
      if (startedAt && Date.now() - startedAt.getTime() > 86_400_000) {
        return await fail('The platform never finished this video. Check the channel before retrying.', false);
      }
      await db.update(posts).set({ next_at: sql`now() + interval '30 seconds'`, ...release }).where(mine);
      return 'waiting';
    }
    // Before saving that it is out: after a crash here, the next run finds the live post and sets the cover again.
    const note = await setCover(account.platform, job, done.id) ?? done.note ?? null;
    await db.update(posts).set({
      state: 'published', release_id: done.id, release_url: done.url, published_at: sql`now()`, error: note, next_at: null, ...release,
    }).where(mine);
    return 'published';
  } catch (error) {
    if (error instanceof RateLimit) await throttle(db, post.account_id, error.seconds);
    if (error instanceof Refused && (error.failed || !asked)) return fail(error.message, true);
    // The upload stays, so retrying ends here again and only starting over sends it.
    if (error instanceof Unsure) return fail(error.message, false);
    if (error instanceof SignedOut || error instanceof SignInEnded) {
      // Only the sign-in this run used: someone may have reconnected meanwhile.
      await db.update(accounts).set({ reconnect: true, updated_at: sql`now()` }).where(and(
        eq(accounts.id, account.id), eq(sql`coalesce(${accounts.refresh_token}, ${accounts.access_token})`, account.refresh_token ?? account.access_token),
      ));
      return fail(`${error.message} Reconnect the channel, then retry.`, false);
    }
    // Anything else is unclear, so the handle stays: the next attempt asks the platform what happened before sending again.
    const message = reason(error);
    console.error('Publishing', post.id, 'failed:', (error as Error).name, message);
    if (post.attempts + 1 >= ATTEMPTS) return fail(`${message}. Glacier tried ${ATTEMPTS} times. Retrying checks the platform first.`, false);
    await db.update(posts).set({
      attempts: sql`${posts.attempts} + 1`, error: message.slice(0, 500), next_at: sql`now() + ${Math.max(60 * 2 ** (post.attempts + 1), error instanceof RateLimit ? error.seconds : 0)} * interval '1 second'`, ...release,
    }).where(mine);
    return 'waiting';
  }
}

/** Run inside the member's workspace. A crashed first attempt has zero retries.
 * Count it as due after both the lease and any scheduled wait have ended. */
export async function readQueueHealth(tx: Tx) {
  const [summary] = await tx.execute<{
    due: number; retrying: number; failed: number; live: number; oldest_seconds: number | null;
    limited: number; sync_errors: number;
  }>(sql`with waiting as (
    select state, attempts, published_at, p.updated_at,
      -- Sent to the TikTok app, where a person still has to post it.
      a.platform = 'tiktok' and p.options->'tiktok' is null as tiktok_draft,
      case when state in ('queued', 'publishing') then
        greatest(case when state='queued' then publish_at else coalesce(next_at,publish_at) end,
                 claimed_until, l.limited_until) end as due_at
    from posts p join accounts a on a.id=p.account_id left join channel_limits l on l.account_id=p.account_id
    where state in ('queued','publishing') or
      (state='failed' and p.updated_at >= now()-interval '24 hours') or
      (state='published' and published_at >= now()-interval '24 hours'))
    select count(*) filter (where due_at <= now())::int as due,
      count(*) filter (where state='publishing' and attempts>0)::int as retrying,
      count(*) filter (where state='failed')::int as failed,
      count(*) filter (where state='published' and not tiktok_draft)::int as live,
      extract(epoch from now()-min(due_at) filter (where due_at <= now()))::int as oldest_seconds,
      (select count(*)::int from channel_limits where limited_until > now()) as limited,
      (select count(distinct account_id)::int from channel_jobs where failures>0) as sync_errors
    from waiting`);
  return summary;
}
