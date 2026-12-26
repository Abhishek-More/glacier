import { tick } from './history.mjs';

const minute = 60_000;
const day = 1440 * minute;

const age = (saved, now) => now - saved.published_at.getTime();

export function due(post, saved, now) {
  if (!saved || saved.video_id !== post.video_id || saved.integration_id !== post.integration_id) return true;
  const old = age(saved, now);
  const ticks = old < day ? 1 : old < 3 * day ? 3 : old < 7 * day ? 12 : old < 90 * day ? 144 : 1008;
  return tick(now) - tick(saved.checked_at.getTime()) >= ticks;
}

/** Details cost Meta requests of their own, so every three hours at first, then daily. Only read along with the counters. */
const detailsDue = (saved, now) => !saved?.details_at
  || tick(now) - tick(saved.details_at.getTime()) >= (age(saved, now) < 7 * day ? 18 : 144);

const ids = { youtube: '^[a-zA-Z0-9_-]{11}$', facebook: '^[0-9]+$', instagram: '^[0-9]+$' };

/** Published posts, and videos posted without Glacier, whose counters are due: newest first, by account. */
export async function videoUpdates(db, platform, now) {
  const [posts, saved] = await Promise.all([
    db`select v.* from (
        select id as post_id, account_id as integration_id, release_id as video_id, coalesce(published_at, publish_at) as published_at
          from posts where state = 'published' and (${platform} <> 'facebook' or release_url ~ '/reel/|/videos/|/watch/')
        union all select id, integration_id, video_id, published_at from native_posts) v
      join accounts a on a.id = v.integration_id
      where v.video_id ~ ${ids[platform]} and a.platform = ${platform}
        and not a.disabled and not a.reconnect and a.disconnected_at is null
      order by v.published_at desc`,
    db`select post_id, integration_id, video_id, published_at, checked_at, details_at from ${db(`${platform}_videos`)}`,
  ]);
  const previous = new Map(saved.map(row => [row.post_id, row]));
  const updates = posts.filter(post => due(post, previous.get(post.post_id), now))
    .map(post => ({ ...post, details: detailsDue(previous.get(post.post_id), now) }));
  return Map.groupBy(updates, p => p.integration_id);
}

/** Leaves the details as they are. */
export function saveVideos(db, table, videos) {
  return db`insert into ${db(table)} ${db(videos, 'post_id', 'integration_id', 'video_id', 'published_at', 'views', 'likes', 'comments')}
    on conflict (post_id) do update set
    integration_id = excluded.integration_id, video_id = excluded.video_id, published_at = excluded.published_at,
    checked_at = excluded.checked_at, views = excluded.views, likes = excluded.likes, comments = excluded.comments`;
}

/** Fills in what was read. Anything missing keeps its last value. */
export function saveDetails(db, table, videos) {
  return db`update ${db(table)} v set shares = coalesce(d.shares, v.shares), saves = coalesce(d.saves, v.saves), reach = coalesce(d.reach, v.reach),
      follows = coalesce(d.follows, v.follows), watch_seconds = coalesce(round(d.watch_seconds), v.watch_seconds),
      average_seconds = coalesce(d.average_seconds, v.average_seconds), average_percent = coalesce(d.average_percent, v.average_percent),
      skip_percent = coalesce(d.skip_percent, v.skip_percent), retention = coalesce(d.retention, v.retention), details_at = now()
    from jsonb_to_recordset(${db.json(videos)}) d(post_id text, shares bigint, saves bigint, reach bigint, follows bigint, watch_seconds numeric,
      average_seconds real, average_percent real, skip_percent real, retention real[])
    where v.post_id = d.post_id`;
}

/** At most 40 points at equal steps, first and last included. Null when there is no curve. */
export function curve(points) {
  if (points.length <= 40) return points.length ? points : null;
  return Array.from({ length: 40 }, (_, i) => points[Math.round(i * (points.length - 1) / 39)]);
}

export function count(value) {
  if (value == null) return null;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error('Invalid counter');
  return Number(value);
}
