import { accessToken } from '@glacier/accounts';
import { provider } from './providers.mjs';
import { draftBank, suggestReply } from './ai.mjs';
import { budget } from './budget.mjs';
import { dispatch } from './dispatch.mjs';

const HOUR = 3_600_000;
const MONTH = 30 * 24 * HOUR;
const FULL_PASS = 4 * HOUR;

// Webhooks are a notification, never authority to publish. Persist before acknowledging;
// fetch the actual text, timestamp, owner and parent from Meta in dispatch.
export async function enqueue(sql, events) {
  if (!events.length) return;
  await sql`insert into comments (channel_id, post_id, external_id)
    select s.channel_id, e."postId", e."commentId"
    from jsonb_to_recordset(${sql.json(events)}) e(platform text, "accountId" text, "postId" text, "commentId" text)
    join comment_settings s on s.account_id = e."accountId"
    join channels c on c.id = s.channel_id and c.platform = e.platform
    where s.mode <> 'off' on conflict do nothing`;
}

function samePost(platform, post, release) {
  if (post.id === release.releaseId || post.aliases?.includes(release.releaseId)) return true;
  const url = URL.parse(release.releaseURL);
  if (!url) return false;
  const parts = url.pathname.split('/').filter(Boolean);
  if (platform === 'youtube') return (url.searchParams.get('v') || parts.at(-1)) === post.id;
  if (platform === 'instagram') return !!parts[1] && parts[1] === URL.parse(post.url)?.pathname.split('/')[2];
  // Facebook webhooks identify a Page post as pageId_postId; the saved link may be to its attached video instead.
  const target = url.searchParams.get('v') || url.searchParams.get('story_fbid') || parts.at(-1);
  return !!target && (post.aliases?.includes(target) || post.id.split('_').at(-1) === target || post.id.split('_').at(-1) === release.releaseId ||
    URL.parse(post.url)?.pathname.split('/').filter(Boolean).at(-1) === target);
}

// Posts that went out in the last 31 days, by account id.
async function published(sql) {
  const posts = await sql`
    select id, account_id, publish_at, release_id as "releaseId", release_url as "releaseURL", video_id as "videoId" from posts
    where state = 'published' and publish_at between now() - interval '31 days' and now()
      and (release_id is not null or release_url is not null)`;
  return Map.groupBy(posts.map(p => ({ ...p, publishDate: p.publish_at.toISOString() })), p => p.account_id);
}

// Returns when every post from the last 30 days was last checked. Facebook takes one request per post,
// so its older posts wait for a full pass. YouTube lists a whole channel at once.
async function ingest(sql, s, api, recent, now, lastFull) {
  if (s.status === 'active' && s.first_enabled && s.first_since) {
    for (const post of recent.values()) {
      if (!post.newest || !post.released || !(new Date(post.publishedAt) > s.first_since)) continue;
      await sql`insert into comments (channel_id, post_id, video_id, occurred_at)
        values (${s.channel_id}, ${post.id}, ${post.videoId}, ${post.publishedAt}) on conflict do nothing`;
    }
  }
  if (!s.poll_due) return lastFull;
  const full = !lastFull || now - lastFull >= FULL_PASS;
  // Overlap for delayed indexing; uniqueness prevents a second row after a partial page or crash.
  const since = new Date(Math.max(now - MONTH, +(full ? lastFull ?? 0 : s.last_poll_at) - 5 * 60_000));
  const posts = [...recent.values()].filter(p => full || p.newest || s.platform === 'youtube').map(p => p.id);
  if (posts.length) {
    for await (const comment of api.threads(since, posts)) {
      const post = recent.get(comment.postId);
      if (!post || !comment.id || !comment.authorId || comment.authorId === s.account_id) continue;
      await sql`insert into comments (channel_id, post_id, video_id, external_id, occurred_at)
        values (${s.channel_id}, ${post.id}, ${post.videoId}, ${comment.id}, ${comment.publishedAt}) on conflict do nothing`;
    }
  }
  await sql`update comment_settings set last_poll_at = ${now} where channel_id = ${s.channel_id}`;
  return full ? now : lastFull;
}

async function generate(sql) {
  const videos = await sql`select v.id, t.niche_id, coalesce(v.narration, v.script) as narration
    from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id
    where n.status = 'active' and coalesce(v.narration, v.script) is not null and v.status <> 'failed'
      and exists (select 1 from channels c join comment_settings s on c.id = s.channel_id
        where c.niche_id = t.niche_id and s.mode <> 'off' and (v.created_at >= s.enabled_at
          or v.status = 'drafted' or v.scheduled_at > now()))
      and not exists (select 1 from comment_templates b where b.video_id = v.id and b.niche_id = t.niche_id)
    order by v.created_at desc limit 10`;
  for (const video of videos) {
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
async function suggest(sql, declined) {
  // Newest first, and workspaces take turns so a busy one can't use up every run. Those out of allowance wait for next month.
  const waiting = await sql`select c.id, c.body, ch.platform, coalesce(nullif(n.brand_name, ''), n.name) as brand, n.workspace_id,
      coalesce(v.narration, v.script) as script
    from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
      join workspaces w on w.id = n.workspace_id left join chat_spend s on s.workspace_id = w.id and s.month = date_trunc('month', now())
    where c.state = 'review' and c.external_id is not null and c.response is null and c.body <> ''
      and (w.studio or coalesce(s.usd, 0) < w.ai_budget) and c.id <> all(${[...declined]}::uuid[])
    order by row_number() over (partition by w.id order by c.created_at desc), c.created_at desc limit 20`;
  for (const c of waiting) {
    try {
      const reply = await suggestReply({ comment: c.body, brand: c.brand, platform: c.platform, script: c.script, budget: budget(sql, c.workspace_id) });
      if (!reply) {
        declined.add(c.id);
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
// The second is the old wording, still saved on some channels.
const connectionErrors = [connectionError, 'Check the Postiz connection, comment permissions and account mapping.'];

// Read the account again for every run, and never substitute another one after a reconnect.
async function linked(sql, channel) {
  const [account] = await sql`select * from accounts
    where id = ${channel.postiz_integration_id} and platform = ${channel.platform}
      and disconnected_at is null and not disabled and not reconnect
      and (${channel.account_id}::text is null or external_id = ${channel.account_id})`;
  return account;
}

// YouTube access lasts an hour, so accessToken renews and stores it when needed. Page tokens don't expire.
const connect = async (sql, account) =>
  provider(account.platform, { accountId: account.external_id, token: await accessToken(sql, account) });

// The sealed sign-in that only changes when someone reconnects, unlike YouTube's hourly access token.
const lasting = account => account.platform === 'youtube' ? account.refresh_token : account.access_token;

async function registered(sql) {
  const channels = await sql`select c.id, c.platform, c.postiz_integration_id, s.account_id, s.error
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
    }
    if (connectionErrors.includes(c.error)) {
      await sql`update comment_settings set error = null where channel_id = ${c.id} and error = ${c.error}`;
    }
    connected.push(c.id);
  }
  return connected;
}

// One Railway replica. Cold start and the 15-minute sweep reconcile missed publish
// notifications; ordinary Meta callbacks reuse that snapshot of published posts.
export function worker(sql) {
  let connected = [], releases = new Map();
  const checked = new Set();
  const fullPasses = new Map(); // ponytail: in memory, so a restart rereads 30 days of comments once.
  const declined = new Set(); // Comments the model left blank, so sweeps don't ask again.
  return async function run(reason) {
    const sweep = reason === 'sweep';
    if (sweep) {
      connected = [];
      connected = await registered(sql);
      await sql`update comments set state = 'unknown', error = 'Interrupted send. Check the platform.', updated_at = now()
        where state = 'sending' and updated_at < now() - interval '10 minutes'`;
      await sql`delete from comments where created_at < now() - interval '30 days'`;
    }
    // Comments load even while a brand is paused; only sending needs it active.
    // Every sweep is due: 10 minutes leaves room for jitter, and stops Meta callbacks polling on each event.
    const channels = await sql`select s.*, n.status, n.workspace_id, c.postiz_integration_id, c.platform, c.niche_id,
        c.platform in ('youtube', 'facebook') and
          (s.last_poll_at is null or s.last_poll_at <= now() - interval '10 minutes') as poll_due,
        exists (select 1 from comments j where j.channel_id = s.channel_id and j.state in ('pending','ready')) as queued
      from comment_settings s join channels c on c.id = s.channel_id join niches n on n.id = c.niche_id
      join publication_control p on p.workspace_id = n.workspace_id where s.channel_id = any(${connected}::uuid[]) and s.mode <> 'off'
        and (s.limited_until is null or s.limited_until <= now())
        and not p.paused and not p.comments_paused`;
    if (!channels.length) return;
    if (reason !== 'meta') {
      releases = await published(sql);
      const current = new Set([...releases.values()].flatMap(posts => posts.map(p => p.id)));
      for (const id of checked) if (!current.has(id)) checked.delete(id);
    }
    for (const channel of channels) {
      const key = channel.postiz_integration_id;
      const posts = releases.get(key) ?? [];
      const active = channel.status === 'active';
      const firstDue = active && channel.first_enabled && reason !== 'meta' && posts.some(p =>
        !checked.has(p.id) && Date.parse(p.publishDate) > +channel.first_since);
      if (!firstDue && !channel.queued && !channel.poll_due) continue;
      try {
        const account = await linked(sql, channel);
        if (!account) {
          await sql`update comment_settings set error = ${connectionError} where channel_id = ${channel.channel_id}`;
          continue;
        }
        const api = await connect(sql, account);
        // A slow batch can outlive a disconnect or a new sign-in. A routine YouTube renewal is neither.
        api.stillConnected = async () => {
          const current = await linked(sql, channel);
          return !!current && lasting(current) === lasting(account);
        };
        const now = new Date();
        const recent = new Map();
        const matched = [];
        for (const [index, post] of (await api.recent()).entries()) {
          const release = posts.find(p => samePost(channel.platform, post, p));
          const newest = index < 5;
          if (release && newest) matched.push(release.id);
          recent.set(post.id, { ...post, newest, videoId: release?.videoId ?? null, released: !!release });
        }
        fullPasses.set(channel.channel_id, await ingest(sql, channel, api, recent, now, fullPasses.get(channel.channel_id)));
        if (active) for (const id of matched) checked.add(id);
        // Don't keep looking for older releases that have already left the window.
        const newest = [...recent.values()].filter(p => p.newest);
        if (active && newest.length === 5) {
          const oldest = Math.min(...newest.map(p => Date.parse(p.publishedAt)));
          for (const p of posts) if (Date.parse(p.publishDate) < oldest) checked.add(p.id);
        }
        const jobs = await sql`select * from comments where channel_id = ${channel.channel_id}
          and state in ('pending','ready') and (external_id is not null or ${active})
          order by external_id is not null, created_at limit 100`;
        let failed = false;
        for (const job of jobs) {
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
        await sql`update comment_settings set last_sync_at = ${now},
          error = ${failed ? 'Some comments could not be checked. Retrying on the next sweep.' : null}
          where channel_id = ${channel.channel_id}`;
      } catch (error) {
        if (error.limited) {
          await sql`update comment_settings set limited_until = now() + interval '1 hour',
            error = 'Platform quota reached. Waiting an hour before retrying.' where channel_id = ${channel.channel_id}`;
          continue;
        }
        console.error('Native sync failed for integration', key, error.message);
        await sql`update comment_settings set error = 'Native sync failed. Check account access and quota.' where channel_id = ${channel.channel_id}`;
      }
    }
    await suggest(sql, declined);
    if (sweep) await generate(sql);
  };
}
