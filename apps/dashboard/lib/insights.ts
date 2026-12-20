import 'server-only';
import { cacheLife } from 'next/cache';
import { isOnline, read, type Video } from './data';
import { ago, compact, platform } from './format';
import {
  COMMENTS, find, FOLLOWERS, LIKES, postAnalytics, postiz, settle, total, value, VIEWS, type Channel, type Metric, type Post,
} from './postiz';
import { isStalled } from '../components/bits';

const DAY = 86_400_000;

// ---------- Notifications ----------

// Public page: alerts never carry provider, generator or Postiz error text (tokens, URLs, paths). Details live on the linked view.
export type Alert = { tone: 'danger' | 'warning'; title: string; detail: string; href: string; action: string };

type Review = { id: string; title: string; postiz_post_ids: string[] };
type Preview = { id: string; title: string };
type Refresh = { provider: string; at: string };

const REFRESH = /^Could not refresh your (\S+) channel\b/;

/** Postiz's failed token refreshes from its newest 100 notifications, kept to provider and time: the text can carry
 * provider errors. Postiz never clears these, so callers only show recent ones. */
async function refreshFailures() {
  'use cache: remote';
  cacheLife({ stale: 60, revalidate: 900, expire: 7 * 86_400 });
  const { notifications } = await postiz<{ notifications: { content: string; createdAt: string }[] }>('notifications?page=0');
  return notifications.flatMap((n): Refresh[] => {
    const provider = REFRESH.exec(n.content)?.[1];
    return provider ? [{ provider, at: n.createdAt }] : [];
  });
}

const automationState = () => read(async tx => {
  const [[control], automated, previews, [deliveries], [operations], schedules] = await Promise.all([
    tx<{ paused: boolean }[]>`select paused from publication_control`,
    // Automated videos with Postiz posts inside the cached posts window; the live post state decides which await approval.
    tx<Review[]>`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.postiz_post_ids
      from videos v join tips t on t.id = v.tip_id
      where v.pipeline_niche_id is not null and cardinality(v.postiz_post_ids) > 0
        and v.scheduled_at between now() - interval '31 days' and now() + interval '32 days'
      order by v.scheduled_at`,
    tx<Preview[]>`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title
      from videos v join tips t on t.id = v.tip_id
      where v.preview_error is not null and v.preview_url is null order by v.updated_at desc limit 5`,
    // A delivery still pending after 15 minutes belongs to a request that died mid-submit.
    tx<{ unresolved: number }[]>`select count(*)::int as unresolved from deliveries
      where state = 'unknown' or (state = 'pending' and created_at < now() - interval '15 minutes')`,
    tx<{ stuck: number }[]>`select count(*)::int as stuck from post_operations where started_at < now() - interval '5 minutes'`,
    tx<{ brand: string; integrations: string[] }[]>`
      select coalesce(nullif(n.brand_name, ''), n.name) as brand,
        coalesce(array_agg(c.postiz_integration_id) filter (where c.automated), '{}') as integrations
      from niches n left join channels c on c.niche_id = n.id
      where n.status = 'active' and cardinality(n.publish_times) > 0
      group by n.id, n.brand_name, n.name order by brand`,
  ]);
  return {
    paused: control?.paused ?? false, automated: [...automated], previews: [...previews],
    unresolved: deliveries.unresolved, stuck: operations.stuck, schedules: [...schedules],
  };
});

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Everything that needs a person, worst first. Reuses the page's cached Postiz reads; adds one database read and one
 * cached Postiz notifications read. */
export async function alerts({ db, connected, scheduled }: {
  db: { active: Video[]; failed: Video[]; lastSeen: Date | null };
  connected: { data: Channel[] } | null;
  scheduled: { data: Post[] } | null;
}): Promise<Alert[]> {
  const [state, refreshes] = await Promise.all([settle(automationState()), settle(refreshFailures())]);
  const list: Alert[] = [];
  const add = (tone: Alert['tone'], title: string, detail: string, href: string, action: string) =>
    list.push({ tone, title, detail, href, action });

  if (!isOnline(db.lastSeen)) add('danger', 'Generator offline', db.lastSeen ? `Last heartbeat ${ago(db.lastSeen)}` : 'No heartbeat yet', '/system', 'Check system health');
  if (!connected || !scheduled || !refreshes) add('warning', 'Some Postiz data unavailable', 'Post and account alerts may be missing until Postiz responds', '/system', 'Check system health');
  if (!state) add('warning', 'Publishing checks unavailable', 'Automation, delivery and preview status could not be loaded', '/system', 'Check system health');

  for (const v of db.failed) add('danger', `Generation failed: ${v.title ?? v.tip}`, `${v.stage ?? 'Generation'} · ${ago(v.updated_at)}`, `/videos/${v.id}`, 'Open video');
  for (const v of db.active.filter(isStalled)) add('warning', `Stalled: ${v.title ?? v.tip}`, `${v.stage ?? 'Generating'}, no update since ${ago(v.updated_at)}`, `/videos/${v.id}`, 'Open video');
  for (const v of state?.previews ?? []) add('warning', `Preview upload failed: ${v.title}`, 'The preview upload to Postiz failed; retry from the video', `/videos/${v.id}`, 'Open video');

  for (const p of scheduled?.data.filter(p => p.state === 'ERROR') ?? []) {
    add('danger', `Post failed on ${p.integration.name}`, `${platform(p.integration.providerIdentifier).name} · due ${ago(p.publishDate)}`, '/publishing', 'Open publishing');
  }
  if (state?.unresolved) add('warning', `${plural(state.unresolved, 'delivery')} unconfirmed`, 'Postiz never confirmed these posts. Check Publishing before retrying so nothing posts twice', '/publishing', 'Open publishing');
  if (state?.stuck) add('warning', `${plural(state.stuck, 'post change')} unconfirmed`, 'An edit, schedule or delete stopped midway. Check the post in Publishing', '/publishing', 'Open publishing');

  for (const c of connected?.data.filter(c => c.disabled) ?? []) {
    add('warning', `${c.name} is disabled`, `${platform(c.identifier).name} account disabled in Postiz; nothing posts to it`, '/channels', 'Open channels');
  }
  // Postiz's public channel list hides refreshNeeded, so expired logins come from its notifications: last 7 days, latest per platform.
  const recent = Map.groupBy(refreshes?.filter(r => Date.parse(r.at) > Date.now() - 7 * DAY) ?? [], r => r.provider);
  for (const [provider, rs] of recent) {
    // Newest first, as Postiz returns them.
    add('danger', `${platform(provider).name} login could not refresh`,
      `Postiz reported ${rs.length === 1 ? 'a failed refresh' : `${rs.length} failed refreshes`}, latest ${ago(rs[0].at)}. Reconnect the account unless that's done`, '/channels', 'Open channels');
  }

  if (state) {
    if (state.paused) add('warning', 'Automated publishing paused', 'Scheduled slots will not publish until resumed', '/automation', 'Open automation');
    if (connected) {
      const enabled = new Set(connected.data.filter(c => !c.disabled).map(c => c.id));
      for (const s of state.schedules.filter(s => !s.integrations.some(id => enabled.has(id)))) {
        add('warning', `${s.brand} has no enabled automated accounts`, 'Its publishing schedule has nowhere to post', '/automation', 'Open automation');
      }
    }
  }
  // Drafts never publish on their own. Postiz's current post state decides, not videos.status, which can lag behind
  // a schedule or delete. Without posts nothing is claimed; the Postiz alert above covers that.
  const drafted = new Set(scheduled?.data.filter(p => p.state === 'DRAFT').map(p => p.id));
  const awaiting = state?.automated.filter(v => v.postiz_post_ids.some(id => drafted.has(id))) ?? [];
  if (awaiting.length) {
    add('warning', `${awaiting.length} automated ${awaiting.length === 1 ? 'video awaits' : 'videos await'} approval`,
      awaiting.slice(0, 3).map(v => v.title).join(' · '), '/publishing', 'Review drafts');
  }
  const reviewing = new Set(awaiting.flatMap(v => v.postiz_post_ids));
  const drafts = scheduled?.data.filter(p => p.state === 'DRAFT' && !reviewing.has(p.id)) ?? [];
  if (drafts.length) {
    const overdue = drafts.filter(p => Date.parse(p.publishDate) <= Date.now()).length;
    add('warning', `${plural(drafts.length, 'draft')} awaiting review`,
      `${overdue ? `${overdue} past ${overdue === 1 ? 'its' : 'their'} date. ` : ''}Drafts only publish once scheduled`, '/publishing', 'Review drafts');
  }

  return list.sort((a, b) => Number(a.tone === 'warning') - Number(b.tone === 'warning'));
}

// ---------- Analytics ----------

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

/** Per-post results, one read per post id. Settled posts change slowly, so they refresh daily, not every 6 hours. */
export async function postResults(list: Post[], now: number) {
  const unique = [...new Map(list.map(p => [p.id, p])).values()];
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
  if (!counted.length) return none('Postiz returned no per-post views for these posts.');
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
  median: number | null; sampled: number; missing: number; wins: number; contests: number;
};

/** Side-by-side platform numbers from data already loaded: channel totals, the post list and the settled sample. */
export function comparePlatforms({ live, metrics, posts, results, videos, now }: {
  live: Channel[]; metrics: (Metric[] | null)[]; posts: Post[]; results: Result[];
  videos: Map<string, { id: string }>; now: number;
}) {
  const rows = new Map<string, PlatformRow>();
  const row = (identifier: string) => {
    const { key, name, color } = platform(identifier);
    if (!rows.has(key)) rows.set(key, { key, name, color, accounts: 0, labels: [], published: 0, failed: 0, views: null, engagement: null, followers: null, median: null, sampled: 0, missing: 0, wins: 0, contests: 0 });
    return rows.get(key)!;
  };
  const sums = new Map<string, { views: (number | null)[]; likes: (number | null)[]; comments: (number | null)[]; followers: (number | null)[] }>();
  live.forEach((c, i) => {
    const r = row(c.identifier);
    r.accounts++;
    const label = find(metrics[i], VIEWS)?.label;
    if (label && !r.labels.includes(label)) r.labels.push(label);
    const s = sums.get(r.key) ?? { views: [], likes: [], comments: [], followers: [] };
    s.views.push(value(find(metrics[i], VIEWS)));
    s.likes.push(value(find(metrics[i], LIKES)));
    s.comments.push(value(find(metrics[i], COMMENTS)));
    s.followers.push(value(find(metrics[i], FOLLOWERS)));
    sums.set(r.key, s);
  });
  for (const [key, s] of sums) {
    const r = rows.get(key)!;
    r.views = total(s.views);
    r.followers = total(s.followers);
    const reactions = total([total(s.likes), total(s.comments)]);
    r.engagement = r.views && reactions != null ? reactions / r.views : null;
  }
  for (const p of posts) {
    const at = Date.parse(p.publishDate);
    if (at <= now - 30 * DAY || at > now) continue;
    if (p.state === 'PUBLISHED') row(p.integration.providerIdentifier).published++;
    if (p.state === 'ERROR') row(p.integration.providerIdentifier).failed++;
  }
  for (const rs of Map.groupBy(results, r => r.platform).values()) {
    const r = row(rs[0].post.integration.providerIdentifier);
    const views = rs.flatMap(x => (x.views == null ? [] : [x.views]));
    r.sampled = views.length;
    r.missing = rs.length - views.length;
    r.median = median(views);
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
