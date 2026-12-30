import { accessToken, metaProof } from '@glacier/accounts';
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
async function published(sql) {
  const posts = await sql`
    select id, account_id, publish_at, coalesce(published_at, publish_at) as out_at, title, media_url, release_id as "releaseId", release_url as "releaseURL", video_id as "videoId",
      first_comment as "firstComment" from posts
    where state = 'published' and publish_at between now() - interval '31 days' and now()
      and (release_id is not null or release_url is not null)`;
  // A library video's file is deleted soon after it was posted. Its thumbnail stays.
  const stills = new Map((await sql`select unnest(post_ids) as id, thumbnail_url from videos
    where preview_url is null and thumbnail_url is not null`).map(v => [v.id, v.thumbnail_url]));
  return Map.groupBy(posts.map(p => ({ ...p, media_url: stills.get(p.id) ?? p.media_url, publishDate: p.publish_at.toISOString() })), p => p.account_id);
}

// A post gets a first comment if it went out after this. One written for the post only needs the account to be on.
const firstFrom = (s, post) => post.firstComment ? s.enabled_at : s.first_enabled ? s.first_since : null;

// Facebook and Instagram take one request per post, so their older posts wait for a full pass over the last 30 days.
// YouTube lists a whole channel at once.
async function ingest(sql, s, api, recent, now, until) {
  for (const post of recent.values()) {
    const from = firstFrom(s, post);
    if (!post.newest || !post.released || !from || !(new Date(post.publishedAt) > from)) continue;
    await sql`insert into comments (channel_id, post_id, video_id, occurred_at)
      values (${s.channel_id}, ${post.id}, ${post.videoId}, ${post.publishedAt}) on conflict do nothing`;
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
      await sql`insert into comments (channel_id, post_id, video_id, external_id, thread_id, occurred_at, author_id, body, state)
        values (${s.channel_id}, ${post.id}, ${post.videoId}, ${comment.id}, ${comment.threadId}, ${comment.publishedAt},
          ${comment.own ? s.account_id : null}, ${own ?? ''}, ${comment.own ? 'own' : 'pending'}) on conflict do nothing`;
    }
  }
  // What the inbox shows for each post, also on comments loaded before.
  const labels = [...recent.values()].map(({ id, title, preview }) => ({ id, title, preview }));
  await sql`update comments c set post_title = p.title, post_preview = p.preview
    from jsonb_to_recordset(${sql.json(labels)}) p(id text, title text, preview text)
    where c.channel_id = ${s.channel_id} and c.post_id = p.id and (c.post_title, c.post_preview) is distinct from (p.title, p.preview)`;
  await sql`update comment_settings set last_poll_at = ${now}, last_full_at = ${full ? now : s.last_full_at} where channel_id = ${s.channel_id}`;
}

async function generate(sql, until) {
  const videos = await sql`select v.id, t.niche_id, coalesce(v.narration, v.script) as narration
    from videos v join tips t on t.id = v.tip_id
    where coalesce(v.narration, v.script) is not null and v.status <> 'failed'
      -- A bank is only used by posts that name their video, so one whose posts don't has no use for it.
      and (v.post_ids = '{}' or exists (select 1 from posts p where p.video_id = v.id))
      and exists (select 1 from channels c join comment_settings s on c.id = s.channel_id
        where c.niche_id = t.niche_id and s.mode <> 'off' and (v.created_at >= s.enabled_at
          or v.status = 'drafted' or v.scheduled_at > now()))
      and not exists (select 1 from comment_templates b where b.video_id = v.id and b.niche_id = t.niche_id)
    order by v.created_at desc limit 10`;
  for (const video of videos) {
    if (Date.now() > until) return;
    let draft;
    try {
      draft = await draftBank(video.narration);
    } catch {
      console.error('Could not draft comment bank for video', video.id);
      continue;
    }
    await sql`insert into comment_templates (niche_id, video_id, first_comment, replies, approved_at)
      values (${video.niche_id}, ${video.id}, ${draft.first_comment}, ${sql.json(draft.replies)},
        case when ${draft.autoApprove} then now() end) on conflict do nothing`;
  }
}

// Fills the inbox's reply box. Never sends: only a person moves a comment out of review.
async function suggest(sql, until) {
  // Newest first, and workspaces take turns so a busy one can't use up every run. Those out of allowance wait for next month.
  const waiting = await sql`select c.id, c.body, ch.platform, coalesce(nullif(n.brand_name, ''), n.name) as brand, n.workspace_id,
      coalesce(v.narration, v.script) as script,
      (select json_agg(json_build_object('from', case when t.state in ('sent', 'own') then 'brand' else 'viewer' end, 'text', t.body) order by t.occurred_at)
        from comments t where t.channel_id = c.channel_id and (t.external_id = c.thread_id or t.thread_id = c.thread_id)
          and t.occurred_at < c.occurred_at and t.body <> '') as thread
    from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
      join workspaces w on w.id = n.workspace_id left join chat_spend s on s.workspace_id = w.id and s.month = date_trunc('month', now())
    where c.state = 'review' and c.external_id is not null and c.response is null and c.body <> '' and not c.no_suggestion
      and (w.studio or coalesce(s.usd, 0) < w.ai_budget)
    order by row_number() over (partition by w.id order by c.created_at desc), c.created_at desc limit 20`;
  for (const c of waiting) {
    if (Date.now() > until) return;
    try {
      const reply = await suggestReply({ comment: c.body, thread: c.thread ?? [], brand: c.brand, platform: c.platform, script: c.script, budget: budget(sql, c.workspace_id) });
      if (!reply) {
        await sql`update comments set no_suggestion = true where id = ${c.id}`;
        continue;
      }
      // Skip if someone answered it, or the viewer edited it, while this was being written.
      await sql`update comments set response = ${reply} where id = ${c.id} and state = 'review' and response is null and body = ${c.body}`;
    } catch (error) {
      console.error('Could not suggest a reply for comment', c.id, error.message);
    }
  }
}

const connectionError = 'Check the account connection, comment permissions and account mapping.';

// Read the account again for every run, and never substitute another one after a reconnect.
async function linked(sql, channel) {
  const [account] = await sql`select * from accounts
    where id = ${channel.integration_id} and platform = ${channel.platform}
      and disconnected_at is null and not disabled and not reconnect
      and (${channel.account_id}::text is null or external_id = ${channel.account_id})`;
  return account;
}

// YouTube access lasts an hour, so accessToken renews and stores it when needed. Page tokens don't expire.
async function connect(sql, account) {
  const token = await accessToken(sql, account);
  const proof = account.platform === 'youtube' ? '' : await metaProof(sql, account, token);
  return provider(account.platform, { accountId: account.external_id, token, proof });
}

// The sealed sign-in that only changes when someone reconnects, unlike YouTube's hourly access token.
const lasting = account => account.platform === 'youtube' ? account.refresh_token : account.access_token;

// A brand's channels share their comment settings, so a new one gets those of the others, from now on. While they still
// differ, it stays off until someone saves the brand's settings. A brand's first channel goes live with both switches off:
// comments load and people can answer them, but nothing is sent that nobody wrote for it.
async function joinBrand(sql, c) {
  try {
    await sql`update comment_settings s set mode = b.mode, first_enabled = b.first, replies_enabled = b.replies, daily_limit = b.daily_limit, updated_at = now(),
        enabled_at = case when b.mode <> 'off' then now() end, first_since = case when b.first then now() end, replies_since = case when b.replies then now() end
      from (select coalesce(min(o.mode), 'live') as mode, coalesce(bool_and(o.first_enabled), false) as first,
          coalesce(bool_and(o.replies_enabled), false) as replies, coalesce(min(o.daily_limit), 30) as daily_limit
        from comment_settings o join channels c on c.id = o.channel_id where c.niche_id = ${c.niche_id} and c.id <> ${c.id}
        having count(distinct (o.mode, o.first_enabled, o.replies_enabled, o.daily_limit)) <= 1) b
      where s.channel_id = ${c.id}`;
  } catch (error) {
    // Another workspace already answers this account's comments, so here it stays off.
    if (error.constraint_name !== 'comment_settings_active') throw error;
  }
}

async function registered(sql) {
  const channels = await sql`select c.id, c.niche_id, c.platform, c.integration_id, s.account_id, s.error
    from channels c left join comment_settings s on s.channel_id = c.id`;
  const connected = [];
  for (const c of channels) {
    const account = await linked(sql, c);
    if (!account) {
      if (c.account_id && c.error !== connectionError) {
        await sql`update comment_settings set error = ${connectionError} where channel_id = ${c.id}`;
      }
      continue;
    }
    if (!c.account_id) {
      try {
        await connect(sql, account);
      } catch (error) {
        console.error('Could not verify native account for integration', account.id, error.status, error.code);
        continue;
      }
      await sql`insert into comment_settings (channel_id, account_id) values (${c.id}, ${account.external_id}) on conflict do nothing`;
      await joinBrand(sql, c);
    }
    if (c.error === connectionError) {
      await sql`update comment_settings set error = null where channel_id = ${c.id} and error = ${c.error}`;
    }
    connected.push(c.id);
  }
  return connected;
}

async function run(sql, until) {
  const connected = await registered(sql);
  await sql`update comments set state = 'unknown', error = 'Interrupted send. Check the platform.', updated_at = now()
    where state = 'sending' and updated_at < now() - interval '10 minutes'`;
  await sql`delete from comments where created_at < now() - interval '30 days'`;
  // 10 minutes leaves room for jitter in the timer's 15, and stops the run after each post from reading everything again.
  // Longest waiting first, so running out of time doesn't always skip the same channels.
  const channels = await sql`select s.*, n.workspace_id, c.integration_id, c.platform, c.niche_id,
      (s.last_poll_at is null or s.last_poll_at <= now() - interval '10 minutes') as poll_due,
      exists (select 1 from comments j where j.channel_id = s.channel_id and j.state in ('pending','ready')) as queued
    from comment_settings s join channels c on c.id = s.channel_id join niches n on n.id = c.niche_id
    join publication_control p on p.workspace_id = n.workspace_id where s.channel_id = any(${connected}::uuid[]) and s.mode <> 'off'
      and (s.limited_until is null or s.limited_until <= now())
      and not p.comments_paused order by s.last_sync_at nulls first`;
  if (!channels.length) return;
  const releases = await published(sql);
  // ponytail: one run handles hundreds of channels. Past that they are read less often, never skipped; then start one run per workspace.
  const enough = until - SUGGEST_MS;
  await inLanes(channels, LANES, enough, async channel => {
    const key = channel.integration_id;
    const posts = releases.get(key) ?? [];
    const firstDue = posts.some(p => {
      const from = firstFrom(channel, p);
      // A post from before the last sync has its row already, and `queued` says whether that one still waits.
      return !!from && Date.parse(p.publishDate) > +from && !(channel.last_sync_at - p.out_at > 10 * 60_000);
    });
    if (!firstDue && !channel.queued && !channel.poll_due) return;
    // Before trying, so a channel that fails or runs out of time doesn't go first again.
    await sql`update comment_settings set last_sync_at = now() where channel_id = ${channel.channel_id}`;
    try {
      const account = await linked(sql, channel);
      if (!account) {
        await sql`update comment_settings set error = ${connectionError} where channel_id = ${channel.channel_id}`;
        return;
      }
      const api = await connect(sql, account);
      // A slow batch can outlive a disconnect or a new sign-in. A routine YouTube renewal is neither.
      api.stillConnected = async () => {
        const current = await linked(sql, channel);
        return !!current && lasting(current) === lasting(account);
      };
      const now = new Date();
      const recent = new Map();
      for (const [index, post] of (await api.recent()).entries()) {
        const release = posts.find(p => samePost(channel.platform, post, p));
        recent.set(post.id, { ...post, newest: index < 5, videoId: release?.videoId ?? null, released: !!release,
          title: title(release?.title || post.text), preview: release?.media_url ?? null, firstComment: release?.firstComment ?? '' });
      }
      await ingest(sql, channel, api, recent, now, enough);
      const jobs = await sql`select * from comments where channel_id = ${channel.channel_id}
        and state in ('pending','ready') order by external_id is not null, created_at limit 100`;
      let failed = false;
      for (const job of jobs) {
        if (Date.now() > enough) break;
        try {
          const canonical = [...recent.values()].find(p => p.aliases?.includes(job.post_id));
          if (canonical && !recent.has(job.post_id)) job.post_id = canonical.id;
          await dispatch(sql, channel, api, job, recent);
        } catch (error) {
          if (error.limited) throw error;
          failed = true;
          console.error('Comment processing failed', job.id);
        }
      }
      await sql`update comment_settings set error = ${failed ? 'Some comments could not be checked. Retrying on the next sweep.' : null}
        where channel_id = ${channel.channel_id}`;
    } catch (error) {
      if (error.limited) {
        await sql`update comment_settings set limited_until = now() + interval '1 hour',
          error = 'Platform quota reached. Waiting an hour before retrying.' where channel_id = ${channel.channel_id}`;
        return;
      }
      console.error('Native sync failed for integration', key, error.message);
      await sql`update comment_settings set error = 'Native sync failed. Check account access and quota.' where channel_id = ${channel.channel_id}`;
    }
  });
  await suggest(sql, until);
  await generate(sql, until);
}

/**
 * Loads new comments, then sends first comments and approved replies. Starts nothing new after `until` (ms).
 * Two runs at once could answer a viewer twice, so a second one leaves right away and returns false. The lock lives in its
 * own transaction: it ends with the run, and the timeout frees it if the run was cut off.
 */
export const syncComments = (sql, until) => sql.begin(async lock => {
  await lock`set local idle_in_transaction_session_timeout = '6min'`;
  const [{ free }] = await lock`select pg_try_advisory_xact_lock(hashtext('glacier-comments')) as free`;
  if (free) await run(sql, until);
  return free;
});
