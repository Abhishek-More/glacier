import { claimChannel, finishChannel, throttle } from '@glacier/accounts/jobs';
import { accessToken, metaProof } from '@glacier/accounts';
import { and, between, eq, exists, getColumns, inArray, isNotNull, isNull, lt, lte, ne, or, reason, refusal, sql } from '@glacier/database';
import { accounts, channels, comment_settings, comment_templates, comments, niches, posts, publication_control, videos } from '@glacier/database/schema';
import { json } from '../history.mjs';
import { inLanes } from '../lanes.mjs';
import { title } from '../native-posts.mjs';
import { provider } from './providers.mjs';
import { draftBank, suggestReply } from './ai.mjs';
import { budget } from './budget.mjs';
import { dispatch } from './dispatch.mjs';

const HOUR = 3_600_000;
const MONTH = 30 * 24 * HOUR;
const FULL_PASS = 4 * HOUR;
// Kept back from loading and sending, so suggested replies are written even when there are more channels than time.
const SUGGEST_MS = 30_000;
// Channels worked through at the same time. Sending holds a database connection, so keep this below systemDb()'s in apps/dashboard/lib/db.ts.
const LANES = 4;

function samePost(platform, post, release) {
  if (post.id === release.releaseId || post.aliases?.includes(release.releaseId)) return true;
  const url = URL.parse(release.releaseURL);
  if (!url) return false;
  const parts = url.pathname.split('/').filter(Boolean);
  if (platform === 'youtube') return (url.searchParams.get('v') || parts.at(-1)) === post.id;
  if (platform === 'instagram') return !!parts[1] && parts[1] === URL.parse(post.url)?.pathname.split('/')[2];
  // Facebook identifies a Page post as pageId_postId; the saved link may be to its attached video instead.
  const target = url.searchParams.get('v') || url.searchParams.get('story_fbid') || parts.at(-1);
  return !!target && (post.aliases?.includes(target) || post.id.split('_').at(-1) === target || post.id.split('_').at(-1) === release.releaseId ||
    URL.parse(post.url)?.pathname.split('/').filter(Boolean).at(-1) === target);
}

// Posts that went out in the last 31 days, by account id.
async function published(db) {
  const rows = await db.select({
    id: posts.id, account_id: posts.account_id, publish_at: posts.publish_at,
    out_at: sql`coalesce(${posts.published_at}, ${posts.publish_at})`.mapWith(posts.publish_at), title: posts.title, media_url: posts.media_url,
    releaseId: posts.release_id, releaseURL: posts.release_url, videoId: posts.video_id, firstComment: posts.first_comment,
  }).from(posts).where(and(eq(posts.state, 'published'), between(posts.publish_at, sql`now() - interval '31 days'`, sql`now()`),
    or(isNotNull(posts.release_id), isNotNull(posts.release_url))));
  // A library video's file is deleted soon after it was posted. Its thumbnail stays.
  const stills = new Map((await db.select({ id: sql`unnest(${videos.post_ids})`, thumbnail_url: videos.thumbnail_url }).from(videos)
    .where(and(isNull(videos.preview_url), isNotNull(videos.thumbnail_url)))).map(v => [v.id, v.thumbnail_url]));
  return Map.groupBy(rows.map(p => ({ ...p, media_url: stills.get(p.id) ?? p.media_url, publishDate: p.publish_at.toISOString() })), p => p.account_id);
}

// A post gets a first comment if it went out after this. One written for the post only needs the account to be on.
const firstFrom = (s, post) => post.firstComment ? s.enabled_at : s.first_enabled ? s.first_since : null;

// Facebook and Instagram take one request per post, so their older posts wait for a full pass over the last 30 days.
// YouTube lists a whole channel at once.
async function ingest(db, s, api, recent, now, until) {
  for (const post of recent.values()) {
    const from = firstFrom(s, post);
    if (!post.newest || !post.released || !from || !(new Date(post.publishedAt) > from)) continue;
    await db.insert(comments).values({ channel_id: s.channel_id, post_id: post.id, video_id: post.videoId, occurred_at: post.publishedAt }).onConflictDoNothing();
  }
  if (!s.poll_due) return;
  const full = !s.last_full_at || now - s.last_full_at >= FULL_PASS;
  // Overlap for delayed indexing; uniqueness prevents a second row after a partial page or crash.
  const since = new Date(Math.max(now - MONTH, +(full ? s.last_full_at ?? 0 : s.last_poll_at) - 5 * 60_000));
  const posts = [...recent.values()].filter(p => full || p.newest || s.platform === 'youtube').map(p => p.id);
  if (posts.length) {
    for await (const comment of api.threads(since, posts, full)) {
      // Not marked as read, so the next run reads it again. The other channels go first then.
      if (Date.now() > until) return;
      const post = recent.get(comment.postId);
      if (!post || !comment.id) continue;
      // Facebook leaves the author out of most viewers' comments, but never out of the Page's own.
      // Ours are kept to show the conversation. What Glacier sent already has its row.
      const own = comment.own ? comment.text?.replaceAll('\0', '').trim().slice(0, 10000) : null;
      if (own === '' || own === undefined) continue;
      await db.insert(comments).values({
        channel_id: s.channel_id, post_id: post.id, video_id: post.videoId, external_id: comment.id, thread_id: comment.threadId, occurred_at: comment.publishedAt,
        author_id: comment.own ? s.account_id : null, body: own ?? '', state: comment.own ? 'own' : 'pending',
      }).onConflictDoNothing();
    }
  }
  // What the inbox shows for each post, also on comments loaded before.
  const labels = [...recent.values()].map(({ id, title, preview }) => ({ id, title, preview }));
  await db.execute(sql`update comments c set post_title = p.title, post_preview = p.preview
    from jsonb_to_recordset(${json(labels)}) p(id text, title text, preview text)
    where c.channel_id = ${s.channel_id} and c.post_id = p.id and (c.post_title, c.post_preview) is distinct from (p.title, p.preview)`);
  await configure(db, s.channel_id, { last_poll_at: now, last_full_at: full ? now : s.last_full_at });
}

async function generate(db, until) {
  const waiting = await db.execute(sql`select v.id, t.niche_id, coalesce(v.narration, v.script) as narration
    from videos v join tips t on t.id = v.tip_id
    where coalesce(v.narration, v.script) is not null and v.status <> 'failed'
      -- A bank is only used by posts that name their video, so one whose posts don't has no use for it.
      and (v.post_ids = '{}' or exists (select 1 from posts p where p.video_id = v.id))
      and exists (select 1 from channels c join comment_settings s on c.id = s.channel_id
        where c.niche_id = t.niche_id and s.mode <> 'off' and (v.created_at >= s.enabled_at
          or v.status = 'drafted' or v.scheduled_at > now()))
      and not exists (select 1 from comment_templates b where b.video_id = v.id and b.niche_id = t.niche_id)
    order by v.created_at desc limit 10`);
  for (const video of waiting) {
    if (Date.now() > until) return;
    let draft;
    try {
      draft = await draftBank(video.narration);
    } catch {
      console.error('Could not draft comment bank for video', video.id);
      continue;
    }
    await db.insert(comment_templates).values({
      niche_id: video.niche_id, video_id: video.id, first_comment: draft.first_comment, replies: draft.replies, approved_at: draft.autoApprove ? sql`now()` : null,
    }).onConflictDoNothing();
  }
}

// Fills the inbox's reply box. Never sends: only a person moves a comment out of review.
async function suggest(db, until) {
  // Newest first, and workspaces take turns so a busy one can't use up every run. Those out of allowance wait for next month.
  const waiting = await db.execute(sql`select c.id, c.body, ch.platform, coalesce(nullif(n.brand_name, ''), n.name) as brand, n.workspace_id,
      coalesce(v.narration, v.script) as script,
      (select json_agg(json_build_object('from', case when t.state in ('sent', 'own') then 'brand' else 'viewer' end, 'text', t.body) order by t.occurred_at)
        from comments t where t.channel_id = c.channel_id and (t.external_id = c.thread_id or t.thread_id = c.thread_id)
          and t.occurred_at < c.occurred_at and t.body <> '') as thread
    from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
      join workspaces w on w.id = n.workspace_id left join chat_spend s on s.workspace_id = w.id and s.month = date_trunc('month', now())
    where c.state = 'review' and c.external_id is not null and c.response is null and c.body <> '' and not c.no_suggestion
      and (w.studio or coalesce(s.usd, 0) < w.ai_budget)
    order by row_number() over (partition by w.id order by c.created_at desc), c.created_at desc limit 20`);
  for (const c of waiting) {
    if (Date.now() > until) return;
    try {
      const reply = await suggestReply({ comment: c.body, thread: c.thread ?? [], brand: c.brand, platform: c.platform, script: c.script, budget: budget(db, c.workspace_id) });
      if (!reply) {
        await db.update(comments).set({ no_suggestion: true }).where(eq(comments.id, c.id));
        continue;
      }
      // Skip if someone answered it, or the viewer edited it, while this was being written.
      await db.update(comments).set({ response: reply })
        .where(and(eq(comments.id, c.id), eq(comments.state, 'review'), isNull(comments.response), eq(comments.body, c.body)));
    } catch (error) {
      console.error('Could not suggest a reply for comment', c.id, reason(error));
    }
  }
}

const connectionError = 'Check the account connection, comment permissions and account mapping.';

const configure = (db, channel, values) => db.update(comment_settings).set(values).where(eq(comment_settings.channel_id, channel));

// Read the account again for every run, and never substitute another one after a reconnect.
async function linked(db, channel) {
  const [account] = await db.select().from(accounts).where(and(
    eq(accounts.id, channel.integration_id), eq(accounts.platform, channel.platform),
    isNull(accounts.disconnected_at), eq(accounts.disabled, false), eq(accounts.reconnect, false),
    channel.account_id === null ? undefined : eq(accounts.external_id, channel.account_id),
  ));
  return account;
}

// YouTube access lasts an hour, so accessToken renews and stores it when needed. Page tokens don't expire.
async function connect(db, account) {
  const token = await accessToken(db, account);
  const proof = account.platform === 'youtube' ? '' : await metaProof(db, account, token);
  return provider(account.platform, { accountId: account.external_id, token, proof });
}

// The sealed sign-in that only changes when someone reconnects, unlike YouTube's hourly access token.
const lasting = account => account.platform === 'youtube' ? account.refresh_token : account.access_token;

// A brand's channels share their comment settings, so a new one gets those of the others, from now on. While they still
// differ, it stays off until someone saves the brand's settings. A brand's first channel goes live with both switches off:
// comments load and people can answer them, but nothing is sent that nobody wrote for it.
async function joinBrand(db, c) {
  try {
    await db.execute(sql`update comment_settings s set mode = b.mode, first_enabled = b.first, replies_enabled = b.replies, daily_limit = b.daily_limit, updated_at = now(),
        enabled_at = case when b.mode <> 'off' then now() end, first_since = case when b.first then now() end, replies_since = case when b.replies then now() end
      from (select coalesce(min(o.mode), 'live') as mode, coalesce(bool_and(o.first_enabled), false) as first,
          coalesce(bool_and(o.replies_enabled), false) as replies, coalesce(min(o.daily_limit), 30) as daily_limit
        from comment_settings o join channels c on c.id = o.channel_id where c.niche_id = ${c.niche_id} and c.id <> ${c.id}
        having count(distinct (o.mode, o.first_enabled, o.replies_enabled, o.daily_limit)) <= 1) b
      where s.channel_id = ${c.id}`);
  } catch (error) {
    // Another workspace already answers this account's comments, so here it stays off.
    if (refusal(error)?.constraint_name !== 'comment_settings_active') throw error;
  }
}

async function registered(db) {
  const all = await db.select({
    id: channels.id, niche_id: channels.niche_id, platform: channels.platform, integration_id: channels.integration_id,
    account_id: comment_settings.account_id, error: comment_settings.error,
  }).from(channels).leftJoin(comment_settings, eq(comment_settings.channel_id, channels.id))
    // Glacier only posts to TikTok. Without a row in comment_settings, a channel has no part in comments anywhere.
    .where(ne(channels.platform, 'tiktok'));
  const connected = [];
  for (const c of all) {
    const account = await linked(db, c);
    if (!account) {
      if (c.account_id && c.error !== connectionError) await configure(db, c.id, { error: connectionError });
      continue;
    }
    if (!c.account_id) {
      try {
        await connect(db, account);
      } catch (error) {
        console.error('Could not verify native account for integration', account.id, error.status, (refusal(error) ?? error).code);
        continue;
      }
      await db.insert(comment_settings).values({ channel_id: c.id, account_id: account.external_id }).onConflictDoNothing();
      await joinBrand(db, c);
    }
    if (c.error === connectionError) {
      await db.update(comment_settings).set({ error: null }).where(and(eq(comment_settings.channel_id, c.id), eq(comment_settings.error, c.error)));
    }
    connected.push(c.id);
  }
  return connected;
}

async function run(db, until) {
  const connected = await exclusive(db, 'glacier-comment-registration', () => registered(db));
  if (!connected) return false;
  await db.update(comments).set({ state: 'unknown', error: 'Interrupted send. Check the platform.', updated_at: sql`now()` })
    .where(and(eq(comments.state, 'sending'), lt(comments.updated_at, sql`now() - interval '10 minutes'`)));
  await db.delete(comments).where(lt(comments.created_at, sql`now() - interval '30 days'`));
  // 10 minutes leaves room for jitter in the timer's 15, and stops the run after each post from reading everything again.
  // Longest waiting first, so running out of time doesn't always skip the same channels.
  const waits = inArray(comments.state, ['pending', 'ready']);
  const active = await db.select({
    ...getColumns(comment_settings), workspace_id: niches.workspace_id, integration_id: channels.integration_id, platform: channels.platform, niche_id: channels.niche_id,
    poll_due: sql`(${comment_settings.last_poll_at} is null or ${comment_settings.last_poll_at} <= now() - interval '10 minutes')`,
    queued: exists(db.select({ id: comments.id }).from(comments).where(and(eq(comments.channel_id, comment_settings.channel_id), waits))),
  }).from(comment_settings).innerJoin(channels, eq(channels.id, comment_settings.channel_id)).innerJoin(niches, eq(niches.id, channels.niche_id))
    .innerJoin(publication_control, eq(publication_control.workspace_id, niches.workspace_id))
    .where(and(inArray(comment_settings.channel_id, connected), ne(comment_settings.mode, 'off'),
      or(isNull(comment_settings.limited_until), lte(comment_settings.limited_until, sql`now()`)), eq(publication_control.comments_paused, false)))
    .orderBy(sql`${comment_settings.last_sync_at} nulls first`);
  if (!active.length) return;
  const releases = await published(db);
  // ponytail: one run handles hundreds of channels. Past that they are read less often, never skipped; then start one run per workspace.
  const enough = until - SUGGEST_MS;
  await inLanes(active, LANES, enough, async channel => {
    const key = channel.integration_id;
    const released = releases.get(key) ?? [];
    const firstDue = released.some(p => {
      const from = firstFrom(channel, p);
      // A post from before the last sync has its row already, and `queued` says whether that one still waits.
      return !!from && Date.parse(p.publishDate) > +from && !(channel.last_sync_at - p.out_at > 10 * 60_000);
    });
    if (!firstDue && !channel.queued && !channel.poll_due) return;
    const lease = await claimChannel(db, key, 'comments', firstDue || channel.queued);
    if (!lease) return;
    let unsuccessful = true;
    // Before trying, so a channel that fails or runs out of time doesn't go first again.
    await configure(db, channel.channel_id, { last_sync_at: sql`now()` });
    try {
      const account = await linked(db, channel);
      if (!account) {
        await configure(db, channel.channel_id, { error: connectionError });
        return;
      }
      const api = await connect(db, account);
      // A slow batch can outlive a disconnect or a new sign-in. A routine YouTube renewal is neither.
      api.stillConnected = async () => {
        const current = await linked(db, channel);
        return !!current && lasting(current) === lasting(account);
      };
      const now = new Date();
      const recent = new Map();
      for (const [index, post] of (await api.recent()).entries()) {
        const release = released.find(p => samePost(channel.platform, post, p));
        recent.set(post.id, { ...post, newest: index < 5, videoId: release?.videoId ?? null, released: !!release,
          title: title(release?.title || post.text), preview: release?.media_url ?? null, firstComment: release?.firstComment ?? '' });
      }
      await ingest(db, channel, api, recent, now, enough);
      const jobs = await db.select().from(comments).where(and(eq(comments.channel_id, channel.channel_id), waits))
        .orderBy(isNotNull(comments.external_id), comments.created_at).limit(100);
      let failed = false;
      for (const job of jobs) {
        if (Date.now() > enough) break;
        try {
          const canonical = [...recent.values()].find(p => p.aliases?.includes(job.post_id));
          if (canonical && !recent.has(job.post_id)) job.post_id = canonical.id;
          await dispatch(db, channel, api, job, recent);
        } catch (error) {
          if (error.limited) throw error;
          failed = true;
          console.error('Comment processing failed', job.id);
        }
      }
      unsuccessful = failed;
      await configure(db, channel.channel_id, { error: failed ? 'Some comments could not be checked. Retrying on the next sweep.' : null });
    } catch (error) {
      if (error.limited) {
        if (error.status === 429) await throttle(db, key, error.retrySeconds);
        await configure(db, channel.channel_id, {
          limited_until: sql`now() + interval '1 hour'`, error: 'Platform quota reached. Waiting an hour before retrying.',
        });
        return;
      }
      console.error('Native sync failed for integration', key, reason(error));
      await configure(db, channel.channel_id, { error: 'Native sync failed. Check account access and quota.' });
    } finally {
      await finishChannel(db, lease, unsuccessful, 10);
    }
  });
  await exclusive(db, 'glacier-comment-suggestions', async () => {
    await suggest(db, until);
    await generate(db, until);
  });
  return true;
}

// Shared setup and AI generation still need one owner. Network polling and dispatch use per-channel leases.
const exclusive = (db, name, work) => db.transaction(async lock => {
  await lock.execute(sql`set local idle_in_transaction_session_timeout = '6min'`);
  const [{ free }] = await lock.execute(sql`select pg_try_advisory_xact_lock(hashtext(${name})) as free`);
  if (free) return work();
});

export const syncComments = run;
