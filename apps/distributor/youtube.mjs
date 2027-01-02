import { RateLimit } from '@glacier/accounts/jobs';
import { and, desc, eq, isNotNull, isNull, sql } from '@glacier/database';
import { youtube_daily, youtube_videos } from '@glacier/database/schema';
import { back, backfilled, daily, hourly, incoming, KEEP, number, pacificDay, reached, saveAudience, saveFollowers } from './history.mjs';
import { MOST, oldest, saveListing } from './native-posts.mjs';
import { count, curve, saveDetails, saveVideos } from './video-counters.mjs';

const metrics = 'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained,subscribersLost';
const perVideo = 'views,estimatedMinutesWatched,averageViewDuration,averageViewPercentage,shares,subscribersGained';

export const accountId = /^UC[\w-]{22}$/;
/** Videos read per channel in one run. The rest stay due. */
export const most = 200;

async function get({ token }, url, params) {
  const response = await fetch(`${url}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (response.status === 429) throw new RateLimit(response.headers.get('retry-after'));
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw Object.assign(new Error(`YouTube ${url.split('/').at(-1)} HTTP ${response.status}`), { status: response.status, reason: body?.error?.errors?.[0]?.reason });
  }
  return response.json();
}

const data = (account, resource, params) => get(account, `https://youtube.googleapis.com/youtube/v3/${resource}`, params);

async function report(account, startDate, endDate, dimensions, metrics, options) {
  const { columnHeaders, rows = [] } = await get(account, 'https://youtubeanalytics.googleapis.com/v2/reports',
    { ids: `channel==${account.external_id}`, startDate, endDate, dimensions, metrics, ...options });
  if (columnHeaders?.map(h => h.name).join() !== `${dimensions},${metrics}`) throw new Error('Unexpected report columns');
  return rows;
}

async function days(account, startDate, endDate, dimensions, metrics) {
  const rows = [];
  for (;;) {
    // Pagination suppresses zero-activity days on plain daily reports. At most 101 rows there.
    const page = await report(account, startDate, endDate, dimensions, metrics,
      { sort: dimensions, ...(dimensions !== 'day' && { maxResults: '200', startIndex: String(rows.length + 1) }) });
    for (const row of page) {
      if (!Array.isArray(row) || row.length !== `${dimensions},${metrics}`.split(',').length || !/^\d{4}-\d\d-\d\d$/.test(row[0]) ||
          row[0] < startDate || row[0] > endDate || !row.slice(dimensions === 'day' ? 1 : 2).every(Number.isSafeInteger)) {
        throw new Error('Invalid YouTube daily row');
      }
      rows.push(row);
    }
    if (dimensions === 'day' || page.length < 200) return rows;
  }
}

/** Up to 100 days, both ends included. */
async function history(account, start, end) {
  const rows = await days(account, start, end, 'day', metrics);
  if (!rows.length) return [];
  const types = await days(account, start, end, 'day,creatorContentType', 'engagedViews');
  const shorts = new Map(types.filter(r => r[1] === 'SHORTS').map(([date, , views]) => [date, views]));
  return rows.map(([day, views, watch_minutes, average_seconds, likes, comments, shares, subscribers_gained, subscribers_lost]) => ({
    integration_id: account.id, day, views, shorts_engaged: shorts.get(day) ?? 0,
    watch_minutes, average_seconds, likes, comments, shares, subscribers_gained, subscribers_lost,
  }));
}

const saveDays = (db, rows) => db.insert(youtube_daily).values(rows).onConflictDoUpdate({
  target: [youtube_daily.integration_id, youtube_daily.day],
  set: incoming('views', 'shorts_engaged', 'watch_minutes', 'average_seconds', 'likes', 'comments', 'shares', 'subscribers_gained', 'subscribers_lost', 'synced_at'),
});

// Totals before the first reading, by taking away what came after each day. YouTube rounds the total, so these are close, not exact.
const fillFollowers = (db, id) => db.execute(sql`insert into follower_daily
  select y.integration_id, y.day, greatest(0, f.followers - coalesce(sum(y.subscribers_gained - y.subscribers_lost)
    over (order by y.day desc rows between unbounded preceding and 1 preceding), 0))
  from youtube_daily y, (select day, followers from follower_daily where integration_id = ${id} order by day limit 1) f
  where y.integration_id = ${id} and y.day <= f.day on conflict do nothing`);

async function channel(account) {
  const { items } = await data(account, 'channels', { part: 'snippet,contentDetails,statistics', id: account.external_id,
    fields: 'items(snippet(publishedAt),contentDetails(relatedPlaylists(uploads)),statistics(subscriberCount,hiddenSubscriberCount))' });
  if (!items?.[0]?.statistics) throw new Error('YouTube channel not found');
  return items[0];
}

async function followers(db, account, now) {
  if (!hourly(account, now)) return;
  const { statistics } = await channel(account);
  await saveFollowers(db, account, statistics.hiddenSubscriberCount ? null : count(statistics.subscriberCount));
}

// Quotas are for all channels together, so another one wouldn't help.
const refused = error => error.status === 401 || (error.status === 403 && !/quota|limit/i.test(error.reason ?? ''));

/** Asks as the first of `accounts` that YouTube accepts, and drops the ones it refuses, such as a suspended channel. */
async function asAny(accounts, resource, params) {
  for (;;) {
    try {
      return await data(accounts[0], resource, params);
    } catch (error) {
      if (!refused(error) || accounts.length < 2) throw error;
      accounts.shift();
    }
  }
}

/** The ids of the posts whose video is deleted. Other channels can't see a private video, so each channel is asked about its own. */
async function deleted(accounts, missing) {
  const gone = new Set();
  for (const [id, posts] of Map.groupBy(missing, post => post.integration_id)) {
    const answer = await data(accounts.find(account => account.id === id), 'videos', { part: 'id', id: posts.map(p => p.video_id).join(','), fields: 'items(id)' })
      .catch(error => {
        if (!refused(error)) throw error;
      });
    if (!answer) continue;
    const kept = new Set(answer.items?.map(v => v.id));
    for (const post of posts) if (!kept.has(post.video_id)) gone.add(post.post_id);
  }
  return gone;
}

/** The due videos of a workspace's channels, 50 to a request whichever channel they are on. */
export async function counters(db, accounts, updates) {
  const channels = new Map(accounts.map(account => [account.id, account.external_id]));
  const posts = accounts.flatMap(account => updates.get(account.id) ?? []).sort((a, b) => b.published_at - a.published_at).slice(0, 2000);
  const readers = [...accounts];
  let mismatched = 0;
  for (let i = 0; i < posts.length; i += 50) {
    const batch = posts.slice(i, i + 50);
    const { items = [] } = await asAny(readers, 'videos', { part: 'snippet,statistics,status', id: batch.map(p => p.video_id).join(','),
      fields: 'items(id,snippet(channelId,publishedAt),statistics(viewCount,likeCount,commentCount),status(privacyStatus))' });
    const videos = new Map(items.map(v => [v.id, v]));
    const gone = await deleted(accounts, batch.filter(post => !videos.has(post.video_id)));
    const rows = batch.flatMap(post => {
      const video = videos.get(post.video_id);
      if (video && video.snippet.channelId !== channels.get(post.integration_id)) {
        mismatched++;
        return [];
      }
      // A removed/private video has no public counters. Don't turn missing values into zeroes.
      const stats = video?.status.privacyStatus === 'public' ? video.statistics : null;
      return { ...post, gone: gone.has(post.post_id), published_at: stats ? new Date(video.snippet.publishedAt) : post.published_at,
        views: count(stats?.viewCount), likes: count(stats?.likeCount), comments: count(stats?.commentCount) };
    });
    if (rows.length) await saveVideos(db, youtube_videos, rows);
  }
  if (posts.length) console.log(`Checked ${posts.length} YouTube videos on ${accounts.length} channels`);
  if (mismatched) throw new Error(`${mismatched} YouTube videos are on another channel`);
}

/** Reports are read once a day from 17:15 UTC, catching up on the next tick if needed. */
function lastReport(now) {
  const cutoff = new Date(now);
  cutoff.setUTCHours(17, 15, 0, 0);
  if (+cutoff > now) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  return cutoff;
}

async function recent(db, account, now) {
  if (account.reported_at >= lastReport(now)) return;
  // YouTube omits the latest days until processing completes, and revises the ones before.
  const end = pacificDay(now);
  const rows = await history(account, back(end, 99), end);
  if (!rows.length) throw new Error('No daily report yet');
  await saveDays(db, rows);
  await fillFollowers(db, account.id);
  console.log(`${account.id}: ${rows.length} days, ${rows[0].day} through ${rows.at(-1).day} PT`);
}

async function details(db, account, now) {
  const day = 86_400_000;
  // Without views it is private or gone, and a report must not ask for it.
  const { post_id, video_id, published_at, integration_id, views, details_at, retention } = youtube_videos;
  const rows = await db.select({ post_id, video_id, published_at, curveless: isNull(retention) }).from(youtube_videos)
    .where(and(eq(integration_id, account.id), isNotNull(views), sql`(${details_at} is null or ${details_at} <
      ${lastReport(now)}::timestamptz - case when ${published_at} < now() - interval '90 days' then interval '6 days' else interval '0' end)`))
    .orderBy(sql`${details_at} nulls first`, desc(published_at));
  const old = row => now - row.published_at;
  const curved = Map.groupBy(rows, row => old(row) >= 2 * day && (row.curveless || old(row) <= 45 * day));
  // A curve is a request per video, so ten a run. The others stay due and follow in the next runs.
  const curves = (curved.get(true) ?? []).slice(0, 10);
  const batch = [...curves, ...curved.get(false) ?? []].slice(0, 200);
  if (!batch.length) return;

  const today = pacificDay(now);
  const totals = await report(account, pacificDay(Math.min(...batch.map(row => +row.published_at))), today, 'video', perVideo,
    { filters: `video==${batch.map(row => row.video_id).join()}`, sort: '-views', maxResults: '200' });
  const read = await Promise.allSettled(curves.map(row =>
    report(account, pacificDay(row.published_at), today, 'elapsedVideoTimeRatio', 'audienceWatchRatio', { filters: `video==${row.video_id}` })));
  const byVideo = new Map(totals.map(([id, ...values]) => [id, values.map(number)]));
  await saveDetails(db, youtube_videos, batch.map(({ post_id, video_id }, i) => {
    const [, minutes, average_seconds, average_percent, shares, follows] = byVideo.get(video_id) ?? [];
    const points = (read[i]?.value ?? []).toSorted((a, b) => a[0] - b[0]).map(([, ratio]) => number(ratio));
    return { post_id, shares, follows, average_seconds, average_percent, watch_seconds: minutes == null ? null : minutes * 60,
      retention: points.includes(null) ? null : curve(points) };
  }));
  const failed = read.filter(result => result.status === 'rejected');
  if (failed.length) throw new Error(`${failed.length} retention curves failed: ${failed[0].reason.message}`);
}

async function listing(db, account, now) {
  if (!daily(account, account.listed_at, now)) return;
  const since = oldest(now);
  const { contentDetails } = await channel(account);
  const params = { part: 'snippet,contentDetails,status', playlistId: contentDetails.relatedPlaylists.uploads, maxResults: '50',
    fields: 'nextPageToken,items(snippet(title,thumbnails(medium(url))),contentDetails(videoId,videoPublishedAt),status(privacyStatus))' };
  const posts = [];
  for (let page = 0; page < MOST / 50; page++) {
    const { items = [], nextPageToken } = await data(account, 'playlistItems', params).catch(error => {
      // A channel without videos has no playlist yet.
      if (error.status === 404) return {};
      throw error;
    });
    const fresh = items.filter(item => new Date(item.contentDetails.videoPublishedAt ?? now) >= since);
    for (const { snippet, contentDetails: { videoId, videoPublishedAt }, status } of fresh) {
      if (status.privacyStatus !== 'public' || !videoPublishedAt) continue;
      posts.push({ video_id: videoId, title: snippet.title, url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnail_url: snippet.thumbnails?.medium?.url ?? null, published_at: new Date(videoPublishedAt) });
    }
    if (!nextPageToken || items.length && !fresh.length) return saveListing(db, account, { posts, since });
    params.pageToken = nextPageToken;
  }
  await saveListing(db, account, { posts, since: new Date(Math.min(now, ...posts.map(post => +post.published_at))) });
}

async function audience(db, account, now) {
  if (!daily(account, account.audience_at, now)) return;
  const end = pacificDay(now), start = back(end, 89);
  const [ages, genders, countries] = await Promise.all([
    report(account, start, end, 'ageGroup', 'viewerPercentage'),
    report(account, start, end, 'gender', 'viewerPercentage'),
    report(account, start, end, 'country', 'views', { sort: '-views' }),
  ]);
  const views = countries.reduce((sum, [, n]) => sum + n, 0);
  await saveAudience(db, account.id, [
    // age18-24, and age65- for everyone older.
    ...ages.map(([age, percent]) => ['age', age.replace('age', '').replace(/-$/, '+'), percent]),
    ...genders.filter(([gender]) => gender === 'male' || gender === 'female').map(([gender, percent]) => ['gender', gender, percent]),
    // ZZ is views YouTube couldn't place.
    ...countries.filter(([country, n]) => n && country !== 'ZZ').slice(0, 20).map(([country, n]) => ['country', country, 100 * n / views]),
  ]);
}

async function backfill(db, account, now) {
  const today = pacificDay(now), floor = back(today, KEEP);
  let from = await backfilled(db, account, back(today, 99));
  if (from <= floor) return;
  const { snippet } = await channel(account);
  const created = snippet?.publishedAt ? pacificDay(Date.parse(snippet.publishedAt)) : floor;
  // Two pieces a run, so a new account doesn't hold up the others.
  for (let piece = 0; piece < 2 && from > floor; piece++) {
    // YouTube answers with zeroes for days before the channel existed.
    const start = from <= created || back(from, 100) < floor ? floor : back(from, 100);
    const rows = from <= created ? [] : (await history(account, start, back(from, 1))).filter(row => row.day >= created);
    if (rows.length) await saveDays(db, rows);
    await reached(db, account, start);
    from = start;
  }
  await fillFollowers(db, account.id);
}

export const first = [followers, recent];
export const later = [details, listing, audience, backfill];
