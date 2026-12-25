const minute = 60_000;
const day = 1440 * minute;

// The timer starts this at :05, :15, …; compare scheduled ticks so startup jitter
// cannot make a 9m59s interval skip an entire refresh.
const tick = ms => Math.floor((ms - 5 * minute) / (10 * minute));
export function due(post, saved, now) {
  if (!saved || saved.video_id !== post.video_id || saved.integration_id !== post.integration_id) return true;
  const age = now - saved.published_at.getTime();
  const ticks = age < day ? 1 : age < 3 * day ? 3 : age < 7 * day ? 12 : 144;
  return tick(now) - tick(saved.checked_at.getTime()) >= ticks;
}

const ids = { youtube: '^[a-zA-Z0-9_-]{11}$', facebook: '^[0-9]+$', instagram: '^[0-9]+$' };

/** Published posts whose counters are due, by account. */
export async function videoUpdates(db, platform, now) {
  const table = `${platform}_videos`;
  const [[{ imported }], posts, saved] = await Promise.all([
    db`select exists(select 1 from posts where state = 'published') as imported`,
    db`select p.id as post_id, p.account_id as integration_id, p.release_id as video_id, coalesce(p.published_at, p.publish_at) as published_at
      from posts p join accounts a on a.id = p.account_id
      where p.state = 'published' and p.release_id ~ ${ids[platform]} and a.platform = ${platform}
        and not a.disabled and not a.reconnect and a.disconnected_at is null
        and (a.platform <> 'facebook' or p.release_url ~ '/reel/|/videos/|/watch/')`,
    db`select post_id, integration_id, video_id, published_at, checked_at from ${db(table)}`,
  ]);
  const previous = new Map(saved.map(row => [row.post_id, row]));
  const updates = [];
  for (const post of posts) {
    if (due(post, previous.get(post.post_id), now)) updates.push(post);
    previous.delete(post.post_id);
  }
  // Before any published post exists here, the saved counters belong to posts still waiting to be imported.
  if (imported && previous.size) await db`delete from ${db(table)} where post_id = any(${[...previous.keys()]}::text[])`;
  return Map.groupBy(updates, p => p.integration_id);
}

export function saveVideos(db, table, videos) {
  return db`insert into ${db(table)} ${db(videos)} on conflict (post_id) do update set
    integration_id = excluded.integration_id, video_id = excluded.video_id, published_at = excluded.published_at,
    checked_at = excluded.checked_at, views = excluded.views, likes = excluded.likes, comments = excluded.comments`;
}

export const saveFollowers = (db, id, followers) =>
  db`update accounts set followers = ${followers}, followers_at = now() where id = ${id}`;

export function count(value) {
  if (value == null) return null;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Invalid counter');
  return Number(value);
}

export async function counters(posts, channelId, token) {
  const rows = [];
  for (let i = 0; i < posts.length; i += 50) {
    const batch = posts.slice(i, i + 50);
    const query = new URLSearchParams({
      part: 'snippet,statistics,status', id: batch.map(p => p.video_id).join(','),
      fields: 'items(id,snippet(channelId,publishedAt),statistics(viewCount,likeCount,commentCount),status(privacyStatus))',
    });
    const response = await fetch(`https://youtube.googleapis.com/youtube/v3/videos?${query}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`YouTube videos HTTP ${response.status}`);
    const { items } = await response.json();
    const videos = new Map(items.map(v => [v.id, v]));
    for (const post of batch) {
      const video = videos.get(post.video_id);
      if (video && video.snippet.channelId !== channelId) throw new Error('YouTube channel mismatch');
      // A removed/private video has no public counters. Don't turn missing values into zeroes.
      const stats = video?.status.privacyStatus === 'public' ? video.statistics : null;
      rows.push({ ...post, published_at: stats ? new Date(video.snippet.publishedAt) : post.published_at,
        views: count(stats?.viewCount), likes: count(stats?.likeCount), comments: count(stats?.commentCount) });
    }
  }
  return rows;
}
