import 'server-only';
import type postgres from 'postgres';
import { savedChannels } from './channel-mapping';
import { adoptSettings } from './comments';
import { read } from './data';
import { chartColor, platform } from './format';
import { zone } from './zone';

type Tx = postgres.TransactionSql;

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
export const localTimes = (tx: Tx, zone: string) => tx`array(select to_char(((now() at time zone n.time_zone)::date + t)
  at time zone n.time_zone at time zone ${zone}, 'HH24:MI') from unnest(n.publish_times) t order by 1)`;

/** Moves the workspace to another zone. A brand that posts at 9:00 still posts at 9:00, on the new clock. */
export async function moveZone(tx: Tx, zone: string) {
  const [{ old }] = await tx<{ old: string }[]>`select time_zone as old from workspaces for update`;
  await tx`update workspaces set time_zone = ${zone}`;
  // Brands not saved since zones were added can still be in another one, so theirs are read on the old clock first.
  await tx`update niches n set time_zone = ${zone},
    publish_times = case when n.time_zone = ${old} then n.publish_times else ${localTimes(tx, old)}::time[] end`;
}

/** Whether a niche's (alias n) latest Instagram post was marked as made with AI. */
export const lastMadeWithAi = (tx: Tx) => tx`coalesce((select p.made_with_ai from posts p join channels c on c.integration_id = p.account_id
  where c.niche_id = n.id and c.platform = 'instagram' order by p.publish_at desc limit 1), false)`;

export async function brandSettings() {
  const local = await zone();
  const rows = await read(async tx => [...await tx<Omit<Brand, 'color'>[]>`
    select n.id, n.xmin::text as version, coalesce(nullif(n.brand_name, ''), n.name) as name, n.name as niche,
      ${localTimes(tx, local)} as times, n.default_caption, n.hashtags, ${lastMadeWithAi(tx)} as made_with_ai, ${savedChannels(tx)} as channels
    from niches n order by lower(coalesce(nullif(n.brand_name, ''), n.name))`]);
  // The same order and colors as in Publishing.
  return rows.map((row, i): Brand => ({ ...row, color: chartColor(i % 6 + 1) }));
}

/** What is scheduled on each channel that has something: how many posts, and when the first goes out. */
export const upcoming = () => read(async tx => new Map((await tx<{ id: string; queued: number; next: Date }[]>`
  select account_id as id, count(*)::int as queued, min(publish_at) as next from posts where state = 'queued' and publish_at > now() group by 1`)
  .map(({ id, ...row }) => [id, row])));

/** Makes a brand. Null when there already is one with this name. */
export async function addBrand(tx: Tx, name: string) {
  if (await nameTaken(tx, name)) return null;
  const [made] = await tx<{ id: string }[]>`insert into niches (slug, name, brand_name, voice) values (gen_random_uuid()::text, ${name}, ${name}, '') returning id`;
  return made.id;
}

export async function nameTaken(tx: Tx, name: string, except: string | null = null) {
  const [taken] = await tx`select 1 from niches where lower(coalesce(nullif(brand_name, ''), name)) = lower(${name}) and id is distinct from ${except}::uuid`;
  return !!taken;
}
export const taken = (name: string) => `You already have a brand called ${name}.`;

/** Why a brand can't take a channel on this platform, or ''. Keeps it from getting another one until this transaction ends. */
export async function noRoom(tx: Tx, brand: string, network: string) {
  const [row] = await tx<{ name: string }[]>`select coalesce(nullif(brand_name, ''), name) as name from niches where id = ${brand} for update`;
  if (!row) return 'This brand no longer exists. Reload the page.';
  const [other] = await tx`select 1 from channels where niche_id = ${brand} and platform = ${network}`;
  return other ? `${row.name} already has a channel on ${platform(network).name}.` : '';
}

/** Puts a connected channel in a brand, by id or in a new one by name. Its posts and comments come along. Returns a problem to show, or ''. */
export async function moveToBrand(tx: Tx, id: string, to: { id: string } | { name: string }) {
  const [account] = await tx<{ platform: string }[]>`select platform from accounts where id = ${id} and disconnected_at is null for update`;
  if (!account) return 'This channel is no longer connected.';
  const [old] = await tx<{ niche_id: string }[]>`select niche_id from channels where integration_id = ${id}`;
  if ('id' in to && old?.niche_id === to.id) return '';
  const brand = 'name' in to ? await addBrand(tx, to.name) : to.id;
  if (!brand) return taken((to as { name: string }).name);
  const problem = await noRoom(tx, brand, account.platform);
  if (problem) return problem;
  const [channel] = await tx<{ id: string }[]>`insert into channels (niche_id, platform, integration_id, automated) values (${brand}, ${account.platform}, ${id}, false)
    on conflict (integration_id) do update set niche_id = excluded.niche_id, automated = false returning id`;
  await adoptSettings(tx, channel.id, brand);
  return '';
}
