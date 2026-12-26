import { accessToken } from '@glacier/accounts';
import * as facebook from './facebook.mjs';
import { cleanup } from './history.mjs';
import * as instagram from './instagram.mjs';
import { dropPosted } from './native-posts.mjs';
import { videoUpdates } from './video-counters.mjs';
import * as youtube from './youtube.mjs';

const platforms = { youtube, facebook, instagram };
// A run may take 270 seconds. Nothing new starts after this, which leaves time to finish.
const LATER_MS = 180_000;

const connected = (db, platform) => db`select a.*,
    (select max(synced_at) from youtube_daily where integration_id = a.id and day > current_date - 60) as reported_at,
    (select max(listed_at) from native_posts where integration_id = a.id) as listed_at,
    (select max(synced_at) from audience where integration_id = a.id) as audience_at
  from accounts a where platform = ${platform} and not disabled and not reconnect and disconnected_at is null order by created_at, id`;

/**
 * Follower totals, daily numbers and post counters that are due, then what can wait: older history, details, videos posted
 * without Glacier and audiences. Returns how many reads failed; those keep their last numbers.
 * ponytail: accounts take turns within one run, which fits dozens. Split by workspace when a run nears its time limit.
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
  const ready = [];
  for (const [name, platform] of Object.entries(platforms)) {
    const [accounts, updates] = await Promise.all([connected(db, name), videoUpdates(db, name, now)]);
    for (const account of accounts) {
      const signedIn = await attempt(account, async () => {
        if (!platform.accountId.test(account.external_id)) throw new Error(`Invalid ${name} account`);
        account.token = await accessToken(db, account);
      });
      if (!signedIn) continue;
      for (const step of platform.first) await attempt(account, () => step(db, account, now, updates.get(account.id) ?? []));
      ready.push([account, platform.later]);
    }
    if (platform === youtube) await cleanup(db);
  }
  for (const [account, steps] of ready) {
    for (const step of steps) {
      if (Date.now() > now + LATER_MS) return failed;
      await attempt(account, () => step(db, account, now));
    }
  }
  return failed;
}
