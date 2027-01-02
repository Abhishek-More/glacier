import { and, eq, exists, gt, isNotNull, isNull, ne, notExists, notInArray, or, sql } from '@glacier/database';
import {
  accounts, audience, facebook_daily, facebook_videos, follower_daily, instagram_daily, instagram_videos, native_posts, posts, youtube_daily, youtube_videos,
} from '@glacier/database/schema';

const hour = 3_600_000;
const day = 24 * hour;
const pacific = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

/** How many days back to ask for, what Meta and YouTube's rules allow. */
export const KEEP = 730;

/** The Pacific day of a moment, which is how all three platforms report. */
export const pacificDay = ms => pacific.format(ms);
export const back = (date, days) => new Date(Date.parse(date) - days * day).toISOString().slice(0, 10);

// The timer starts the sync at :05, :15, …; compare scheduled ticks so startup jitter
// cannot make a 9m59s interval skip an entire refresh.
export const tick = ms => Math.floor((ms - 5 * 60_000) / (10 * 60_000));

/** Whether an account's follower total and daily numbers are due. They move slowly, so once an hour. */
export const hourly = ({ followers_at }, now) => !followers_at || tick(now) - tick(+followers_at) >= 6;

/** Whether something done once a day is due, given when it last left a trace. */
export function daily(account, last, now) {
  const age = now - last;
  // A failed one is tried again for an hour.
  if (age < day + hour) return age >= day;
  // Many accounts have nothing to save, so nothing says when they were asked: new ones go at once, the others in their own ten minutes of the day.
  return !account.backfilled_to || [...account.id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) % 144, 0) === tick(now) % 144;
}

/** A positive number, or null when the platform gave none. */
export const number = value => Number.isFinite(value) && value >= 0 ? value : null;

/** [day, number] pairs from a Meta daily series, leaving out days without a number. */
export const series = body => (body?.data?.[0]?.values ?? [])
  // Meta timestamps the exclusive end of the reporting day, including across DST.
  .map(({ end_time, value }) => [pacificDay(Date.parse(end_time) - 1), number(value)])
  .filter(([, value]) => value != null);

/** A value for raw SQL that takes jsonb. The column only says how to send it. */
export const json = value => sql.param(value, posts.options);

/** For an upsert: these columns take the new row's values. */
export const incoming = (...columns) => Object.fromEntries(columns.map(column => [column, sql`excluded.${sql.identifier(column)}`]));

/** Only fills days that are already saved. */
export const saveReach = (db, table, id, days) => days.length && db.execute(sql`
  update ${table} t set reach = d.reach from jsonb_to_recordset(${json(days.map(([day, reach]) => ({ day, reach })))}) d(day date, reach bigint)
  where t.integration_id = ${id} and t.day = d.day and t.reach is distinct from d.reach`);

/** Null when the account hides its count. */
export async function saveFollowers(db, account, followers) {
  // Signed out for longer than the usual reads go back, so there is a gap to load again.
  const [row] = await db.update(accounts).set({
    followers, followers_at: sql`now()`,
    backfilled_to: sql`case when ${accounts.followers_at} < now() - interval '60 days' then null else ${accounts.backfilled_to} end`,
  }).where(eq(accounts.id, account.id)).returning({ backfilled_to: accounts.backfilled_to });
  account.backfilled_to = row?.backfilled_to;
  if (followers != null) {
    await db.insert(follower_daily).values({ integration_id: account.id, day: sql`(now() at time zone 'America/Los_Angeles')::date`, followers })
      .onConflictDoUpdate({ target: [follower_daily.integration_id, follower_daily.day], set: incoming('followers') });
  }
}

/** Past totals. A reading made on the day itself wins. */
export const saveFollowerDays = (db, id, days) => days.length &&
  db.insert(follower_daily).values(days.map(([day, followers]) => ({ integration_id: id, day, followers }))).onConflictDoNothing();

/** Replaces everything known about who follows or watches an account. */
export const saveAudience = (db, id, rows) => db.transaction(async tx => {
  await tx.delete(audience).where(eq(audience.integration_id, id));
  if (rows.length) await tx.insert(audience).values(rows.map(([kind, key, percent]) => ({ integration_id: id, kind, key, percent })));
});

export const reached = (db, account, date) => db.update(accounts).set({ backfilled_to: date }).where(eq(accounts.id, account.id));

/** The oldest day asked for so far. `recent` is where the usual reads start, which is as far as a new account has got. */
export async function backfilled(db, account, recent) {
  if (account.backfilled_to) return account.backfilled_to;
  await reached(db, account, recent);
  return recent;
}

/**
 * Deletes the numbers of accounts that are gone or were disconnected 6 days ago, because YouTube wants them gone within 7, and
 * counters whose post is gone. An expired sign-in keeps its history, except that YouTube allows 30 days without confirming
 * access. Run it after the YouTube readings, which confirm that.
 */
export async function cleanup(db) {
  const kept = db.select({ id: accounts.id }).from(accounts).where(and(
    or(isNull(accounts.disconnected_at), gt(accounts.disconnected_at, sql`now() - interval '6 days'`)),
    or(ne(accounts.platform, 'youtube'), sql`coalesce(${accounts.followers_at}, ${accounts.created_at}) > now() - interval '30 days'`),
  ));
  const videos = [youtube_videos, facebook_videos, instagram_videos];
  for (const table of [...videos, youtube_daily, facebook_daily, instagram_daily, follower_daily, native_posts, audience]) {
    await db.delete(table).where(notInArray(table.integration_id, kept));
  }
  // So that connecting it again loads everything again.
  await db.update(accounts).set({ backfilled_to: null }).where(and(isNotNull(accounts.backfilled_to), notInArray(accounts.id, kept)));
  const one = { one: sql`1` }, published = eq(posts.state, 'published');
  for (const table of videos) {
    // Before any published post exists here, the saved counters belong to posts still waiting to be imported.
    await db.delete(table).where(and(
      exists(db.select(one).from(posts).where(published)),
      notExists(db.select(one).from(posts).where(and(eq(posts.id, table.post_id), eq(posts.account_id, table.integration_id), published))),
      notExists(db.select(one).from(native_posts).where(eq(native_posts.id, table.post_id))),
    ));
  }
}
