import { accessToken } from '@glacier/accounts';
import { count, counters, saveFollowers, saveVideos, videoUpdates } from './video-counters.mjs';
import { syncFacebook } from './facebook.mjs';
import { syncInstagram } from './instagram.mjs';

const metrics = 'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained,subscribersLost';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

async function report({ external_id, token }, startDate, endDate, dimensions, metrics) {
  const query = new URLSearchParams({ ids: `channel==${external_id}`, startDate, endDate,
    dimensions, metrics, sort: dimensions });
  const columns = `${dimensions},${metrics}`;
  const rows = [];
  for (;;) {
    // Pagination suppresses zero-activity days on plain daily reports. At most 101 rows there.
    if (dimensions !== 'day') {
      query.set('maxResults', '200');
      query.set('startIndex', String(rows.length + 1));
    }
    const response = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${query}`, {
      headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`YouTube HTTP ${response.status}`);
    const data = await response.json();
    if (data.columnHeaders?.map(h => h.name).join() !== columns) throw new Error('Unexpected report columns');
    const page = data.rows ?? [];
    for (const row of page) {
      if (!Array.isArray(row) || row.length !== data.columnHeaders.length || !/^\d{4}-\d\d-\d\d$/.test(row[0]) ||
          row[0] < startDate || row[0] > endDate || !row.slice(dimensions === 'day' ? 1 : 2).every(Number.isSafeInteger)) {
        throw new Error('Invalid YouTube daily row');
      }
      rows.push(row);
    }
    if (dimensions === 'day' || page.length < 200) return rows;
  }
}

async function access(db, account) {
  if (!/^UC[\w-]{22}$/.test(account.external_id)) throw new Error('Invalid YouTube channel');
  return accessToken(db, account);
}

/** Null when the channel hides its count. */
async function subscribers({ external_id, token }) {
  const query = new URLSearchParams({ part: 'statistics', id: external_id, fields: 'items(statistics(subscriberCount,hiddenSubscriberCount))' });
  const response = await fetch(`https://youtube.googleapis.com/youtube/v3/channels?${query}`, {
    headers: { Authorization: `Bearer ${token}` }, redirect: 'error', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`YouTube channel HTTP ${response.status}`);
  const statistics = (await response.json()).items?.[0]?.statistics;
  if (!statistics) throw new Error('YouTube channel not found');
  return statistics.hiddenSubscriberCount ? null : count(statistics.subscriberCount);
}

async function history(account) {
  // Fetch beyond 90 dates because YouTube omits the latest days until processing completes.
  const end = day.format(new Date());
  const start = new Date(Date.parse(end) - 100 * 86_400_000).toISOString().slice(0, 10);
  const daily = await report(account, start, end, 'day', metrics);
  if (!daily.length) throw new Error('No daily report yet');
  const types = await report(account, start, end, 'day,creatorContentType', 'engagedViews');
  const shorts = new Map(types.filter(r => r[1] === 'SHORTS').map(([date, , views]) => [date, views]));
  return daily.slice(-90).map(([day, views, watch_minutes, average_seconds, likes, comments, shares, subscribers_gained, subscribers_lost]) => ({
    integration_id: account.id, day, views, shorts_engaged: shorts.get(day) ?? 0,
    watch_minutes, average_seconds, likes, comments, shares, subscribers_gained, subscribers_lost,
  }));
}

/**
 * Channel totals, daily reports and post counters that are due. Returns how many reads failed; those keep their last numbers.
 * ponytail: accounts take turns within one run, which fits dozens. Split by workspace when a run nears its time limit.
 */
export async function syncAnalytics(db) {
  // The cleanups below drop history for unknown accounts, so an empty table would wipe all of it.
  const [imported] = await db`select 1 from accounts limit 1`;
  if (!imported) {
    console.log('No accounts connected yet');
    return 0;
  }
  let failed = 0;
  const now = Date.now();
  // Keep the daily report at 17:15 UTC, catching up on the next tick if needed.
  const cutoff = new Date(now);
  cutoff.setUTCHours(17, 15, 0, 0);
  if (+cutoff > now) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  const [accounts, synced, updates] = await Promise.all([
    db`select * from accounts where platform = 'youtube' and not disabled and not reconnect and disconnected_at is null`,
    db`select distinct integration_id from youtube_daily where synced_at >= ${cutoff}`,
    videoUpdates(db, 'youtube', now),
  ]);
  const current = new Set(synced.map(row => row.integration_id));
  await db`delete from youtube_daily where not (integration_id = any(${accounts.map(a => a.id)}::text[]))
    or synced_at < now() - interval '30 days'`;
  for (const account of accounts) {
    const batch = updates.get(account.id);
    const recount = !(account.followers_at > now - 3_600_000);
    if (!batch && !recount && current.has(account.id)) continue;
    try {
      account.token = await access(db, account);
    } catch (error) {
      console.error(`${account.id}: ${error.code ?? error.message}`);
      failed++;
      continue;
    }
    if (recount) {
      try {
        await saveFollowers(db, account.id, await subscribers(account));
      } catch (error) {
        console.error(`${account.id}: ${error.code ?? error.message}`);
        failed++;
      }
    }
    if (batch) {
      try {
        const videos = await counters(batch, account.external_id, account.token);
        await saveVideos(db, 'youtube_videos', videos);
        console.log(`${account.id}: checked ${videos.length} YouTube videos`);
      } catch (error) {
        console.error(`${account.id}: ${error.code ?? error.message}`);
        failed++;
      }
    }
    if (current.has(account.id)) continue;
    try {
      const rows = await history(account);
      // Atomic replacement incorporates revisions without duplicating views on reruns.
      await db.begin(async tx => {
        await tx`delete from youtube_daily where integration_id = ${account.id}`;
        await tx`insert into youtube_daily ${tx(rows)}`;
      });
      console.log(`${account.id}: ${rows.length} days, ${rows[0].day} through ${rows.at(-1).day} PT`);
    } catch (error) {
      console.error(`${account.id}: ${error.code ?? error.message}`);
      failed++;
    }
  }
  return failed + await syncFacebook(db, now) + await syncInstagram(db, now);
}
