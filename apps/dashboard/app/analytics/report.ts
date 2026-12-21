import { channelLinks, savedChannels } from '../../lib/channel-mapping';
import { postVideos, read } from '../../lib/data';
import { ago, platform, today } from '../../lib/format';
import { comparePlatforms, platformOf, postResults, sampleSettled } from '../../lib/insights';
import {
  channelAnalytics, channels, COMMENTS, excerpt, find, LIKES, posts, settle, total, value, VIEWS,
  type Metric, type Post,
} from '../../lib/postiz';
import {
  facebook, facebookHistory, unreportedPosts, videoCounters, youtube, youtubeHistory,
  type FacebookDay, type VideoCounter, type YouTubeDay,
} from '../../lib/native-analytics';
import { combine, engagement, momentum, summarize, type Account, type Brand, type Report, type Values, type VideoRow } from './model';

const DAY = 86_400_000;
const byViews = (a: Values, b: Values) => (b.views ?? -1) - (a.views ?? -1);
// Postiz 2.30 reports page_daily_follows and Instagram follower_count as daily gains.
// Never count lifetime followers, subscribers lost, or audience breakdowns as new follows.
const GAINS = [/^(subscribers gained|new followers|followers gained|page followers|follower count|new subscribers|follows)$/i];
const measures = { views: VIEWS, likes: LIKES, comments: COMMENTS, followers: GAINS };
const empty = (): Values => ({ views: null, likes: null, comments: null, followers: null, engagement: null });
const amount = (m?: Metric) => {
  if (!m || (!m.data?.length && m.total == null)) return null;
  const n = value(m);
  return Number.isFinite(n) ? n : null;
};

type Route = { id: string; name: string; channels: { id: string; platform: string }[] };

function videoRow(post: Post, metrics: Metric[] | null | undefined, counter?: VideoCounter, video?: { id: string; title: string; preview_url: string | null }): VideoRow {
  const url = post.releaseURL;
  return {
    id: post.id, channelId: post.integration.id, date: counter?.published_at.toISOString() ?? post.publishDate,
    checked: counter ? ago(counter.checked_at) : null,
    title: video?.title || excerpt(post.content).slice(0, 160) || 'Untitled post',
    preview: video?.preview_url ?? null,
    href: video ? `/videos/${video.id}` : url && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null,
    views: counter ? counter.views : amount(find(metrics, VIEWS)),
    likes: counter ? counter.likes : amount(find(metrics, LIKES)),
    comments: counter ? counter.comments : amount(find(metrics, COMMENTS)),
    followers: amount(find(metrics, GAINS)), lift: null,
  };
}

export function periods(metrics: Metric[] | null, dates: string[], instagram: boolean) {
  const days = dates.length / 2;
  const daily = dates.map(date => ({ date, ...empty() }));
  const index = new Map(daily.map(row => [row.date, row]));
  const aggregates = empty();
  for (const key of Object.keys(measures) as (keyof typeof measures)[]) {
    const metric = find(metrics, measures[key]);
    if (!metric || metric.aggregation === 'latest') continue;
    // Instagram returns period totals stamped with the end date, not a one-day spike.
    if (metric.notDaily || (instagram && key !== 'followers' && metric.data?.length === 1)) {
      if (instagram) aggregates[key] = amount(metric);
      continue;
    }
    for (const point of metric.data ?? []) {
      const row = index.get(point.date.slice(0, 10));
      if (row && point.total != null && Number.isFinite(Number(point.total))) row[key] = Number(point.total);
    }
  }
  for (const row of daily) row.engagement = engagement(row);
  const current = combine(daily.slice(days));
  const prior = combine(daily.slice(0, days));
  for (const key of Object.keys(measures) as (keyof typeof measures)[]) {
    current[key] ??= aggregates[key];
    if (daily.some(d => d[key] == null)) prior[key] = null;
  }
  prior.engagement = engagement(prior);
  return { daily, current, prior };
}

export function reportedPeriods(history: (YouTubeDay | FacebookDay)[], dates: string[]) {
  const days = dates.length / 2;
  const byDate = new Map(history.map(row => [row.date, row]));
  const daily = dates.map(date => {
    const row = byDate.get(date);
    if (!row) return { date, ...empty() };
    const { views, likes, comments, followers } = row;
    return { date, views, likes, comments, followers, engagement: engagement(row) };
  });
  // Match a partial week/month only to the same elapsed days in the previous period.
  const current = combine(daily.slice(days));
  const paired = daily.slice(0, days).filter((_, i) => daily[i + days].views != null);
  const prior = paired.some(d => d.views == null) ? empty() : combine(paired);
  return { daily, current, prior };
}

export async function loadReport(days: number, requested: string) {
  const day = today();
  const now = Date.now();
  const since = Date.parse(day) - (days - 1) * DAY;
  const dates = Array.from({ length: 2 * days }, (_, i) => new Date(since + (i - days) * DAY).toISOString().slice(0, 10));
  const [connected, scheduled, saved] = await Promise.all([
    settle(channels()), settle(posts(day)),
    settle(read(tx => tx<Route[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
      ${savedChannels(tx)} as channels from niches n`)),
  ]);
  if (!connected) return null;
  const active = connected.data.filter(c => !c.disabled);
  const platforms = [...new Set(active.map(c => platform(c.identifier).key))];
  const selectedPlatform = platforms.includes(requested) ? requested : '';
  const live = active.filter(c => !selectedPlatform || platform(c.identifier).key === selectedPlatform);
  const links = channelLinks(active, saved ?? []);
  const names = new Map(saved?.map(b => [b.id, b.name]));
  const ids = new Set(live.map(c => c.id));
  const scoped = (scheduled?.data ?? []).filter(p => ids.has(p.integration.id) && Date.parse(p.publishDate) >= since && Date.parse(p.publishDate) <= now);
  const published = scoped.filter(p => p.state === 'PUBLISHED').sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  const { sample, capped } = sampleSettled(published, now);
  // Reuse the dashboard's bounded post reads for all tabs, including timing and breakouts.
  const [native, pages, counters, metrics, results, generated] = await Promise.all([
    youtubeHistory(live), facebookHistory(live), videoCounters(published),
    Promise.all(live.map(c => youtube(c) || facebook(c) ? null : settle(channelAnalytics(c.id, platform(c.identifier).key === 'instagram' ? days : 60)))),
    postResults([...published.slice(0, 10), ...sample], now),
    published.length ? settle(postVideos(published.map(p => p.id))) : null,
  ]);
  const videos = published.map(p => videoRow(p, results.get(p.id), counters.get(p.id), generated?.get(p.id)));
  const byChannel = Map.groupBy(videos, v => v.channelId);
  const pending = new Set(unreportedPosts(published, native, counters).map(p => p.id));
  const previousById = new Map<string, Values>();
  const sources = new Map<string, string>();
  const postBased = new Set<string>();
  const accounts = live.map((c, i): Account => {
    const { id, name, identifier, profile } = c;
    const network = platform(identifier);
    const rows = byChannel.get(id) ?? [];
    const history = native.get(id) ?? pages.get(id) ?? [];
    const { current, prior, daily } = youtube(c) || facebook(c)
      ? reportedPeriods(history, dates) : periods(metrics[i], dates, network.key === 'instagram');
    const recent = rows.filter(v => pending.has(v.id));
    const pendingViews = total(recent.map(v => v.views));
    if (recent.length) {
      for (const key of ['views', 'likes', 'comments'] as const) {
        const extra = key === 'views' ? pendingViews : total(recent.map(v => v[key]));
        if (extra != null) current[key] = (current[key] ?? 0) + extra;
        else if (!current[key]) current[key] = null;
        prior[key] = null;
      }
      prior.engagement = null;
    }
    const label = pages.has(id) ? 'Facebook Page media views' : history.length
      ? (pendingViews == null ? 'YouTube Analytics' : 'YouTube Analytics + newer posts') : find(metrics[i], VIEWS)?.label;
    if (label) sources.set(id, label);
    if (!youtube(c) && !facebook(c) && rows.length && current.views == null && rows.every(v => v.views != null)) {
      sources.set(id, 'Published posts');
      postBased.add(network.name);
      for (const key of ['views', 'likes', 'comments'] as const) {
        if (rows.every(v => v[key] != null)) current[key] = total(rows.map(v => v[key]));
        prior[key] = null;
      }
      prior.engagement = null;
    }
    current.engagement = engagement(current);
    previousById.set(id, prior);
    const stats = summarize([{ ...current, posts: scheduled ? rows.length : null }], prior);
    const measured = rows.filter(row => row.views != null);
    const sum = measured.reduce((n, row) => n + row.views!, 0);
    if (sum) {
      const baseline = sum / measured.length;
      for (const row of measured) row.lift = row.views! / baseline;
    }
    const link = links.get(id);
    const trend = history.slice(-14);
    const complete = trend.length === 14 && Date.parse(trend[13].date) - Date.parse(trend[0].date) === 13 * DAY;
    const direction = youtube(c) || facebook(c) ? (complete && !recent.length ? momentum(trend) : null) : momentum(daily);
    return { id, name, identifier, profile: profile ?? '', brand: link ? names.get(link.brandId) ?? null : null,
      ...stats, daily, pendingViews, momentum: direction };
  }).sort(byViews);

  function previousFor(group: Account[]) {
    const previous = combine(group.map(a => previousById.get(a.id)!));
    for (const key of Object.keys(previous) as (keyof Values)[]) {
      if (group.some(a => a[key] != null && previousById.get(a.id)![key] == null)) previous[key] = null;
    }
    return previous;
  }
  const previous = previousFor(accounts);
  const brands: Brand[] = [];
  for (const [id, group] of Map.groupBy(accounts, a => links.get(a.id)?.brandId)) {
    if (!id) continue;
    const parts = Array.from(Map.groupBy(group, a => platform(a.identifier).key), ([identifier, rows]) =>
      ({ identifier, views: total(rows.map(a => a.views)) }));
    brands.push({ id, name: names.get(id)!, channels: group.length, parts,
      ...summarize(group, previousFor(group)) });
  }
  const notes = [];
  const latest = [...native.values()].map(rows => rows.at(-1)!.date).sort();
  if (latest.length) {
    const through = latest[0] === latest.at(-1) ? latest[0] : `${latest[0]} to ${latest.at(-1)} by channel`;
    const extra = total(accounts.map(a => a.pendingViews));
    notes.push(`YouTube daily data through ${through} (PT). ${extra == null
      ? 'Recent days are pending.'
      : `Totals include ${extra.toLocaleString('en-US')} views from newer posts, not yet in the chart.`}`);
  }
  if (live.some(c => youtube(c) && !native.has(c.id))) notes.push('Waiting for YouTube Analytics on one or more channels.');
  if (pages.size) notes.push('Facebook views include all Page media. See Posts for lifetime video views and comments.');
  if (live.some(c => facebook(c) && !pages.has(c.id))) notes.push('Waiting for Facebook Page Insights on one or more channels.');
  if (!scheduled) notes.push('Post history is unavailable.');
  const measured = videos.filter(v => v.views != null).length;
  if (measured < videos.length) notes.push(`Breakouts use ${measured} of ${videos.length} posts with reported views.`);
  if (postBased.size) notes.push(`${[...postBased].join(', ')} views come from published posts and aren't in the daily chart.`);
  if (accounts.some(a => a.views == null)) notes.push('Some channels have no view data.');
  if (!saved) notes.push('Brand assignments are unavailable.');
  const report: Report = { days, accounts, brands: brands.sort(byViews), videos,
    total: summarize(accounts, previous), previous, coverage: notes.join(' ') || null };
  const settled = sample.map(post => ({ post, platform: platformOf(post),
    views: counters.get(post.id)?.views ?? amount(find(results.get(post.id), VIEWS)) }));
  const comparison = comparePlatforms({ accounts, sources, posts: scoped, results: settled, videos: generated ?? new Map() });
  return { report, platforms, selectedPlatform, native, settled, capped, hasPosts: !!scheduled, ...comparison };
}
