import { sql, type Db, type Tx } from '@glacier/database';
import type { Channel } from './posts';

export type Brand = { id: string; name: string; channels: { id: string; platform: string }[] };
type Link = { brandId: string; platform?: string };

const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/** Saved routes stay pinned. New accounts can match a brand or a sibling on another platform, never a guess between brands. */
export function channelLinks(live: Pick<Channel, 'id' | 'name'>[], brands: Brand[]) {
  const links = new Map<string, Link>();
  const names = new Map<string, string | null>();
  function register(name: string, id: string) {
    const k = key(name);
    if (!k) return;
    names.set(k, names.has(k) && names.get(k) !== id ? null : id);
  }
  for (const brand of brands) {
    register(brand.name, brand.id);
    for (const c of brand.channels) links.set(c.id, { brandId: brand.id, platform: c.platform });
  }
  for (const c of live) {
    const saved = links.get(c.id);
    if (saved) register(c.name, saved.brandId);
  }
  for (const c of live) {
    if (links.has(c.id)) continue;
    const brandId = names.get(key(c.name));
    if (brandId) links.set(c.id, { brandId });
  }
  return links;
}

/** A niche's (alias n) channels, as Brand has them. */
export const savedChannels = sql`
  coalesce((select json_agg(json_build_object('id', c.integration_id, 'platform', c.platform)
    order by c.platform) from channels c where c.niche_id = n.id), '[]')`;

/** Recheck the same matches against current data before a write. */
export async function currentLinks(db: Db | Tx, live: Channel[]) {
  const brands = await db.execute<Brand>(sql`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
    ${savedChannels} as channels from niches n`);
  return channelLinks(live, brands);
}
