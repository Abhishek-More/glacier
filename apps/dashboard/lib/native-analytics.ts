import type postgres from 'postgres';
import { read } from './data';
import { settle } from './posts';

type Tx = postgres.TransactionSql;
type Days = { from: string; to: string };

/** One reported day of an account. Null is a number the platform doesn't have, not zero. */
export type AccountDay = {
  id: string; date: string; views: number | null; likes: number | null; comments: number | null;
  /** New ones that day. Only YouTube also says how many left. */
  followers: number | null; lost: number | null;
  shares: number | null; reach: number | null; minutes: number | null; seconds: number | null;
};

// Facebook has no daily comments. Instagram can leave out any number.
const daily = (tx: Tx) => tx`(select integration_id, day, views, likes, comments, subscribers_gained as followers, subscribers_lost as lost, shares,
    null::bigint as reach, watch_minutes as minutes, average_seconds as seconds from youtube_daily
  union all select integration_id, day, views, likes, null, followers, null, null, reach, null, null from facebook_daily
  union all select integration_id, day, views, likes, comments, followers, null, null, reach, null, null from instagram_daily)`;

const within = (tx: Tx, spans: Days[]) => spans.map(s => tx`(day between ${s.from} and ${s.to})`).reduce((all, one) => tx`${all} or ${one}`);

/**
 * What the platforms reported on the days in `spans`, follower totals on the days in `readings`, and each account's first
 * day with views and last day of any kind, which can be outside them.
 */
export const accountHistory = (ids: string[], spans: Days[], readings: Days[]) => read(async tx => {
  const [days, totals, extents] = await Promise.all([
    tx<AccountDay[]>`select integration_id as id, to_char(day, 'YYYY-MM-DD') as date, views::float8, likes::float8, comments::float8, followers::float8,
      lost::float8, shares::float8, reach::float8, minutes::float8, seconds::float8
      from ${daily(tx)} days where integration_id = any(${ids}::text[]) and (${within(tx, spans)}) order by day`,
    tx<{ id: string; date: string; followers: number }[]>`select integration_id as id, to_char(day, 'YYYY-MM-DD') as date, followers::float8
      from follower_daily where integration_id = any(${ids}::text[]) and (${within(tx, readings)})`,
    // Each end from the index, not from every day in between.
    tx<{ id: string; first: string | null; last: string }[]>`select id, to_char(f.day, 'YYYY-MM-DD') as first, to_char(l.day, 'YYYY-MM-DD') as last
      from unnest(${ids}::text[]) id
      cross join lateral (select day from ${daily(tx)} d where integration_id = id order by day desc limit 1) l
      left join lateral (select day from ${daily(tx)} d where integration_id = id and views is not null order by day limit 1) f on true`,
  ]);
  return {
    days: Map.groupBy(days, row => row.id),
    totals: new Map([...Map.groupBy(totals, row => row.id)].map(([id, rows]) => [id, new Map(rows.map(r => [r.date, r.followers]))])),
    extents: new Map(extents.map(row => [row.id, row])),
  };
});

/** Lifetime numbers of one post. */
export type VideoCounter = {
  post_id: string; integration_id: string; video_id: string; published_at: Date; checked_at: Date;
  views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null;
  reach: number | null; follows: number | null; watch: number | null; average: number | null; percent: number | null; skip: number | null;
};

// The three have the same columns in the same order; see 045_insights.sql.
const videos = (tx: Tx) => tx`(select * from youtube_videos union all select * from facebook_videos union all select * from instagram_videos)`;

/** By post id. `others` are ids without a post to check the counter against. */
export async function videoCounters(posts: { id: string; integration: { id: string }; releaseId: string | null }[], others: string[] = []) {
  const byId = new Map(posts.map(p => [p.id, p]));
  if (!byId.size && !others.length) return new Map<string, VideoCounter>();
  const rows = await settle(read(tx => tx<VideoCounter[]>`
    select post_id, integration_id, video_id, published_at, checked_at, views::float8, likes::float8, comments::float8, shares::float8, saves::float8,
      reach::float8, follows::float8, watch_seconds::float8 as watch, average_seconds as average, average_percent as percent, skip_percent as skip
    from ${videos(tx)} videos where post_id = any(${[...byId.keys(), ...others]}::text[])`));
  const counters = new Map<string, VideoCounter>();
  for (const row of rows ?? []) {
    const post = byId.get(row.post_id);
    if (post && (row.integration_id !== post.integration.id || (post.releaseId && row.video_id !== post.releaseId))) continue;
    counters.set(row.post_id, row);
  }
  return counters;
}

/** Post id -> the share still watching, 0 to 1, at equal steps through the video. */
export const retentionCurves = (ids: string[]) => read(async tx => new Map((await tx<{ id: string; retention: number[] }[]>`
  select post_id as id, retention from ${videos(tx)} videos where retention is not null and post_id = any(${ids}::text[])`).map(row => [row.id, row.retention])));

// A video Glacier posted can be listed as one of the account's own for a moment.
const outside = (tx: Tx) => tx`native_posts n where not exists (select from posts p where p.account_id = n.integration_id and p.release_id = n.video_id)`;

export type OutsidePost = { id: string; account: string; title: string; url: string | null; thumbnail: string | null; at: Date };

const outsideRows = (tx: Tx) => tx`select n.id, n.integration_id as account, n.title, n.url, n.thumbnail_url as thumbnail, n.published_at as at from ${outside(tx)}`;

/** Posts made without Glacier from `from` up to, not including, `to`, on these accounts. */
export const outsidePosts = (ids: string[], from: Date, to: Date) => read(async tx => [...await tx<OutsidePost[]>`
  ${outsideRows(tx)} and n.integration_id = any(${ids}::text[]) and n.published_at >= ${from} and n.published_at < ${to} order by n.published_at desc`]);
export const outsideById = (ids: string[]) => read(async tx => [...await tx<OutsidePost[]>`${outsideRows(tx)} and n.id = any(${ids}::text[])`]);

/** When posts went out in a span, by account, and when each account's first known post did. */
export const postTimes = (ids: string[], from: Date, to: Date, tag: string | null) => read(async tx => {
  const all = tx`(select id, account_id, publish_at as at from posts where state = 'published'
    union all select n.id, n.integration_id, n.published_at from ${outside(tx)}) every`;
  const [first, times] = await Promise.all([
    tx<{ account: string; at: Date }[]>`select id as account, f.at from unnest(${ids}::text[]) id
      cross join lateral (select at from ${all} where account_id = id order by at limit 1) f`,
    tx<{ account: string; at: Date }[]>`select account_id as account, at from ${all} where account_id = any(${ids}::text[]) and at >= ${from} and at < ${to}
      ${tag ? tx`and exists (select from post_tags t where t.post_id = every.id and t.tag_id = ${tag})` : tx``}`,
  ]);
  return { first: new Map(first.map(row => [row.account, row.at])), times: Map.groupBy(times, row => row.account) };
});

export type Sample = { id: string; account: string; at: Date; views: number; average: number | null; percent: number | null; skip: number | null; outside: boolean };

/** Every post of the last `days` days that has views, whoever posted it. */
export const recentSamples = (days: number) => read(async tx => [...await tx<Sample[]>`
  select v.post_id as id, v.integration_id as account, v.published_at as at, v.views::float8, v.average_seconds as average, v.average_percent as percent,
    v.skip_percent as skip, n.id is not null as outside
  from accounts a join ${videos(tx)} v on v.integration_id = a.id left join native_posts n on n.id = v.post_id
  where v.views is not null and v.published_at > now() - make_interval(days => ${days})
    and not exists (select from posts p where p.account_id = v.integration_id and p.release_id = v.video_id and p.id <> v.post_id)`]);

/** When each account's daily totals, and any video counter, were last collected. The newest days and videos are read again the most. */
export const nativeSyncs = () => read(async tx => {
  const [accounts, [counters]] = await Promise.all([
    tx<{ id: string; platform: string; synced: Date }[]>`
      select a.id, a.platform, s.synced from accounts a cross join lateral (select max(synced_at) as synced from (
        (select synced_at from youtube_daily where integration_id = a.id order by day desc limit 60)
        union all (select synced_at from facebook_daily where integration_id = a.id order by day desc limit 60)
        union all (select synced_at from instagram_daily where integration_id = a.id and views is not null order by day desc limit 60)) d) s
      where s.synced is not null order by a.platform desc, a.id`,
    tx<{ checked: Date | null }[]>`select max(checked_at) as checked from accounts a cross join lateral (
      select checked_at from ${videos(tx)} v where v.integration_id = a.id order by published_at desc limit 50) v`,
  ]);
  return { accounts: [...accounts], checked: counters.checked };
});

const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

// Only these videos have their entire lifetime after the last reported Pacific day.
// Never add the lifetime counter of an older video to the channel's daily totals.
/** `reported` is each YouTube account's last reported day. Returns post ids. */
export function unreportedPosts(published: { id: string; account: string; at: number; releaseId: string | null }[], reported: Map<string, string>, counters: Map<string, VideoCounter>) {
  const seen = new Set<string>();
  return new Set(published.filter(post => {
    const video = counters.get(post.id);
    const through = reported.get(post.account);
    if (!through || pacific.format(video?.published_at ?? post.at) <= through) return false;
    const key = video?.video_id ?? (post.releaseId || post.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(post => post.id));
}
