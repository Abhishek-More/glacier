import { RateLimit } from '@glacier/accounts/jobs';
import { sql } from '@glacier/database';
import { facebook_daily, facebook_videos } from '@glacier/database/schema';
import { back, backfilled, daily, hourly, incoming, KEEP, number, pacificDay, reached, saveFollowerDays, saveFollowers, saveReach, series } from './history.mjs';
import { MOST, oldest, saveListing, title } from './native-posts.mjs';
import { count, curve, saveDetails, saveVideos } from './video-counters.mjs';

const fields = 'id,from{id},created_time,published,views,likes.limit(0).summary(true),comments.limit(0).summary(true)';
const metrics = { page_media_view: 'views', page_actions_post_reactions_like_total: 'likes', page_daily_follows: 'followers' };
// Bad parameter or missing post, no permission. Asking again soon won't change the answer.
const refused = [10, 100, 200];

export const accountId = /^\d+$/;
/** Posts read per account in one run. The rest stay due, newest first, so a new account's take a few runs. */
export const most = 30;

/** 50 reads per request, Meta's limit. One failed read leaves the others intact. */
export async function graph(token, paths) {
  const results = [];
  for (let start = 0; start < paths.length; start += 50) {
    const batch = paths.slice(start, start + 50);
    const response = await fetch('https://graph.facebook.com/v27.0/', {
      method: 'POST', headers: { Authorization: `Bearer ${token}` },
      body: new URLSearchParams({ batch: JSON.stringify(batch.map(relative_url => ({ method: 'GET', relative_url }))) }),
      redirect: 'error', signal: AbortSignal.timeout(60_000),
    });
    if (response.status === 429) throw new RateLimit(response.headers.get('retry-after'));
    if (!response.ok) throw new Error(`Meta HTTP ${response.status}`);
    const answers = await response.json();
    if (!Array.isArray(answers) || answers.length !== batch.length) throw new Error('Incomplete Meta batch');
    // Graph can return HTTP 200 for a batch containing individually throttled requests.
    // Stop before the next batch and honor the longest requested delay.
    let limit;
    for (const item of answers) {
      if (item?.code !== 429) continue;
      const header = item.headers?.find(h => h.name?.toLowerCase() === 'retry-after');
      const error = new RateLimit(header?.value ?? response.headers.get('retry-after'));
      if (!limit || error.seconds > limit.seconds) limit = error;
    }
    if (limit) throw limit;
    results.push(...answers);
  }
  return results;
}

/** The answer, null when Meta refused, or undefined when it is worth asking again. */
export function answer(result) {
  const body = JSON.parse(result?.body ?? 'null');
  if (result?.code === 200) return body;
  return refused.includes(body?.error?.code) ? null : undefined;
}

/** Reads one of an account's lists, newest first. `pick` returns null for anything that isn't a video. */
export async function list(token, path, now, pick) {
  const since = oldest(now);
  const posts = [];
  let last = now, after = '';
  for (let page = 0; page < 4; page++) {
    const body = answer((await graph(token, [`${path}&limit=100${after && `&after=${encodeURIComponent(after)}`}`]))[0]);
    if (!body) throw new Error('Could not list posts');
    const items = body.data.map(item => ({ ...item, published_at: new Date(item.created_time ?? item.timestamp) }));
    const fresh = items.filter(item => item.published_at >= since);
    for (const item of fresh) {
      const post = pick(item);
      last = Math.min(last, +item.published_at);
      if (post) posts.push({ ...post, video_id: item.id, published_at: item.published_at });
      if (posts.length === MOST) return { posts, since: new Date(last) };
    }
    after = body.paging?.next && body.paging.cursors?.after;
    if (!after || items.length && !fresh.length) return { posts, since };
  }
  return { posts, since: new Date(last) };
}

function dailyRows(account, data) {
  const rows = new Map();
  for (const { name, period, values } of data) {
    if (!Object.hasOwn(metrics, name) || period !== 'day') throw new Error('Unexpected Page Insights metric');
    for (const { end_time, value } of values) {
      // Meta timestamps the exclusive end of the reporting day, including across DST.
      const date = pacificDay(Date.parse(end_time) - 1);
      const row = rows.get(date) ?? { integration_id: account.id, day: date, views: null, likes: null, followers: null };
      // Some Pages return paid and organic views separately.
      const parts = value && typeof value === 'object' ? Object.values(value) : [value];
      row[metrics[name]] = !parts.length || parts.some(n => n == null) ? null : parts.reduce((sum, n) => sum + count(n), 0);
      rows.set(date, row);
    }
  }
  return [...rows.values()].filter(row => row.views != null);
}

/** Days up to but not including `until`. Three requests, so a refused metric doesn't take the views with it. */
const window = (id, since, until) => [Object.keys(metrics).join(','), 'page_total_media_view_unique', 'page_follows']
  .map(metric => `${id}/insights?period=day&metric=${metric}&since=${since}&until=${until}`);

/** False when there were no views to save. */
async function saveWindow(db, account, [insights, reach, follows]) {
  const rows = insights ? dailyRows(account, insights.data) : [];
  if (rows.length) {
    await db.insert(facebook_daily).values(rows).onConflictDoUpdate({
      target: [facebook_daily.integration_id, facebook_daily.day], set: incoming('views', 'likes', 'followers', 'synced_at'),
      setWhere: sql`(facebook_daily.views, facebook_daily.likes, facebook_daily.followers) is distinct from
        (excluded.views, excluded.likes, excluded.followers) or facebook_daily.synced_at < now() - interval '1 day'`,
    });
  }
  await saveReach(db, facebook_daily, account.id, series(reach));
  await saveFollowerDays(db, account.id, series(follows));
  return rows.length > 0;
}

/**
 * Whether a video Meta can't find is deleted. It says the same when the Page's permission is missing, so the Page also has to
 * list its reels, without this one. An empty list proves nothing: Meta can leave out what it won't show.
 */
async function deletions(account) {
  const [result] = await graph(account.token, [`${account.external_id}/video_reels?fields=id&limit=100`]);
  const listed = new Set(answer(result)?.data?.map(reel => reel.id));
  return video => listed.size > 0 && !listed.has(video.video_id);
}

async function page(db, account, now, posts) {
  const id = account.external_id, today = pacificDay(now);
  const numbers = hourly(account, now) ? [...window(id, back(today, 60), back(today, -1)), `${id}?fields=followers_count`] : [];
  if (!numbers.length && !posts.length) return;
  const media = await graph(account.token, [...numbers, ...posts.map(p => `${p.video_id}?fields=${fields}`)]);
  let failed = 0;
  if (numbers.length) {
    const [views, reach, follows, profile] = media.splice(0, numbers.length).map(answer);
    // The reading first, so that today's total is the current one.
    const followers = count(profile?.followers_count);
    if (followers == null) failed++;
    else await saveFollowers(db, account, followers);
    if (!await saveWindow(db, account, [views, reach, follows])) failed++;
  }

  const videos = [], missing = [];
  for (const [i, result] of media.entries()) {
    const item = answer(result), post = posts[i];
    // A removed post has no counters. Don't turn missing values into zeroes.
    if (item === null && JSON.parse(result.body).error.error_subcode === 33) {
      missing.push({ ...post, details: false, views: null, likes: null, comments: null });
      continue;
    }
    if (item?.id !== post.video_id || item.from?.id !== id) {
      failed++;
      continue;
    }
    videos.push({ ...post, published_at: new Date(item.created_time),
      views: item.published ? count(item.views) : null,
      likes: item.published ? count(item.likes?.summary?.total_count) : null,
      comments: item.published ? count(item.comments?.summary?.total_count) : null });
  }
  if (missing.length) {
    const deleted = await deletions(account);
    videos.push(...missing.map(video => ({ ...video, gone: deleted(video) })));
  }
  if (videos.length) await saveVideos(db, facebook_videos, videos);
  await details(db, account, videos.filter(video => video.details));
  if (failed) throw new Error(`${failed} Facebook reads failed; retained previous counts`);
  console.log(`${account.id}: checked Facebook Page and ${posts.length} videos`);
}

/** Share still watching at each step. Only a percentage goes past 5: replays don't take a share that far. */
function retention(value) {
  const points = Object.entries(value ?? {}).sort((a, b) => a[0] - b[0]).map(([, n]) => number(n));
  if (points.includes(null)) return null;
  return curve(Math.max(...points) > 5 ? points.map(n => n / 100) : points);
}

async function details(db, account, videos) {
  const results = (await graph(account.token, videos.flatMap(({ video_id }) => [
    `${video_id}/video_insights?metric=post_video_avg_time_watched,post_video_followers,post_video_view_time,post_video_retention_graph,post_video_social_actions`,
    `${video_id}/video_insights?metric=post_impressions_unique`,
  ]))).map(answer);
  const rows = videos.flatMap(({ post_id }, i) => {
    const [watching, seen] = results.slice(i * 2);
    if (watching === undefined) return [];
    const values = Object.fromEntries([...watching?.data ?? [], ...seen?.data ?? []].map(({ name, values }) => [name, values?.[0]?.value]));
    const average = number(values.post_video_avg_time_watched), total = number(values.post_video_view_time);
    const actions = values.post_video_social_actions;
    return { post_id, reach: number(values.post_impressions_unique), follows: number(values.post_video_followers),
      // Meta leaves out an action nobody took, so comments alone mean no shares.
      shares: number(actions?.SHARE) ?? (actions?.COMMENT == null ? null : 0),
      average_seconds: average == null ? null : average / 1000, watch_seconds: total == null ? null : total / 1000,
      retention: retention(values.post_video_retention_graph) };
  });
  if (rows.length) await saveDetails(db, facebook_videos, rows);
}

async function listing(db, account, now) {
  if (!daily(account, account.listed_at, now)) return;
  await saveListing(db, account, await list(account.token, `${account.external_id}/video_reels?fields=id,description,created_time,picture`, now,
    reel => ({ title: title(reel.description), url: `https://www.facebook.com/reel/${reel.id}`, thumbnail_url: reel.picture ?? null })));
}

async function backfill(db, account, now) {
  const today = pacificDay(now), floor = back(today, KEEP);
  const from = await backfilled(db, account, back(today, 60));
  if (from <= floor) return;
  // Three pieces a run. Meta allows 90 days each, and the clocks going back would put 90 whole days an hour over.
  const starts = [89, 178, 267].map(days => back(from, days)).filter(start => back(start, -89) > floor).map(start => start < floor ? floor : start);
  const results = (await graph(account.token, starts.flatMap((start, i) => window(account.external_id, start, starts[i - 1] ?? from)))).map(answer);
  for (const [i, start] of starts.entries()) {
    const piece = results.slice(i * 3, i * 3 + 3);
    if (piece[0] === undefined) return;
    // Refused or empty: Meta has nothing older.
    const found = await saveWindow(db, account, piece);
    await reached(db, account, found ? start : floor);
    if (!found) return;
  }
}

export const first = [page];
export const later = [listing, backfill];
