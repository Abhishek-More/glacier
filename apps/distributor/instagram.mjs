import { and, eq, sql } from '@glacier/database';
import { instagram_daily, instagram_videos } from '@glacier/database/schema';
import { answer, graph, list } from './facebook.mjs';
import { back, backfilled, daily, hourly, KEEP, number, pacificDay, reached, saveAudience, saveFollowerDays, saveFollowers, saveReach, series } from './history.mjs';
import { saveListing, title } from './native-posts.mjs';
import { saveDetails, saveVideos } from './video-counters.mjs';

const totals = ['views', 'likes', 'comments'];

export { accountId, most } from './facebook.mjs';

// Unix time a Pacific day starts, 07:00 or 08:00 UTC depending on DST.
function midnight(date) {
  const summer = Date.parse(`${date}T07:00:00Z`);
  return (pacificDay(summer) === date ? summer : summer + 3_600_000) / 1000;
}

const range = (since, until) => `since=${midnight(since)}&until=${midnight(until)}`;
/** Up to 29 days: Instagram allows 30, and the clocks going back would put 30 whole days an hour over. */
const byDay = (id, metric, since, until) => `${id}/insights?metric=${metric}&period=day&metric_type=time_series&${range(since, until)}`;

// Views, likes and comments only come as one total per request, so each day is its own request. Each number is too, so
// a refused one doesn't take the others with it.
const dayPaths = (id, days) => days.flatMap(date => totals.map(metric =>
  `${id}/insights?metric=${metric}&period=day&metric_type=total_value&${range(date, back(date, -1))}`));

const dayRows = (account, days, answers, gains, reach) => days.map((date, i) => {
  const [views, likes, comments] = totals.map((_, j) => number(answers[i * totals.length + j]?.data?.[0]?.total_value?.value));
  return { integration_id: account.id, day: date, views, likes, comments, followers: gains.get(date) ?? null, reach: reach.get(date) ?? null };
});

// A failed read must not erase a number saved earlier.
const saveDays = (db, rows) => db.insert(instagram_daily).values(rows).onConflictDoUpdate({
  target: [instagram_daily.integration_id, instagram_daily.day],
  set: {
    views: sql`coalesce(excluded.views, instagram_daily.views)`, likes: sql`coalesce(excluded.likes, instagram_daily.likes)`,
    comments: sql`coalesce(excluded.comments, instagram_daily.comments)`, followers: sql`coalesce(excluded.followers, instagram_daily.followers)`,
    reach: sql`coalesce(excluded.reach, instagram_daily.reach)`, synced_at: sql`excluded.synced_at`,
  },
});

/** The account's follower total and daily numbers: what to ask for, and how to save the answers. */
async function numbers(db, account, now) {
  const id = account.external_id, today = pacificDay(now);
  // Instagram revises a day for up to 48 hours. Older days are only read again, once a day, while a number is missing.
  const saved = await db.select({ day: instagram_daily.day }).from(instagram_daily).where(and(eq(instagram_daily.integration_id, account.id),
    sql`(num_nulls(${instagram_daily.views}, ${instagram_daily.likes}, ${instagram_daily.comments}) = 0 or ${instagram_daily.synced_at} > now() - interval '1 day')`));
  const known = new Set(saved.map(row => row.day));
  const days = Array.from({ length: 60 }, (_, i) => back(today, i + 1)).filter((date, i) => i < 3 || !known.has(date));
  const windows = !account.backfilled_to || days.at(-1) < back(today, 29) ? [[29, 0], [58, 29], [60, 58]] : [[29, 0]];
  const paths = [
    `${id}?fields=followers_count`,
    // New followers do come as a daily series, for the last 30 days.
    byDay(id, 'follower_count', back(today, 29), today),
    ...['reach', 'active_follower_count'].flatMap(metric => windows.map(([since, until]) => byDay(id, metric, back(today, since), back(today, until)))),
    ...dayPaths(id, days),
  ];
  return { paths, async save([me, gains, ...rest]) {
    if (!me) throw new Error('Instagram account could not be read');
    const followers = number(me.followers_count);
    if (followers != null) await saveFollowers(db, account, followers);
    const reach = rest.splice(0, windows.length).flatMap(series);
    await saveFollowerDays(db, account.id, rest.splice(0, windows.length).flatMap(series));
    const rows = dayRows(account, days, rest, new Map(series(gains)), new Map(reach));
    await saveDays(db, rows);
    await saveReach(db, instagram_daily, account.id, reach);
    const missing = rows.filter(row => row.views == null).length;
    console.log(`${account.id}: checked Instagram account, ${missing} of ${days.length} days without views`);
  } };
}

async function profile(db, account, now, posts) {
  const due = hourly(account, now) ? await numbers(db, account, now) : null;
  if (!due && !posts.length) return;
  const rest = (await graph(account.token, [...due?.paths ?? [],
    ...posts.flatMap(p => [`${p.video_id}?fields=timestamp,like_count,comments_count`, `${p.video_id}/insights?metric=views`])])).map(answer);
  await due?.save(rest.splice(0, due.paths.length));

  const videos = posts.flatMap((post, i) => {
    const [media, insights] = rest.slice(i * 2);
    if (media === undefined || insights === undefined) return [];
    // A removed post has no counters. Don't turn missing values into zeroes.
    return { ...post, details: post.details && media, published_at: media?.timestamp ? new Date(media.timestamp) : post.published_at,
      views: number(insights?.data?.[0]?.values?.[0]?.value), likes: number(media?.like_count), comments: number(media?.comments_count) };
  });
  if (videos.length) await saveVideos(db, instagram_videos, videos);
  await details(db, account, videos.filter(video => video.details));
  const failed = posts.length - videos.length;
  if (failed) throw new Error(`${failed} Instagram posts could not be read; retained previous counts`);
  if (posts.length) console.log(`${account.id}: checked ${posts.length} Instagram posts`);
}

async function details(db, account, videos) {
  // Two requests each: Instagram refuses all of a request's metrics when it refuses one, and only Reels have a watch time.
  const results = (await graph(account.token, videos.flatMap(({ video_id }) => [
    `${video_id}/insights?metric=reach,saved,shares`,
    `${video_id}/insights?metric=ig_reels_avg_watch_time,ig_reels_video_view_total_time,reels_skip_rate`,
  ]))).map(answer);
  const rows = videos.flatMap(({ post_id }, i) => {
    const pair = results.slice(i * 2, i * 2 + 2);
    if (pair.every(result => result === undefined)) return [];
    const values = Object.fromEntries(pair.flatMap(result => result?.data ?? []).map(({ name, values }) => [name, number(values?.[0]?.value)]));
    const average = values.ig_reels_avg_watch_time, total = values.ig_reels_video_view_total_time;
    return { post_id, reach: values.reach, saves: values.saved, shares: values.shares, skip_percent: values.reels_skip_rate,
      average_seconds: average == null ? null : average / 1000, watch_seconds: total == null ? null : total / 1000 };
  });
  if (rows.length) await saveDetails(db, instagram_videos, rows);
}

async function listing(db, account, now) {
  if (!daily(account, account.listed_at, now)) return;
  const fields = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,timestamp';
  await saveListing(db, account, await list(account.token, `${account.external_id}/media?fields=${fields}`, now, media =>
    media.media_type === 'VIDEO' || media.media_product_type === 'REELS'
      ? { title: title(media.caption), url: media.permalink ?? null, thumbnail_url: media.thumbnail_url ?? null } : null));
}

const genders = { m: 'male', f: 'female' };

async function audience(db, account, now) {
  if (!daily(account, account.audience_at, now)) return;
  const kinds = ['age', 'gender', 'country'];
  const results = (await graph(account.token, kinds.map(kind =>
    `${account.external_id}/insights?metric=follower_demographics_percentage&period=lifetime&metric_type=total_value&breakdown=${kind}`))).map(answer);
  if (results.includes(undefined)) throw new Error('Instagram audience could not be read');
  // Nothing under 100 followers.
  await saveAudience(db, account.id, kinds.flatMap((kind, i) => (results[i]?.data?.[0]?.total_value?.breakdowns?.[0]?.results ?? [])
    .map(({ dimension_values, value }) => [kind, kind === 'gender' ? genders[dimension_values.at(-1)[0].toLowerCase()] : dimension_values.at(-1), number(value)])
    .filter(([, key, percent]) => key && percent != null)
    .sort((a, b) => b[2] - a[2]).slice(0, 20)));
}

async function backfill(db, account, now) {
  const id = account.external_id, today = pacificDay(now), floor = back(today, KEEP);
  const from = await backfilled(db, account, back(today, 60));
  if (from <= floor) return;
  // Three requests a day of history, so ten days a run: two years take half a day.
  const days = Array.from({ length: 10 }, (_, i) => back(from, i + 1)).filter(date => date >= floor);
  const [reach, follows, ...answers] = (await graph(account.token,
    [...['reach', 'active_follower_count'].map(metric => byDay(id, metric, days.at(-1), from)), ...dayPaths(id, days)])).map(answer);
  await saveFollowerDays(db, account.id, series(follows));
  const rows = dayRows(account, days, answers, new Map(), new Map(series(reach)));
  const found = rows.filter(row => [row.views, row.likes, row.comments, row.reach].some(n => n != null));
  if (found.length) await saveDays(db, found);
  const unanswered = answers.indexOf(undefined);
  if (unanswered < 0) return reached(db, account, found.length ? days.at(-1) : floor);
  // Carry on from the first day Instagram didn't answer for, but past one it never answers for.
  if (found.length) await reached(db, account, days[Math.max(0, Math.floor(unanswered / totals.length) - 1)]);
}

export const first = [profile];
export const later = [listing, audience, backfill];
