import 'server-only';
import { cache } from 'react';
import { currentLinks } from './channel-mapping';
import { read } from './data';
import { platform } from './format';
import { recentSamples, type Sample } from './native-analytics';
import { channels } from './posts';
import { zone } from './zone';

const DAY = 86_400_000;
/** How far back habits are read from. Older posts say little about today's viewers. */
export const WINDOW = 180;
/** Posts a brand needs before any hour is suggested. */
export const ENOUGH = 10;

/** `ratio` is the post's views against its own account's median, so a big channel doesn't outvote a small one. */
export type Rated = Sample & { ratio: number };
export type BestTime = { /** 'HH:00' */ time: string; lift: number; posts: number };

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Posts whose first days are over, rated. */
export function rate(samples: Sample[], now: number): Rated[] {
  const settled = samples.filter(s => s.at.getTime() <= now - 3 * DAY);
  return [...Map.groupBy(settled, s => s.account).values()].flatMap(own => {
    const typical = median(own.map(s => s.views));
    return typical ? own.map(s => ({ ...s, ratio: s.views / typical })) : [];
  });
}

/** Up to 4 hours in `zone` when one brand's posts did better than usual, best first. Empty without enough posts. */
export function bestTimes(posts: Rated[], zone: string): BestTime[] {
  if (posts.length < ENOUGH) return [];
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'short' });
  const local = posts.map(p => ({ ratio: p.ratio, when: clock.format(p.at) }));
  return [...Map.groupBy(local, p => p.when.slice(11, 13))].flatMap(([hour, group]) => {
    // One video sent to three platforms is still one try, so the hour needs a second day.
    if (new Set(group.map(p => p.when.slice(0, 10))).size < 2) return [];
    // As if 3 ordinary posts went out in that hour too: a few lucky ones can't win it.
    const lift = (group.length * median(group.map(p => p.ratio))! + 3) / (group.length + 3);
    return lift > 1.05 ? [{ time: `${hour}:00`, lift, posts: group.length }] : [];
  }).sort((a, b) => b.lift - a.lift || b.posts - a.posts).slice(0, 4);
}

/** Every rated post of the workspace in the last WINDOW days. */
export const ratedPosts = cache(async () => rate(await recentSamples(WINDOW), Date.now()));

/**
 * Brand id -> its best hours in the workspace's zone, best first. A brand without enough posts is left out. YouTube's numbers may not
 * be mixed with other platforms', so the side with more posts decides, and the other one only when that finds nothing.
 */
export async function brandBestTimes(): Promise<Map<string, { time: string; lift: number }[]>> {
  const [posts, live, local] = await Promise.all([ratedPosts(), channels(), zone()]);
  const links = await read(tx => currentLinks(tx, live));
  const youtube = new Set(live.filter(c => platform(c.identifier).key === 'youtube').map(c => c.id));
  return new Map([...Map.groupBy(posts, p => links.get(p.account)?.brandId ?? '')].map(([brand, own]) => {
    const sides = [...Map.groupBy(own, p => youtube.has(p.account)).values()].sort((a, b) => b.length - a.length);
    return [brand, sides.map(side => bestTimes(side, local)).find(times => times.length) ?? []] as const;
  }).filter(([brand, times]) => brand && times.length));
}
