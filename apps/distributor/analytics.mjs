import { claimChannel, finishChannel, RateLimit, throttle } from '@glacier/accounts/jobs';
import { accessToken } from '@glacier/accounts';
import { and, eq, getColumns, inArray, isNull, max, reason, refusal, sql } from '@glacier/database';
import { accounts as connections, audience, native_posts, youtube_daily } from '@glacier/database/schema';
import * as facebook from './facebook.mjs';
import { cleanup, tick } from './history.mjs';
import * as instagram from './instagram.mjs';
import { inLanes } from './lanes.mjs';
import { dropPosted } from './native-posts.mjs';
import { videoUpdates } from './video-counters.mjs';
import * as youtube from './youtube.mjs';

const platforms = { youtube, facebook, instagram };
// A run may take 270 seconds. Nothing new starts after these, which leaves time to finish.
const FIRST_MS = 150_000, LATER_MS = 200_000;
// Accounts read at the same time. Each has its own limits at the platforms.
const LANES = 10;

/** The latest `column` of an account, in a query on accounts. */
const latest = (db, column, filter) =>
  sql`${db.select({ at: max(column) }).from(column.table).where(and(eq(column.table.integration_id, connections.id), filter))}`.mapWith(column);

/**
 * The ones that waited longest first, so when a run is too short for all of them, the next one starts with the rest.
 * Leaves out TikTok, which Glacier only posts to.
 */
const connected = db => db.select({
  ...getColumns(connections),
  reported_at: latest(db, youtube_daily.synced_at, sql`${youtube_daily.day} > current_date - 60`),
  listed_at: latest(db, native_posts.listed_at),
  audience_at: latest(db, audience.synced_at),
}).from(connections).where(and(inArray(connections.platform, Object.keys(platforms)),
  eq(connections.disabled, false), eq(connections.reconnect, false), isNull(connections.disconnected_at)))
  .orderBy(sql`${connections.followers_at} nulls first`, connections.id);

/**
 * Post counters, follower totals and daily numbers that are due, then what can wait: older history, details, videos posted
 * without Glacier and audiences. Returns how many reads failed; those keep their last numbers.
 * ponytail: one run handles hundreds of accounts. Past that they are read less often, never skipped; then start one run per workspace.
 */
export async function syncAnalytics(db) {
  // The cleanup drops history for unknown accounts, so an empty table would wipe all of it.
  const [imported] = await db.select({ id: connections.id }).from(connections).limit(1);
  if (!imported) {
    console.log('No accounts connected yet');
    return 0;
  }
  let failed = 0;
  const now = Date.now();
  const attempt = async (account, work, group = [account]) => {
    if (account.limited) return;
    try {
      await work();
      return true;
    } catch (error) {
      console.error(`${account.id}: ${(refusal(error) ?? error).code ?? reason(error)}`);
      failed++;
      for (const item of group) {
        item.failed = true;
        if (error instanceof RateLimit) {
          item.limited = true;
          await throttle(db, item.id, error.seconds);
        }
      }
    }
  };
  await dropPosted(db);
  const accounts = await connected(db);
  const updates = new Map();
  for (const [name, { most }] of Object.entries(platforms)) for (const [id, due] of await videoUpdates(db, name, now, most)) updates.set(id, due);
  const signIn = async account => {
    account.lease = await claimChannel(db, account.id, 'analytics');
    if (!account.lease) return;
    await attempt(account, async () => {
      if (!platforms[account.platform].accountId.test(account.external_id)) throw new Error(`Invalid ${account.platform} account`);
      account.token = await accessToken(db, account);
    });
  };

  const first = now + FIRST_MS;
  // YouTube allows so many requests a day for all channels together, and one can ask about 50 videos of any channel.
  const channels = accounts.filter(account => account.platform === 'youtube');
  await inLanes(channels, LANES, first, signIn);
  const workspaces = Map.groupBy(channels.filter(account => account.token), account => account.workspace_id);
  await inLanes([...workspaces.values()], LANES, first, group => attempt(group[0], () => youtube.counters(db, group, updates), group));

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
  await inLanes(accounts.filter(a => a.lease), LANES, Infinity, account =>
    finishChannel(db, account.lease, !!account.failed, 8));
  return failed;
}
