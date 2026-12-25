import postgres from 'postgres';
import { accessToken } from '@glacier/accounts';
import { counters, saveVideos, videoUpdates } from './video-counters.mjs';
import { syncFacebook } from './facebook.mjs';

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

async function access(account) {
  if (!/^UC[\w-]{22}$/.test(account.external_id)) throw new Error('Invalid YouTube channel');
  return accessToken(db, account);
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

const { POSTIZ_READER_URL, DATABASE_URL } = process.env;
if (!POSTIZ_READER_URL || !DATABASE_URL) throw new Error('Set POSTIZ_READER_URL and DATABASE_URL');
const source = postgres(POSTIZ_READER_URL, { max: 1, connect_timeout: 10 });
const db = postgres(DATABASE_URL, { max: 1, connect_timeout: 10 });

async function sync() {
  // The cleanups below drop history for unknown accounts, so an empty table would wipe all of it.
  const [imported] = await db`select 1 from accounts limit 1`;
  if (!imported) {
    console.log('No accounts imported yet');
    return;
  }
  const now = Date.now();
  // Keep the daily report at 17:15 UTC, catching up on the next tick if needed.
  const cutoff = new Date(now);
  cutoff.setUTCHours(17, 15, 0, 0);
  if (+cutoff > now) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  const [accounts, posts, synced] = await Promise.all([
    db`select * from accounts where platform = 'youtube' and not disabled and not reconnect`,
    // Postiz still publishes, so the list of posts comes from its database.
    source`select post_id, integration_id, video_id, published_at from glacier_youtube.published`,
    db`select distinct integration_id from youtube_daily where synced_at >= ${cutoff}`,
  ]);
  const updates = await videoUpdates(db, 'youtube_videos', posts, now);
  const current = new Set(synced.map(row => row.integration_id));
  await db`delete from youtube_daily where not (integration_id = any(${accounts.map(a => a.id)}::text[]))
    or synced_at < now() - interval '30 days'`;
  for (const account of accounts) {
    const batch = updates.get(account.id);
    if (!batch && current.has(account.id)) continue;
    try {
      account.token = await access(account);
    } catch (error) {
      console.error(`${account.id}: ${error.code ?? error.message}`);
      process.exitCode = 1;
      continue;
    }
    if (batch) {
      try {
        const videos = await counters(batch, account.external_id, account.token);
        await saveVideos(db, 'youtube_videos', videos);
        console.log(`${account.id}: checked ${videos.length} YouTube videos`);
      } catch (error) {
        console.error(`${account.id}: ${error.code ?? error.message}`);
        process.exitCode = 1;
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
      process.exitCode = 1;
    }
  }
  await syncFacebook(source, db, now);
}

try {
  await sync();
} finally {
  await Promise.all([source.end(), db.end()]);
}
