import { channelLinks, savedChannels } from '../../lib/channel-mapping';
import { postVideos, read } from '../../lib/data';
import { ago, platform } from '../../lib/format';
import { postResults, sampleSettled } from '../../lib/insights';
import {
  channelAnalytics, channels, COMMENTS, excerpt, find, LIKES, postHistory, posts, settle, total, value, VIEWS,
  type Metric, type Post,
} from '../../lib/postiz';
import {
  facebook, facebookHistory, unreportedPosts, videoCounters, youtube, youtubeHistory,
  type FacebookDay, type VideoCounter, type YouTubeDay,
} from '../../lib/native-analytics';
import { combine, engagement, momentum, summarize, type Account, type Brand, type Report, type Values, type VideoRow } from './model';
import { length, shift, span, type Range } from './range';

const DAY = 86_400_000;
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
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
    followers: amount(find(metrics, GAINS)),
  };
}

/** `totals`: whether Instagram's period totals cover the same days as `dates`. They always end today. */
export function periods(metrics: Metric[] | null, dates: string[], instagram: boolean, totals = true) {
  const days = dates.length / 2;
  const daily = dates.map(date => ({ date, ...empty() }));
  const index = new Map(daily.map(row => [row.date, row]));
  const aggregates = empty();
  for (const key of Object.keys(measures) as (keyof typeof measures)[]) {
    const metric = find(metrics, measures[key]);
    if (!metric || metric.aggregation === 'latest') continue;
    // Instagram returns period totals stamped with the end date, not a one-day spike.
    if (metric.notDaily || (instagram && key !== 'followers' && metric.data?.length === 1)) {
      if (instagram && totals) aggregates[key] = amount(metric);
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

/** A report for `range`, against the same number of days before it. `day` is today in UTC. */
export async function loadReport(range: Range, day: string): Promise<Report | null> {
  const days = length(range);
  const now = Date.now();
  const since = Date.parse(range.from);
  const until = Math.min(now, Date.parse(range.to) + DAY - 1);
  const dates = Array.from({ length: 2 * days }, (_, i) => shift(range.from, i - days));
  // posts() starts 30 days back.
  const recent = shift(day, -30);
  const [connected, scheduled, older, saved] = await Promise.all([
    settle(channels()), settle(posts(day)), range.from < recent ? settle(postHistory(range.from, recent)) : [],
    settle(read(tx => tx<Route[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
      ${savedChannels(tx)} as channels from niches n`)),
  ]);
  if (!connected) return null;
  const live = connected.data.filter(c => !c.disabled);
  const ids = new Set(live.map(c => c.id));
  const links = channelLinks(live, saved ?? []);
  const names = new Map(saved?.map(b => [b.id, b.name]));
  // Keyed by id: a post at midnight on the boundary comes back from both reads.
  const published = [...new Map([...scheduled?.data ?? [], ...older ?? []].map(p => [p.id, p])).values()].filter(p => p.state === 'PUBLISHED' && ids.has(p.integration.id)
    && Date.parse(p.publishDate) >= since && Date.parse(p.publishDate) <= until)
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  // Instagram reports at most 30 days, always ending today.
  const instagramTotals = range.to === day && days <= 30;
  // Days of history that reach the start of the previous period. Postiz accepts up to 90.
  const reach = Math.min(90, (Date.parse(day) - Date.parse(dates[0])) / DAY + 1);
  const [native, pages, counters, metrics, results, generated] = await Promise.all([
    youtubeHistory(live), facebookHistory(live), videoCounters(published),
    Promise.all(live.map(c => youtube(c) || facebook(c) ? null : settle(channelAnalytics(c.id, platform(c.identifier).key !== 'instagram' ? reach : instagramTotals ? days : 30)))),
    postResults([...published.slice(0, 10), ...sampleSettled(published, now)], now),
    published.length ? settle(postVideos(published.map(p => p.id))) : null,
  ]);
  const videos = published.map(p => videoRow(p, results.get(p.id), counters.get(p.id), generated?.get(p.id)));
  const byChannel = Map.groupBy(videos, v => v.channelId);
  const pending = new Set(unreportedPosts(published, native, counters).map(p => p.id));
  const previousById = new Map<string, Values>();
  const accounts = live.map((c, i): Account => {
    const { id, name, identifier, profile } = c;
    const network = platform(identifier);
    const rows = byChannel.get(id) ?? [];
    const history = native.get(id) ?? pages.get(id) ?? [];
    const { current, prior, daily } = youtube(c) || facebook(c)
      ? reportedPeriods(history, dates) : periods(metrics[i], dates, network.key === 'instagram', instagramTotals);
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
    if (!youtube(c) && !facebook(c) && rows.length && current.views == null && rows.every(v => v.views != null)) {
      for (const key of ['views', 'likes', 'comments'] as const) {
        if (rows.every(v => v[key] != null)) current[key] = total(rows.map(v => v[key]));
        prior[key] = null;
      }
      prior.engagement = null;
    }
    current.engagement = engagement(current);
    const before = range.compare ? prior : empty();
    previousById.set(id, before);
    const stats = summarize([{ ...current, posts: scheduled && older ? rows.length : null }], before);
    const link = links.get(id);
    const trend = history.filter(row => row.date <= range.to).slice(-14);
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
  // Assign colors by name so a brand keeps its color when the ranking changes.
  const palette = [...new Set(live.flatMap(c => links.get(c.id)?.brandId ?? []))]
    .sort((a, b) => names.get(a)!.localeCompare(names.get(b)!));
  for (const [id, group] of Map.groupBy(accounts, a => links.get(a.id)?.brandId)) {
    brands.push({
      id: id ?? 'unassigned', name: id ? names.get(id)! : 'Unassigned',
      color: id ? COLORS[palette.indexOf(id) % COLORS.length] : '#64748B',
      channelIds: group.map(a => a.id),
      daily: Array.from({ length: days }, (_, i) => combine(group.map(a => a.daily[days + i]))),
      ...summarize(group, previousFor(group)),
    });
  }

  // The default range always has these gaps while a channel is new, so only other ranges mention them.
  const gaps: string[] = [];
  if (range.key !== '30') {
    for (const [name, group] of Map.groupBy(live.filter(c => youtube(c) || facebook(c)), c => platform(c.identifier).name)) {
      const first = group.flatMap(c => (native.get(c.id) ?? pages.get(c.id) ?? [])[0]?.date ?? []).sort()[0];
      if (first && first > range.from) gaps.push(`${name} views start ${span({ from: first, to: first })}.`);
    }
    const instagram = accounts.filter(a => platform(a.identifier).key === 'instagram');
    if (instagram.some(a => a.daily.slice(days).some(d => d.views == null)) && !instagramTotals) {
      gaps.push('Instagram only reports channel views for the last 30 days.');
    }
    if (!older) gaps.push('Older posts couldn’t be loaded from Postiz.');
  }
  return {
    range, days, gaps, period: range.to === day && range.key !== 'custom' && range.key !== 'month' ? `in the last ${days} days` : `from ${span(range)}`,
    accounts, brands: brands.sort(byViews), videos, total: summarize(accounts, previous), previous,
  };
}
