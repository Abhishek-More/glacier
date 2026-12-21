import postgres from 'postgres';
import { counters, saveVideos, videoUpdates } from './video-counters.mjs';
import { syncFacebook } from './facebook.mjs';

const metrics = 'views,estimatedMinutesWatched,averageViewDuration,likes,comments,shares,subscribersGained,subscribersLost';
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

async function report({ channel_id, token }, startDate, endDate, dimensions, metrics) {
  const query = new URLSearchParams({ ids: `channel==${channel_id}`, startDate, endDate,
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
  if (!/^UC[\w-]{22}$/.test(account.channel_id)) throw new Error('Invalid YouTube channel');
  if (account.token) return account.token;
  const { YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET } = process.env;
  if (!account.renewal || !YOUTUBE_CLIENT_ID || !YOUTUBE_CLIENT_SECRET) throw new Error('Check Postiz grant');
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000),
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: account.renewal,
      client_id: YOUTUBE_CLIENT_ID, client_secret: YOUTUBE_CLIENT_SECRET }),
  });
  if (!response.ok) throw new Error(`YouTube OAuth HTTP ${response.status}`);
  const { access_token } = await response.json();
  if (!access_token) throw new Error('No YouTube access token');
  return access_token;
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
try {
  const now = Date.now();
  // Keep the daily report at 17:15 UTC, catching up on the next tick if needed.
  const cutoff = new Date(now);
  cutoff.setUTCHours(17, 15, 0, 0);
  if (+cutoff > now) cutoff.setUTCDate(cutoff.getUTCDate() - 1);
  const [accounts, posts, synced] = await Promise.all([
    source`select id, channel_id, token, renewal from glacier_youtube.connections`,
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
        const videos = await counters(batch, account.channel_id, account.token);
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
} finally {
  await Promise.all([source.end(), db.end()]);
}
