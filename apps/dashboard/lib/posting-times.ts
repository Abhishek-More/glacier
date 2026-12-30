import 'server-only';
import { gt, sql } from '@glacier/database';
import { posts } from '@glacier/database/schema';
import { brandBestTimes } from './best-times';
import { localTimes } from './brands';
import { currentLinks } from './channel-mapping';
import { read } from './data';
import { channels, settle } from './posts';
import { zone } from './zone';

/** What nextTimes() needs of a brand: its usual 'HH:MM' times, else the hours its posts did best, and when it already has posts coming up. */
export type PostingTimes = { times: string[]; taken: number[] };

/** Every brand's, by id. */
export async function postingTimes(): Promise<Record<string, PostingTimes>> {
  const [local, live] = await Promise.all([zone(), channels()]);
  const { brands, upcoming, links } = await read(async tx => {
    const [brands, upcoming, links] = await Promise.all([
      tx.execute<{ id: string; times: string[] }>(sql`select n.id, ${localTimes(local)} as times from niches n`),
      // A video on three channels is one row for each of them. An hour back, because a post that just went out still fills its time.
      tx.selectDistinct({ account: posts.account_id, at: posts.publish_at }).from(posts).where(gt(posts.publish_at, sql`now() - interval '1 hour'`)),
      currentLinks(tx, live),
    ]);
    return { brands: [...brands], upcoming, links };
  });
  // Only a suggestion, so everything works without it.
  const best = brands.every(b => b.times.length) ? null : await settle(brandBestTimes());
  const taken = Map.groupBy(upcoming, p => links.get(p.account)?.brandId);
  return Object.fromEntries(brands.map(b => [b.id, {
    times: b.times.length ? b.times : best?.get(b.id)?.map(t => t.time) ?? [],
    taken: [...new Set(taken.get(b.id)?.map(p => p.at.getTime()))],
  }]));
}
