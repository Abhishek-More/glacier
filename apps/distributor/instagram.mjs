import { accessToken } from '@glacier/accounts';
import { graph } from './facebook.mjs';
import { saveFollowers, saveVideos, videoUpdates } from './video-counters.mjs';

const day = 86_400_000;
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const totals = ['views', 'likes', 'comments'];
// Bad parameter or missing post, no permission. Asking again soon won't change the answer.
const refused = [10, 100, 200];

const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const at = (today, daysAgo) => new Date(today - daysAgo * day).toISOString().slice(0, 10);

// Unix time a Pacific day starts, 07:00 or 08:00 UTC depending on DST.
function midnight(date) {
  const summer = Date.parse(`${date}T07:00:00Z`);
  return (pacific.format(summer) === date ? summer : summer + 3_600_000) / 1000;
}

/** The answer, null when Instagram refused, or undefined when it is worth asking again. */
function answer(result) {
  const body = JSON.parse(result?.body ?? 'null');
  if (result?.code === 200) return body;
  return refused.includes(body?.error?.code) ? null : undefined;
}

async function syncAccount(db, account, posts, now) {
  const id = account.external_id;
  if (!/^\d+$/.test(id)) throw new Error('Invalid Instagram account');
  const token = await accessToken(db, account);
  const today = Date.parse(pacific.format(now));
  // Instagram revises a day for up to 48 hours. Older days are only read again, once a day, while a number is missing.
  const saved = await db`select to_char(day, 'YYYY-MM-DD') as day from instagram_daily where integration_id = ${account.id}
    and (num_nulls(views, likes, comments) = 0 or synced_at > now() - interval '1 day')`;
  const known = new Set(saved.map(row => row.day));
  const days = Array.from({ length: 60 }, (_, i) => at(today, i + 1)).filter((date, i) => i < 3 || !known.has(date));

  // Views, likes and comments only come as one total per request, so each day is its own request. Each number is too, so
  // a refused one doesn't take the others with it.
  const paths = [
    `${id}?fields=followers_count`,
    // New followers do come as a daily series, for the last 30 days.
    `${id}/insights?metric=follower_count&period=day&metric_type=time_series&since=${midnight(at(today, 29))}&until=${midnight(at(today, 0))}`,
    ...days.flatMap(date => {
      const range = `since=${midnight(date)}&until=${midnight(at(Date.parse(date), -1))}`;
      return totals.map(metric => `${id}/insights?metric=${metric}&period=day&metric_type=total_value&${range}`);
    }),
    ...posts.flatMap(p => [`${p.video_id}?fields=timestamp,like_count,comments_count`, `${p.video_id}/insights?metric=views`]),
  ];
  const results = [];
  for (let start = 0; start < paths.length; start += 50) results.push(...await graph(token, paths.slice(start, start + 50)));
  const [profile, gains, ...rest] = results.map(answer);
  if (!profile) throw new Error('Instagram account could not be read');
  const followers = number(profile.followers_count);
  if (followers != null) await saveFollowers(db, account.id, followers);

  const rows = new Map(days.map((date, i) => {
    const [views, likes, comments] = totals.map((_, j) => number(rest[i * totals.length + j]?.data?.[0]?.total_value?.value));
    return [date, { integration_id: account.id, day: date, views, likes, comments, followers: null }];
  }));
  for (const { end_time, value } of gains?.data?.[0]?.values ?? []) {
    // Meta timestamps the exclusive end of the day.
    const row = rows.get(pacific.format(Date.parse(end_time) - 1));
    if (row) row.followers = number(value);
  }
  // A failed read must not erase a number saved earlier.
  await db`insert into instagram_daily ${db([...rows.values()])} on conflict (integration_id, day) do update set
    views = coalesce(excluded.views, instagram_daily.views), likes = coalesce(excluded.likes, instagram_daily.likes),
    comments = coalesce(excluded.comments, instagram_daily.comments), followers = coalesce(excluded.followers, instagram_daily.followers),
    synced_at = excluded.synced_at`;

  const videos = [];
  posts.forEach((post, i) => {
    const start = days.length * totals.length + i * 2;
    const media = rest[start], insights = rest[start + 1];
    if (media === undefined || insights === undefined) return;
    // A removed post has no counters. Don't turn missing values into zeroes.
    videos.push({ ...post, published_at: media?.timestamp ? new Date(media.timestamp) : post.published_at,
      views: number(insights?.data?.[0]?.values?.[0]?.value), likes: number(media?.like_count), comments: number(media?.comments_count) });
  });
  if (videos.length) await saveVideos(db, 'instagram_videos', videos);
  const failed = posts.length - videos.length;
  if (failed) throw new Error(`${failed} Instagram posts could not be read; retained previous counts`);
  const missing = [...rows.values()].filter(row => row.views == null).length;
  console.log(`${account.id}: checked Instagram account and ${posts.length} posts, ${missing} of ${days.length} days without views`);
}

export async function syncInstagram(db, now) {
  let failed = 0;
  const accounts = await db`select * from accounts
    where platform = 'instagram' and not disabled and not reconnect and disconnected_at is null`;
  const updates = await videoUpdates(db, 'instagram', now);
  await db`delete from instagram_daily where not (integration_id = any(${accounts.map(a => a.id)}::text[]))
    or day < current_date - 62 or synced_at < now() - interval '30 days'`;
  for (const account of accounts) {
    try {
      await syncAccount(db, account, updates.get(account.id) ?? [], now);
    } catch (error) {
      console.error(`${account.id}: ${error.code ?? error.message}`);
      failed++;
    }
  }
  return failed;
}
