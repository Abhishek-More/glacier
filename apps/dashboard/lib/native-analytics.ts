import { read } from './data';
import { platform } from './format';
import { settle, type Channel, type Post } from './postiz';

export type YouTubeDay = {
  id: string; date: string; views: number; likes: number; comments: number; followers: number;
  lost: number; shares: number; shorts: number; minutes: number; seconds: number;
};

export const youtube = (c: Channel) => platform(c.identifier).key === 'youtube';
export const facebook = (c: Channel) => platform(c.identifier).key === 'facebook';

export function nativeVideo(post: Post) {
  const network = platform(post.integration.providerIdentifier).key;
  return network === 'youtube' || (network === 'facebook' && /\/(reel|videos|watch)\//.test(post.releaseURL ?? ''));
}

export type FacebookDay = {
  id: string; date: string; views: number; likes: number | null; comments: null; followers: number | null;
};

export async function facebookHistory(channels: Channel[]) {
  const ids = channels.filter(facebook).map(c => c.id);
  if (!ids.length) return new Map<string, FacebookDay[]>();
  const rows = await settle(read(tx => tx<FacebookDay[]>`
    select integration_id as id, to_char(day, 'YYYY-MM-DD') as date, views::float8,
      likes::float8, null as comments, followers::float8
    from facebook_daily where integration_id in ${tx(ids)} and synced_at > now() - interval '30 days'
    order by day`));
  return Map.groupBy(rows ?? [], row => row.id);
}

export type VideoCounter = {
  post_id: string; integration_id: string; video_id: string; published_at: Date; checked_at: Date;
  views: number | null; likes: number | null; comments: number | null;
};

export async function videoCounters(posts: Post[], outsideWindow: string[] = []) {
  const byId = new Map(posts.filter(nativeVideo).map(p => [p.id, p]));
  if (!byId.size && !outsideWindow.length) return new Map<string, VideoCounter>();
  const rows = await settle(read(tx => tx<VideoCounter[]>`
    select post_id, integration_id, video_id, published_at, checked_at,
      views::float8, likes::float8, comments::float8
    from (select * from youtube_videos union all select * from facebook_videos) videos
    where post_id in ${tx([...byId.keys(), ...outsideWindow])} and checked_at > now() - interval '30 days'`));
  const counters = new Map<string, VideoCounter>();
  for (const row of rows ?? []) {
    const post = byId.get(row.post_id);
    if (post && (row.integration_id !== post.integration.id || (post.releaseId && row.video_id !== post.releaseId))) continue;
    counters.set(row.post_id, row);
  }
  return counters;
}

/** When each account's daily totals, and any video counter, were last collected. */
export const nativeSyncs = () => read(async tx => {
  const [accounts, [counters]] = await Promise.all([
    tx<{ id: string; platform: string; synced: Date }[]>`
      select integration_id as id, 'youtube' as platform, max(synced_at) as synced from youtube_daily group by 1
      union all select integration_id, 'facebook', max(synced_at) from facebook_daily group by 1 order by platform desc, id`,
    tx<{ checked: Date | null }[]>`select greatest((select max(checked_at) from youtube_videos), (select max(checked_at) from facebook_videos)) as checked`,
  ]);
  return { accounts: [...accounts], checked: counters.checked };
});

const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

// Only these videos have their entire lifetime after the last reported Pacific day.
// Never add the lifetime counter of an older video to the channel's daily totals.
export function unreportedPosts(published: Post[], native: Map<string, YouTubeDay[]>, counters: Map<string, VideoCounter>) {
  const seen = new Set<string>();
  return published.filter(post => {
    const video = counters.get(post.id);
    const through = native.get(post.integration.id)?.at(-1)?.date;
    if (!through || pacific.format(video?.published_at ?? new Date(post.publishDate)) <= through) return false;
    const key = video?.video_id ?? (post.releaseId || post.id);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function youtubeHistory(channels: Channel[]) {
  const ids = channels.filter(youtube).map(c => c.id);
  if (!ids.length) return new Map<string, YouTubeDay[]>();
  const rows = await settle(read(tx => tx<YouTubeDay[]>`
    select integration_id as id, to_char(day, 'YYYY-MM-DD') as date,
      views::float8, likes::float8, comments::float8, subscribers_gained::float8 as followers,
      subscribers_lost::float8 as lost, shares::float8, shorts_engaged::float8 as shorts,
      watch_minutes::float8 as minutes, average_seconds as seconds
    from youtube_daily where integration_id in ${tx(ids)} and synced_at > now() - interval '30 days'
    order by day`));
  return Map.groupBy(rows ?? [], row => row.id);
}
