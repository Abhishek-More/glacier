import 'server-only';
import { cacheLife } from 'next/cache';
import { compact, platform } from './format';
import { nativeVideo } from './native-analytics';
import {
  postAnalytics, postiz, settle, total, type Channel, type Metric, type Post,
} from './postiz';

const DAY = 86_400_000;

// Short-form views mostly land in the first days, so only posts this old are compared on timing.
const SETTLED_MS = 3 * DAY;
// ponytail: newest settled posts only, refreshed daily: at most ~30 Postiz reads a day; widen once API_LIMIT is raised.
const SAMPLE = 30;
/** Fewest posts a slot or platform needs before it's compared. */
export const MIN_POSTS = 3;
// Best slot must beat the platform median by this much to count as a recommendation.
const MIN_LIFT = 1.1;

async function settledAnalytics(id: string) {
  'use cache: remote';
  cacheLife({ stale: 3600, revalidate: DAY / 1000, expire: 30 * DAY / 1000 });
  return postiz<Metric[]>(`analytics/post/${encodeURIComponent(id)}?date=30`);
}

const settled = (p: Post, now: number) => now - Date.parse(p.publishDate) >= SETTLED_MS;
export const platformOf = (p: Post) => platform(p.integration.providerIdentifier).key;

/** Don't spend the Postiz API budget on videos covered by the native sync. */
export async function postResults(list: Post[], now: number) {
  const unique = [...new Map(list.filter(p => !nativeVideo(p)).map(p => [p.id, p])).values()];
  const results = await Promise.all(unique.map(p => settle(settled(p, now) ? settledAnalytics(p.id) : postAnalytics(p.id))));
  return new Map(unique.map((p, i) => [p.id, results[i]]));
}

/** Newest settled posts of the last 30 days, split evenly across platforms and capped at SAMPLE. */
export function sampleSettled(list: Post[], now: number) {
  const since = now - 30 * DAY;
  const groups = Map.groupBy(list.filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) > since && settled(p, now)), platformOf);
  const per = Math.max(1, Math.floor(SAMPLE / Math.max(1, groups.size)));
  const sample = [...groups.values()].flatMap(g => g.sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate)).slice(0, per));
  return { sample, capped: [...groups.values()].some(g => g.length > per) };
}

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = values.toSorted((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export type Result = { post: Post; platform: string; views: number | null };
export type Slot = { key: number; label: string; posts: number; median: number };
export type Timing = { slots: Slot[]; verdict: string; best: Slot | null };

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pad = (n: number) => String(n).padStart(2, '0');
export const HOURS = { key: (d: Date) => d.getUTCHours(), label: (h: number) => `${pad(h)}:00–${pad((h + 1) % 24)}:00 UTC` };
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const DAYS = { key: (d: Date) => d.getUTCDay(), label: (d: number) => `${WEEKDAYS[d]} (UTC)` };

/** Median views per slot for one platform's settled posts; recommends a slot only when the evidence supports it. */
export function timing(results: Result[], { key, label }: typeof HOURS): Timing {
  const counted = results.filter((r): r is Result & { views: number } => r.views != null);
  const groups = Map.groupBy(counted, r => key(new Date(r.post.publishDate)));
  const slots = [...groups].map(([k, rs]) => ({ key: k, label: label(k), posts: rs.length, median: median(rs.map(r => r.views))! }))
    .sort((a, b) => a.key - b.key);
  const supported = slots.filter(s => s.posts >= MIN_POSTS);
  const overall = median(counted.map(r => r.views));
  const none = (verdict: string) => ({ slots, verdict, best: null });
  if (!results.length) return none('No posts old enough yet. Posts count once they are 3 days old.');
  if (!counted.length) return none('No per-post views reported for these posts.');
  if (supported.length < 2) {
    return none(`Not enough data: ${plural(counted.length, 'post')} in ${plural(slots.length, 'slot')}. Comparing needs ${MIN_POSTS}+ posts in at least 2 slots.`);
  }
  const best = supported.reduce((a, b) => (b.median > a.median ? b : a));
  if (!overall) return none('No views recorded yet, so no slot stands out.');
  const lift = best.median / overall;
  if (lift < MIN_LIFT) return none(`No clear winner: the best slot is within ${Math.round((MIN_LIFT - 1) * 100)}% of the typical post.`);
  return {
    slots, best,
    verdict: `${best.label}: median ${compact(best.median)} views over ${plural(best.posts, 'post')}, ${lift.toFixed(1)}× the typical post (${compact(overall)}).`,
  };
}

export type PlatformRow = {
  key: string; name: string; color: string; accounts: number; labels: string[];
  published: number; failed: number; views: number | null; engagement: number | null; followers: number | null;
  wins: number; contests: number;
};

/** Posts and account totals have already been scoped to the requested dates and platforms. */
export function comparePlatforms({ accounts, sources, posts, results, videos }: {
  accounts: { id: string; identifier: string; views: number | null; followers: number | null; engagement: number | null }[];
  sources: Map<string, string>; posts: Post[]; results: Result[]; videos: Map<string, { id: string }>;
}) {
  const rows = new Map<string, PlatformRow>();
  const row = (identifier: string) => {
    const { key, name, color } = platform(identifier);
    if (!rows.has(key)) rows.set(key, { key, name, color, accounts: 0, labels: [], published: 0, failed: 0, views: null, engagement: null, followers: null, wins: 0, contests: 0 });
    return rows.get(key)!;
  };
  for (const [key, group] of Map.groupBy(accounts, c => platform(c.identifier).key)) {
    const r = row(key);
    r.accounts = group.length;
    r.labels = [...new Set(group.flatMap(c => sources.get(c.id) ?? []))];
    r.views = total(group.map(c => c.views));
    r.followers = total(group.map(c => c.followers));
    const reporting = group.filter(c => c.engagement != null && c.views);
    const views = total(reporting.map(c => c.views));
    if (views) r.engagement = reporting.reduce((sum, c) => sum + c.engagement! * c.views!, 0) / views / 100;
  }
  for (const p of posts) {
    if (p.state === 'PUBLISHED') row(p.integration.providerIdentifier).published++;
    if (p.state === 'ERROR') row(p.integration.providerIdentifier).failed++;
  }
  // Head-to-head: the same video on several platforms, all settled, so age doesn't skew it.
  const byVideo = Map.groupBy(results.filter(r => r.views != null && videos.has(r.post.id)), r => videos.get(r.post.id)!.id);
  let shared = 0;
  for (const rs of byVideo.values()) {
    const best = new Map<string, number>();
    for (const r of rs) best.set(r.platform, Math.max(best.get(r.platform) ?? -1, r.views!));
    if (best.size < 2) continue;
    shared++;
    const top = Math.max(...best.values());
    const leaders = [...best].filter(([, v]) => v === top);
    for (const [key] of best) rows.get(key)!.contests++;
    if (leaders.length === 1) rows.get(leaders[0][0])!.wins++;
  }
  return { rows: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)), shared };
}
