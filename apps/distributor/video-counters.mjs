import { tick } from './history.mjs';

const ids = { youtube: '^[a-zA-Z0-9_-]{11}$', facebook: '^[0-9]+$', instagram: '^[0-9]+$' };

/**
 * Published posts, and videos posted without Glacier, whose counters are due: at most `most` an account, newest first, by
 * account. How often depends on a video's age. `details` cost Meta requests of their own, so they are due every three hours
 * at first, then daily, and only read along with the counters.
 * ponytail: reads every post to find the due ones, 0.2 s for 100,000. Save when each is due next if that gets slow.
 */
export async function videoUpdates(db, platform, now, most) {
  // Like tick() in history.mjs.
  const ticks = at => db`floor((extract(epoch from ${at}) - 300) / 600)`;
  const current = tick(now), age = db`${new Date(now)}::timestamptz - s.published_at`;
  const due = await db`select post_id, integration_id, video_id, published_at, details from (
      select v.*, row_number() over (partition by v.integration_id order by v.published_at desc) as place,
        s.details_at is null or ${current} - ${ticks(db`s.details_at`)} >= case when ${age} < interval '7 days' then 18 else 144 end as details
      from (
        select id as post_id, account_id as integration_id, release_id as video_id, coalesce(published_at, publish_at) as published_at
          from posts where state = 'published' and (${platform} <> 'facebook' or release_url ~ '/reel/|/videos/|/watch/')
        union all select id, integration_id, video_id, published_at from native_posts) v
      join accounts a on a.id = v.integration_id
      left join ${db(`${platform}_videos`)} s on s.post_id = v.post_id and s.video_id = v.video_id and s.integration_id = v.integration_id
      where v.video_id ~ ${ids[platform]} and a.platform = ${platform} and not a.disabled and not a.reconnect and a.disconnected_at is null
        and (s.post_id is null or ${current} - ${ticks(db`s.checked_at`)} >= case when ${age} < interval '1 day' then 1
          when ${age} < interval '3 days' then 3 when ${age} < interval '7 days' then 12 when ${age} < interval '90 days' then 144 else 1008 end)) v
    where place <= ${most} order by published_at desc`;
  return Map.groupBy(due, p => p.integration_id);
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
