import 'server-only';
import type postgres from 'postgres';
import { currentLinks, savedChannels } from './channel-mapping';
import { read } from './data';
import { currentChannels } from './posts';
import { zone } from './zone';

type Tx = postgres.TransactionSql;

export type Brand = {
  id: string;
  /** Changes with every save, so one editor can't overwrite another's. */
  version: string;
  name: string;
  /** Its first name, which people may still use in chat. */
  niche: string;
  /** Paused holds comment replies, not posts or first comments. */
  status: 'active' | 'paused';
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
  return read(async tx => [...await tx<Brand[]>`
    select n.id, n.xmin::text as version, coalesce(nullif(n.brand_name, ''), n.name) as name, n.name as niche, n.status,
      ${localTimes(tx, local)} as times, n.default_caption, n.hashtags, ${lastMadeWithAi(tx)} as made_with_ai, ${savedChannels(tx)} as channels
    from niches n order by 3`]);
}

/** The brand with this name, made if there is none. */
async function named(tx: Tx, name: string) {
  const [known] = await tx<{ id: string }[]>`select id from niches where lower(coalesce(nullif(brand_name, ''), name)) = ${name.toLowerCase()} order by created_at limit 1`;
  if (known) return known.id;
  const [made] = await tx<{ id: string }[]>`insert into niches (slug, name, brand_name, voice) values (gen_random_uuid()::text, ${name}, ${name}, '') returning id`;
  return made.id;
}

/** Gives newly connected accounts a brand: the one that matches by name, or a new one. Accounts that have one keep it. */
export async function giveBrands(tx: Tx, ids: string[]) {
  const live = await currentChannels(tx);
  for (const { id, identifier, name } of live.filter(c => ids.includes(c.id))) {
    // Again each time, so a Page and its Instagram account connected together share the brand the first one made.
    const brand = (await currentLinks(tx, live)).get(id)?.brandId ?? await named(tx, name.trim().slice(0, 80) || 'My brand');
    await tx`insert into channels (niche_id, platform, integration_id, automated) values (${brand}, ${identifier}, ${id}, false)
      on conflict (integration_id) do nothing`;
  }
}

/** Moves an account to a brand, by id or by name. Returns a problem to show, or ''. */
export async function moveToBrand(tx: Tx, id: string, to: { id: string } | { name: string }) {
  const [account] = await tx<{ platform: string }[]>`select platform from accounts where id = ${id} and disconnected_at is null for update`;
  if (!account) return 'This account is no longer connected.';
  const brand = 'name' in to ? await named(tx, to.name) : (await tx<{ id: string }[]>`select id from niches where id = ${to.id}`)[0]?.id;
  if (!brand) return 'This brand no longer exists. Reload the page.';
  const [old] = await tx<{ niche_id: string }[]>`select niche_id from channels where integration_id = ${id}`;
  if (old?.niche_id === brand) return '';
  await tx`insert into channels (niche_id, platform, integration_id, automated) values (${brand}, ${account.platform}, ${id}, false)
    on conflict (integration_id) do update set niche_id = excluded.niche_id, automated = false`;
  // Nothing is lost: a brand with settings, replies, topics or products of its own stays.
  if (old) await tx`delete from niches n where id = ${old.niche_id} and default_caption = '' and hashtags = '' and publish_times = '{}'
    and not exists (select 1 from channels where niche_id = n.id)
    and not exists (select 1 from tips where niche_id = n.id) and not exists (select 1 from products where niche_id = n.id)
    and not exists (select 1 from comment_templates where niche_id = n.id)`;
  return '';
}
