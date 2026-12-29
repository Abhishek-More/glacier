import { accessToken } from '@glacier/accounts';
import * as facebook from './facebook.mjs';
import { cleanup, tick } from './history.mjs';
import * as instagram from './instagram.mjs';
import { dropPosted } from './native-posts.mjs';
import { videoUpdates } from './video-counters.mjs';
import * as youtube from './youtube.mjs';

const platforms = { youtube, facebook, instagram };
// A run may take 270 seconds. Nothing new starts after these, which leaves time to finish.
const FIRST_MS = 150_000, LATER_MS = 200_000;
// Accounts read at the same time. Each has its own limits at the platforms.
const LANES = 10;

/** The ones that waited longest first, so when a run is too short for all of them, the next one starts with the rest. */
const connected = db => db`select a.*,
    (select max(synced_at) from youtube_daily where integration_id = a.id and day > current_date - 60) as reported_at,
    (select max(listed_at) from native_posts where integration_id = a.id) as listed_at,
    (select max(synced_at) from audience where integration_id = a.id) as audience_at
  from accounts a where not disabled and not reconnect and disconnected_at is null order by followers_at nulls first, id`;

/** Works through `items`, `lanes` at a time, and starts none after `until`. */
async function inLanes(items, lanes, until, work) {
  const queue = items.values();
  await Promise.all(Array.from({ length: lanes }, async () => {
    while (Date.now() < until) {
      const { done, value } = queue.next();
      if (done) return;
      await work(value);
    }
  }));
}

/**
 * Post counters, follower totals and daily numbers that are due, then what can wait: older history, details, videos posted
 * without Glacier and audiences. Returns how many reads failed; those keep their last numbers.
 * ponytail: one run handles hundreds of accounts. Past that they are read less often, never skipped; then start one run per workspace.
 */
export async function syncAnalytics(db) {
  // The cleanup drops history for unknown accounts, so an empty table would wipe all of it.
  const [imported] = await db`select 1 from accounts limit 1`;
  if (!imported) {
    console.log('No accounts connected yet');
    return 0;
  }
  let failed = 0;
  const now = Date.now();
  const attempt = async (account, work) => {
    try {
      await work();
      return true;
    } catch (error) {
      console.error(`${account.id}: ${error.code ?? error.message}`);
      failed++;
    }
  };
  await dropPosted(db);
  const accounts = await connected(db);
  const updates = new Map();
  for (const [name, { most }] of Object.entries(platforms)) for (const [id, due] of await videoUpdates(db, name, now, most)) updates.set(id, due);
  const signIn = account => attempt(account, async () => {
    if (!platforms[account.platform].accountId.test(account.external_id)) throw new Error(`Invalid ${account.platform} account`);
    account.token = await accessToken(db, account);
  });

  const first = now + FIRST_MS;
  // YouTube allows so many requests a day for all channels together, and one can ask about 50 videos of any channel.
  const channels = accounts.filter(account => account.platform === 'youtube');
  await inLanes(channels, LANES, first, signIn);
  const workspaces = Map.groupBy(channels.filter(account => account.token), account => account.workspace_id);
  await inLanes([...workspaces.values()], LANES, first, group => attempt(group[0], () => youtube.counters(db, group, updates)));

  const ready = [];
  await inLanes(accounts, LANES, first, async account => {
    if (account.platform !== 'youtube') await signIn(account);
    if (!account.token) return;
    for (const step of platforms[account.platform].first) await attempt(account, () => step(db, account, now, updates.get(account.id) ?? []));
    ready.push(account);
  });
  // Once an hour. Nothing it deletes is urgent.
  if (tick(now) % 6 === 0) await cleanup(db);

  const later = now + LATER_MS;
  const wait = async account => {
    for (const step of platforms[account.platform].later) {
      if (Date.now() > later) return;
      await attempt(account, () => step(db, account, now));
    }
  };
  // YouTube limits requests a minute for all channels together, and one channel's details already take ten at once.
  await Promise.all([[youtube, 1], [facebook, 4], [instagram, 4]].map(([platform, lanes]) =>
    inLanes(ready.filter(account => platforms[account.platform] === platform), lanes, later, wait)));
  return failed;
}
