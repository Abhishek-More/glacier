import { renewYouTube } from '../google.mjs';
import { integrations, publishedPosts } from '../postiz.mjs';
import { provider } from './providers.mjs';
import { draftBank, suggestReply } from './ai.mjs';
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
  // Facebook webhooks identify a Page post as pageId_postId; Postiz may link its attached video instead.
  const target = url.searchParams.get('v') || url.searchParams.get('story_fbid') || parts.at(-1);
  return !!target && (post.aliases?.includes(target) || post.id.split('_').at(-1) === target || post.id.split('_').at(-1) === release.releaseId ||
    URL.parse(post.url)?.pathname.split('/').filter(Boolean).at(-1) === target);
}

async function published(sql) {
  const end = new Date();
  const posts = await publishedPosts(new Date(+end - 31 * 24 * HOUR), end);
  const ids = posts.map(p => p.id);
  const links = await sql`select unnest(postiz_post_ids) as post_id, id as video_id from videos
      where postiz_post_ids && ${ids}::text[]
    union all select post_id, video_id from deliveries where post_id = any(${ids}::text[]) and state = 'confirmed'`;
  const videos = new Map(links.map(link => [link.post_id, link.video_id]));
  const releases = new Map();
  for (const post of posts) {
    const key = post.integration.id;
    if (!releases.has(key)) releases.set(key, []);
    releases.get(key).push({ ...post, videoId: videos.get(post.id) ?? null });
  }
  return releases;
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
  const waiting = await sql`select c.id, c.body, ch.platform, coalesce(nullif(n.brand_name, ''), n.name) as brand,
      coalesce(v.narration, v.script) as script
    from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
    where c.state = 'review' and c.external_id is not null and c.response is null and c.body <> ''
      and c.id <> all(${[...declined]}::uuid[]) order by c.created_at desc limit 20`;
  for (const c of waiting) {
    try {
      const reply = await suggestReply({ comment: c.body, brand: c.brand, platform: c.platform, script: c.script });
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

const connectionError = 'Check the Postiz connection, comment permissions and account mapping.';

// Never reuse an authorization across runs or substitute another account after a reconnect.
async function grant(reader, channel) {
  const [row] = await reader`select account_id as "accountId", token, renewal from glacier_comments.connections
    where id = ${channel.postiz_integration_id} and platform = ${channel.platform}`;
  if (!row || (channel.account_id && channel.account_id !== row.accountId)) return null;
  return row.token || row.renewal ? row : null;
}

// YouTube access lasts an hour and Postiz only renews it to post, so exchange our own in between.
async function connection(reader, channel) {
  const row = await grant(reader, channel);
  return row && { ...row, token: row.token || await renewYouTube(row.renewal) };
}

async function registered(sql, reader) {
  const live = await integrations();
  const channels = await sql`select c.id, c.platform, c.postiz_integration_id, s.account_id, s.error
    from channels c left join comment_settings s on s.channel_id = c.id`;
  const connected = [];
  for (const c of channels) {
    const key = c.postiz_integration_id;
    const link = live.find(i => i.id === key && !i.disabled && !i.reconnectSuggested && i.identifier === c.platform);
    const found = link && await grant(reader, c);
    if (!found) {
      if (c.account_id && c.error !== connectionError) {
        await sql`update comment_settings set error = ${connectionError} where channel_id = ${c.id}`;
      }
      continue;
    }
    if (!c.account_id) {
      try {
        await provider(c.platform, await connection(reader, c));
      } catch (error) {
        console.error('Could not verify native account for integration', key, error.status, error.code);
        continue;
      }
      await sql`insert into comment_settings (channel_id, account_id) values (${c.id}, ${found.accountId}) on conflict do nothing`;
    }
    if (c.error === connectionError) {
      await sql`update comment_settings set error = null where channel_id = ${c.id} and error = ${connectionError}`;
    }
    connected.push(c.id);
  }
  return connected;
}

// One Railway replica. Cold start and the 15-minute sweep reconcile missed publish
// notifications; ordinary Meta callbacks reuse that snapshot, not a Postiz call per comment.
export function worker(sql, reader) {
  let connected = [], releases = new Map();
  const checked = new Set();
  const fullPasses = new Map(); // ponytail: in memory, so a restart rereads 30 days of comments once.
  const declined = new Set(); // Comments the model left blank, so sweeps don't ask again.
  return async function run(reason) {
    const sweep = reason === 'sweep';
    if (sweep) {
      connected = [];
      connected = await registered(sql, reader);
      await sql`update comments set state = 'unknown', error = 'Interrupted send. Check the platform.', updated_at = now()
        where state = 'sending' and updated_at < now() - interval '10 minutes'`;
      await sql`delete from comments where created_at < now() - interval '30 days'`;
    }
    // Comments load even while a brand is paused; only sending needs it active.
    // Every sweep is due: 10 minutes leaves room for jitter, and stops Meta callbacks polling on each event.
    const channels = await sql`select s.*, n.status, c.postiz_integration_id, c.platform, c.niche_id,
        c.platform in ('youtube', 'facebook') and
          (s.last_poll_at is null or s.last_poll_at <= now() - interval '10 minutes') as poll_due,
        exists (select 1 from comments j where j.channel_id = s.channel_id and j.state in ('pending','ready')) as queued
      from comment_settings s join channels c on c.id = s.channel_id join niches n on n.id = c.niche_id
      cross join publication_control p where s.channel_id = any(${connected}::uuid[]) and s.mode <> 'off'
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
        const config = await connection(reader, channel);
        if (!config) {
          await sql`update comment_settings set error = ${connectionError} where channel_id = ${channel.channel_id}`;
          continue;
        }
        const api = await provider(channel.platform, config);
        // A slow batch can outlive a disconnect or a Postiz token rotation. A token we exchanged stays valid through both renewals.
        api.stillConnected = async () => {
          const current = await grant(reader, channel);
          return !!current && (!!config.renewal || current.token === config.token);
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
