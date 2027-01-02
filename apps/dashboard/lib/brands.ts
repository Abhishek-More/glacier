import 'server-only';
import { and, count, eq, gt, isNull, ne, sql, type Tx } from '@glacier/database';
import { accounts, channels, niches, posts, workspaces } from '@glacier/database/schema';
import { savedChannels } from './channel-mapping';
import { adoptSettings } from './comments';
import { brandName, isRelease, read } from './data';
import { chartColor, platform } from './format';
import { brandLimit } from './plan';
import { isDemo } from './session';
import { zone } from './zone';

export type Brand = {
  id: string;
  /** Changes with every save, so one editor can't overwrite another's. */
  version: string;
  name: string;
  color: string;
  /** Its first name, which people may still use in chat. */
  niche: string;
  /** Usual 'HH:MM' posting times in the workspace's zone, which Compose suggests. */
  times: string[];
  default_caption: string;
  hashtags: string;
  /** What the brand's latest Instagram post said, which new ones start with. */
  made_with_ai: boolean;
  channels: { id: string; platform: string }[];
};

/** A niche's (alias n) posting times as today's 'HH:MM' in `zone`. */
export const localTimes = (zone: string) => sql`array(select to_char(((now() at time zone n.time_zone)::date + t)
  at time zone n.time_zone at time zone ${zone}, 'HH24:MI') from unnest(n.publish_times) t order by 1)`;

/** Moves the workspace to another zone. A brand that posts at 9:00 still posts at 9:00, on the new clock. */
export async function moveZone(tx: Tx, zone: string) {
  const [{ old }] = await tx.select({ old: workspaces.time_zone }).from(workspaces).for('update');
  await tx.update(workspaces).set({ time_zone: zone });
  // Brands not saved since zones were added can still be in another one, so theirs are read on the old clock first.
  await tx.execute(sql`update niches n set time_zone = ${zone},
    publish_times = case when n.time_zone = ${old} then n.publish_times else ${localTimes(old)}::time[] end`);
}

/** Whether a niche's (alias n) latest Instagram post was marked as made with AI. */
export const lastMadeWithAi = sql`coalesce((select p.made_with_ai from posts p join channels c on c.integration_id = p.account_id
  where c.niche_id = n.id and c.platform = 'instagram' order by p.publish_at desc limit 1), false)`;

export async function brandSettings() {
  const local = await zone();
  const rows = await read(async tx => tx.execute<Omit<Brand, 'color'>>(sql`
    select n.id, n.xmin::text as version, coalesce(nullif(n.brand_name, ''), n.name) as name, n.name as niche,
      ${localTimes(local)} as times, n.default_caption, n.hashtags, ${lastMadeWithAi} as made_with_ai, ${savedChannels} as channels
    from niches n order by lower(coalesce(nullif(n.brand_name, ''), n.name))`));
  // The same order and colors as in Publishing.
  return rows.map((row, i): Brand => ({ ...row, color: chartColor(i % 6 + 1) }));
}

/** What is scheduled on each channel that has something: how many posts, and when the first goes out. */
export const upcoming = () => read(async tx => new Map((await tx
  .select({ id: posts.account_id, queued: count(), next: sql`min(${posts.publish_at})`.mapWith(posts.publish_at) })
  .from(posts).where(and(eq(posts.state, 'queued'), gt(posts.publish_at, sql`now()`))).groupBy(posts.account_id))
  .map(({ id, ...row }) => [id, row])));

/**
 * How many videos have gone out on each brand's current channels, by brand id. A video counts once, however many channels
 * or repeats it went out on. A draft sent to the TikTok app doesn't count. Brands with none are left out.
 */
export async function postedVideos() {
  // Uploads have no video id, and are told apart by their file. The demo doesn't show files, and has no uploads.
  const video = await isDemo() ? posts.video_id : sql`coalesce(${posts.video_id}::text, ${posts.media_url})`;
  return read(async tx => new Map((await tx.select({ id: channels.niche_id, videos: sql<number>`count(distinct ${video})::int` })
    .from(posts).innerJoin(channels, eq(channels.integration_id, posts.account_id)).where(isRelease).groupBy(channels.niche_id))
    .map(row => [row.id, row.videos])));
}

/** Makes a brand. Returns its id, or a problem to show. */
export async function addBrand(tx: Tx, name: string): Promise<{ id: string } | { problem: string }> {
  if (await nameTaken(tx, name)) return { problem: taken(name) };
  const problem = await brandLimit(tx);
  if (problem) return { problem };
  const [made] = await tx.insert(niches).values({ slug: sql`gen_random_uuid()::text`, name, brand_name: name, voice: '' }).returning({ id: niches.id });
  return made;
}

export async function nameTaken(tx: Tx, name: string, except: string | null = null) {
  const [taken] = await tx.select({ id: niches.id }).from(niches)
    .where(and(sql`lower(${brandName}) = lower(${name})`, except === null ? undefined : ne(niches.id, except)));
  return !!taken;
}
export const taken = (name: string) => `You already have a brand called ${name}.`;

/** Why a brand can't take a channel on this platform, or ''. Keeps it from getting another one until this transaction ends. */
export async function noRoom(tx: Tx, brand: string, network: string) {
  const [row] = await tx.select({ name: brandName }).from(niches).where(eq(niches.id, brand)).for('update');
  if (!row) return 'This brand no longer exists. Reload the page.';
  const [other] = await tx.select({ id: channels.id }).from(channels).where(and(eq(channels.niche_id, brand), eq(channels.platform, network)));
  return other ? `${row.name} already has a channel on ${platform(network).name}.` : '';
}

/** Puts a connected channel in a brand, by id or in a new one by name. Its posts and comments come along. Returns a problem to show, or ''. */
export async function moveToBrand(tx: Tx, id: string, to: { id: string } | { name: string }) {
  const [account] = await tx.select({ platform: accounts.platform }).from(accounts).where(and(eq(accounts.id, id), isNull(accounts.disconnected_at))).for('update');
  if (!account) return 'This channel is no longer connected.';
  const [old] = await tx.select({ niche_id: channels.niche_id }).from(channels).where(eq(channels.integration_id, id));
  if ('id' in to && old?.niche_id === to.id) return '';
  const target = 'name' in to ? await addBrand(tx, to.name) : to;
  if ('problem' in target) return target.problem;
  const brand = target.id;
  const problem = await noRoom(tx, brand, account.platform);
  if (problem) return problem;
  const [channel] = await tx.insert(channels).values({ niche_id: brand, platform: account.platform, integration_id: id, automated: false })
    .onConflictDoUpdate({ target: channels.integration_id, set: { niche_id: brand, automated: false } }).returning({ id: channels.id });
  await adoptSettings(tx, channel.id, brand);
  return '';
}
