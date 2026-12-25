import 'server-only';
import { cacheLife } from 'next/cache';
import { demoPostMetrics } from './demo';
import { platform } from './format';
import { nativeVideo } from './native-analytics';
import { postAnalytics, postiz, type Metric } from './postiz';
import { settle, type Post } from './posts';
import { isDemo } from './session';

const DAY = 86_400_000;

// Older posts can use the longer-lived analytics cache.
const SETTLED_MS = 3 * DAY;
// ponytail: newest settled posts only, refreshed daily: at most ~30 Postiz reads a day; widen once API_LIMIT is raised.
const SAMPLE = 30;

async function cachedSettledAnalytics(id: string) {
  'use cache: remote';
  cacheLife({ stale: 3600, revalidate: DAY / 1000, expire: 30 * DAY / 1000 });
  return postiz<Metric[]>(`analytics/post/${encodeURIComponent(id)}?date=30`);
}

async function settledAnalytics(id: string) {
  return await isDemo() ? demoPostMetrics(id) : cachedSettledAnalytics(id);
}

const settled = (p: Post, now: number) => now - Date.parse(p.publishDate) >= SETTLED_MS;

/** Don't spend the Postiz API budget on videos covered by the native sync. */
export async function postResults(list: Post[], now: number) {
  const unique = [...new Map(list.filter(p => !nativeVideo(p)).map(p => [p.id, p])).values()];
  const results = await Promise.all(unique.map(p => settle(settled(p, now) ? settledAnalytics(p.id) : postAnalytics(p.id))));
  return new Map(unique.map((p, i) => [p.id, results[i]]));
}

/** Newest settled posts of the last 30 days, split evenly across platforms and capped at SAMPLE. */
export function sampleSettled(list: Post[], now: number) {
  const since = now - 30 * DAY;
  const groups = Map.groupBy(list.filter(p => Date.parse(p.publishDate) > since && settled(p, now)),
    p => platform(p.integration.providerIdentifier).key);
  const per = Math.max(1, Math.floor(SAMPLE / Math.max(1, groups.size)));
  return [...groups.values()].flatMap(g => g.slice(0, per));
}
