import { channelLinks, savedChannels } from '../../lib/channel-mapping';
import { postVideos, read } from '../../lib/data';
import { ago, platform } from '../../lib/format';
import { channels, excerpt, postsBetween, posts, settle, type Post } from '../../lib/posts';
import {
  metaHistory, unreportedPosts, videoCounters, youtubeHistory, type MetaDay, type VideoCounter, type YouTubeDay,
} from '../../lib/native-analytics';
import { combine, engagement, momentum, summarize, type Account, type Brand, type Report, type Values, type VideoRow } from './model';
import { length, shift, span, type Range } from './range';

const DAY = 86_400_000;
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
const byViews = (a: Values, b: Values) => (b.views ?? -1) - (a.views ?? -1);
const list = new Intl.ListFormat('en-US');
const empty = (): Values => ({ views: null, likes: null, comments: null, followers: null, engagement: null });
const onInstagram = ({ identifier }: { identifier: string }) => platform(identifier).key === 'instagram';
const total = (values: (number | null)[]) =>
  values.some(v => v != null) ? values.reduce<number>((a, b) => a + (b ?? 0), 0) : null;

type Route = { id: string; name: string; channels: { id: string; platform: string }[] };

function videoRow(post: Post, counter?: VideoCounter, video?: { id: string; title: string; preview_url: string | null }): VideoRow {
  const url = post.releaseURL;
  return {
    id: post.id, channelId: post.integration.id, date: counter?.published_at.toISOString() ?? post.publishDate,
    checked: counter ? ago(counter.checked_at) : null,
    title: video?.title || excerpt(post.content).slice(0, 160) || 'Untitled post',
    preview: video?.preview_url ?? null,
    href: video ? `/videos/${video.id}` : url && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null,
    views: counter?.views ?? null, likes: counter?.likes ?? null, comments: counter?.comments ?? null,
    // No platform reports new followers for a single video.
    followers: null,
  };
}

function reportedPeriods(history: (YouTubeDay | MetaDay)[], dates: string[], instagram: boolean) {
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
  if (instagram) {
    // Instagram can leave out single numbers. Against a partly missing period, everything would look like growth.
    for (const key of ['likes', 'comments', 'followers'] as const) {
      if (paired.some(d => d[key] == null)) prior[key] = null;
    }
    prior.engagement = engagement(prior);
  }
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
    settle(channels()), settle(posts(day)), range.from < recent ? settle(postsBetween(range.from, recent)) : [],
    settle(read(tx => tx<Route[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
      ${savedChannels(tx)} as channels from niches n`)),
  ]);
  if (!connected) return null;
  const live = connected.filter(c => !c.disabled);
  const ids = new Set(live.map(c => c.id));
  const links = channelLinks(live, saved ?? []);
  const names = new Map(saved?.map(b => [b.id, b.name]));
  // Keyed by id: a post at midnight on the boundary comes back from both reads.
  const published = [...new Map([...scheduled ?? [], ...older ?? []].map(p => [p.id, p])).values()].filter(p => p.state === 'PUBLISHED' && ids.has(p.integration.id)
    && Date.parse(p.publishDate) >= since && Date.parse(p.publishDate) <= until)
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  const [native, meta, counters, generated] = await Promise.all([
    youtubeHistory(live), metaHistory(live), videoCounters(published),
    published.length ? settle(postVideos(published.map(p => p.id))) : null,
  ]);
  const videos = published.map(p => videoRow(p, counters.get(p.id), generated?.get(p.id)));
  const byChannel = Map.groupBy(videos, v => v.channelId);
  const pending = new Set(unreportedPosts(published, native, counters).map(p => p.id));
  const previousById = new Map<string, Values>();
  const accounts = live.map((c): Account => {
    const { id, name, identifier, profile } = c;
    const rows = byChannel.get(id) ?? [];
    const history = native.get(id) ?? meta.get(id) ?? [];
    const { current, prior, daily } = reportedPeriods(history, dates, onInstagram(c));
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
    if (onInstagram(c) && rows.length && current.views == null && rows.every(v => v.views != null)) {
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
    const trend = history.filter(row => row.views != null && row.date <= range.to).slice(-14);
    const complete = trend.length === 14 && Date.parse(trend[13].date) - Date.parse(trend[0].date) === 13 * DAY;
    return { id, name, identifier, profile: profile ?? '', brand: link ? names.get(link.brandId) ?? null : null,
      ...stats, daily, pendingViews, momentum: complete && !recent.length ? momentum(trend) : null };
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

  const gaps: string[] = [];
  const silent = accounts.filter(a => onInstagram(a) && a.daily.slice(days).every(d => d.views == null)).map(a => a.name);
  if (silent.length) {
    gaps.push(`Instagram has no daily views for ${list.format(silent)} in this period. Any totals shown are all-time counts for the posts published then.`);
  }
  // The default range always has these gaps while a channel is new, so only other ranges mention them.
  if (range.key !== '30') {
    for (const [name, group] of Map.groupBy(live, c => platform(c.identifier).name)) {
      const first = group.flatMap(c => (native.get(c.id) ?? meta.get(c.id) ?? []).find(row => row.views != null)?.date ?? []).sort()[0];
      if (first && first > range.from) gaps.push(`${name} views start ${span({ from: first, to: first })}.`);
    }
    if (!older) gaps.push('Older posts couldn’t be loaded.');
  }
  return {
    range, days, gaps, period: range.to === day && range.key !== 'custom' && range.key !== 'month' ? `in the last ${days} days` : `from ${span(range)}`,
    accounts, brands: brands.sort(byViews), videos, total: summarize(accounts, previous), previous,
  };
}
