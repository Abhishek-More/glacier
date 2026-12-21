import type postgres from 'postgres';
import type { Channel } from './postiz';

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

export const savedChannels = (sql: postgres.Sql | postgres.TransactionSql) => sql`
  coalesce((select json_agg(json_build_object('id', c.postiz_integration_id, 'platform', c.platform, 'automated', c.automated)
    order by c.platform) from channels c where c.niche_id = n.id), '[]')`;

/** Recheck the same matches against fresh Postiz and database data before a write. */
export async function currentLinks(sql: postgres.Sql | postgres.TransactionSql, live: Channel[]) {
  const brands = await sql<Brand[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
    ${savedChannels(sql)} as channels from niches n`;
  return channelLinks(live, brands);
}
