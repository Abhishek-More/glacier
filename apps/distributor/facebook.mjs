import { accessToken } from '@glacier/accounts';
import { count, saveFollowers, saveVideos, videoUpdates } from './video-counters.mjs';

const day = 86_400_000;
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });
const fields = 'id,from{id},created_time,published,views,likes.limit(0).summary(true),comments.limit(0).summary(true)';
const metrics = { page_media_view: 'views', page_actions_post_reactions_like_total: 'likes', page_daily_follows: 'followers' };

/** Up to 50 reads in one request, Meta's limit. One failed read leaves the others intact. */
export async function graph(token, paths) {
  const response = await fetch('https://graph.facebook.com/v27.0/', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` },
    body: new URLSearchParams({ batch: JSON.stringify(paths.map(relative_url => ({ method: 'GET', relative_url }))) }),
    redirect: 'error', signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error(`Meta HTTP ${response.status}`);
  const results = await response.json();
  if (!Array.isArray(results) || results.length !== paths.length) throw new Error('Incomplete Meta batch');
  return results;
}

function daily(account, data) {
  const rows = new Map();
  for (const { name, period, values } of data) {
    if (!Object.hasOwn(metrics, name) || period !== 'day') throw new Error('Unexpected Page Insights metric');
    for (const { end_time, value } of values) {
      // Meta timestamps the exclusive end of the reporting day, including across DST.
      const date = pacific.format(Date.parse(end_time) - 1);
      const row = rows.get(date) ?? { integration_id: account.id, day: date, views: null, likes: null, followers: null };
      // Some Pages return paid and organic views separately.
      const parts = value && typeof value === 'object' ? Object.values(value) : [value];
      row[metrics[name]] = !parts.length || parts.some(n => n == null) ? null : parts.reduce((sum, n) => sum + count(n), 0);
      rows.set(date, row);
    }
  }
  const result = [...rows.values()].filter(row => row.views != null);
  return result;
}

async function syncPage(db, account, posts, now) {
  if (!/^\d+$/.test(account.external_id)) throw new Error('Invalid Facebook Page');
  const token = await accessToken(db, account);
  const today = Date.parse(pacific.format(now));
  const until = new Date(today + day).toISOString().slice(0, 10);
  const since = new Date(today - 60 * day).toISOString().slice(0, 10);
  const insights = `${account.external_id}/insights?period=day&metric=${Object.keys(metrics).join(',')}&since=${since}&until=${until}`;
  const paths = [insights, `${account.external_id}?fields=followers_count`, ...posts.map(p => `${p.video_id}?fields=${fields}`)];
  let failed = 0;
  for (let start = 0; start < paths.length; start += 50) {
    const results = await graph(token, paths.slice(start, start + 50));
    const videos = [];
    for (const [i, result] of results.entries()) {
      if (result?.code !== 200) {
        failed++;
        continue;
      }
      const item = JSON.parse(result.body);
      if (start + i === 0) {
        const rows = daily(account, item.data);
        if (!rows.length) {
          failed++;
          continue;
        }
        await db`insert into facebook_daily ${db(rows)} on conflict (integration_id, day) do update set
          views = excluded.views, likes = excluded.likes, followers = excluded.followers, synced_at = excluded.synced_at
          where (facebook_daily.views, facebook_daily.likes, facebook_daily.followers) is distinct from
                (excluded.views, excluded.likes, excluded.followers) or facebook_daily.synced_at < now() - interval '1 day'`;
        continue;
      }
      if (start + i === 1) {
        const followers = count(item.followers_count);
        if (followers == null) failed++;
        else await saveFollowers(db, account.id, followers);
        continue;
      }
      const post = posts[start + i - 2];
      if (item.id !== post.video_id || item.from?.id !== account.external_id) {
        failed++;
        continue;
      }
      videos.push({ ...post, published_at: new Date(item.created_time),
        views: item.published ? count(item.views) : null,
        likes: item.published ? count(item.likes?.summary?.total_count) : null,
        comments: item.published ? count(item.comments?.summary?.total_count) : null });
    }
    if (videos.length) await saveVideos(db, 'facebook_videos', videos);
  }
  if (failed) throw new Error(`${failed} Facebook reads failed; retained previous counts`);
  console.log(`${account.id}: checked Facebook Page and ${posts.length} videos`);
}

export async function syncFacebook(db, now) {
  let failed = 0;
  const accounts = await db`select * from accounts
    where platform = 'facebook' and not disabled and not reconnect and disconnected_at is null`;
  const updates = await videoUpdates(db, 'facebook', now);
  await db`delete from facebook_daily where not (integration_id = any(${accounts.map(a => a.id)}::text[]))
    or day < current_date - 62 or synced_at < now() - interval '30 days'`;
  for (const account of accounts) {
    try {
      await syncPage(db, account, updates.get(account.id) ?? [], now);
    } catch (error) {
      console.error(`${account.id}: Facebook sync failed (${error.code ?? error.name})`);
      failed++;
    }
  }
  return failed;
}
