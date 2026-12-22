import { channelLinks, savedChannels } from '../../lib/channel-mapping';
import { postVideos, read } from '../../lib/data';
import { ago, platform, today } from '../../lib/format';
import { postResults, sampleSettled } from '../../lib/insights';
import {
  channelAnalytics, channels, COMMENTS, excerpt, find, LIKES, posts, released, settle, total, value, VIEWS,
  type Metric, type Post,
} from '../../lib/postiz';
import {
  facebook, facebookHistory, nativeVideo, unreportedPosts, videoCounters, youtube, youtubeHistory,
  type FacebookDay, type VideoCounter, type YouTubeDay,
} from '../../lib/native-analytics';
import { COLORS, combine, engagement, momentum, summarize, type Account, type Brand, type Report, type Values, type VideoRow } from './model';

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

const YOUTUBE_ID = /^[\w-]{11}$/;

function videoRow(post: Post, date: number, metrics: Metric[] | null | undefined, counter?: VideoCounter, video?: { id: string; title: string }): VideoRow {
  const url = post.releaseURL;
  const youtubeId = platform(post.integration.providerIdentifier).key === 'youtube' ? counter?.video_id || post.releaseId : null;
  return {
    id: post.id, channelId: post.integration.id, videoId: video?.id ?? null, date: new Date(date).toISOString(),
    checked: counter ? ago(counter.checked_at) : null,
    title: video?.title || excerpt(post.content).slice(0, 160) || 'Untitled post',
    href: url && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null,
    poster: youtubeId && YOUTUBE_ID.test(youtubeId) ? `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg` : null,
    views: counter ? counter.views : amount(find(metrics, VIEWS)),
    likes: counter ? counter.likes : amount(find(metrics, LIKES)),
    comments: counter ? counter.comments : amount(find(metrics, COMMENTS)),
    followers: amount(find(metrics, GAINS)),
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
  // Match a partial week/month only to the same elapsed days in the previous period, metric by metric,
  // so a day one period lacks never reads as a drop.
  const current = combine(daily.slice(days));
  const prior = empty();
  for (const key of Object.keys(measures) as (keyof typeof measures)[]) {
    const paired = daily.slice(0, days).filter((_, i) => daily[days + i][key] != null);
    if (paired.length && paired.every(d => d[key] != null)) prior[key] = total(paired.map(d => d[key]));
  }
  prior.engagement = engagement(prior);
  return { daily, current, prior };
}

export async function loadReport(days: number, requested: string, channelIds: string[], timeZone: string) {
  const now = Date.now();
  const local = new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const end = Date.parse(local.format(now));
  const dates = Array.from({ length: 2 * days }, (_, i) => new Date(end + (i + 1 - 2 * days) * DAY).toISOString().slice(0, 10));
  // Compare calendar days in the viewer's zone, not fixed 24-hour periods across DST.
  const inRange = (t: number) => t <= now && local.format(t) >= dates[days];
  // The shared cached feed spans 30 UTC days back, which covers every 7/14/30-day window.
  const [connected, feed, saved] = await Promise.all([
    settle(channels()), settle(posts(today())),
    settle(read(tx => tx<Route[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
      ${savedChannels(tx)} as channels from niches n`)),
  ]);
  if (!connected) return null;
  const active = connected.data.filter(c => !c.disabled);
  const platforms = [...new Set(active.map(c => platform(c.identifier).key))];
  const links = channelLinks(active, saved ?? []);
  const names = new Map(saved?.map(b => [b.id, b.name]));
  const brandOf = (id: string) => {
    const link = links.get(id);
    return link ? names.get(link.brandId) ?? null : null;
  };
  const options = active.map(({ id, name, identifier, profile }) => ({ id, name, identifier, profile: profile ?? '', brand: brandOf(id) }));
  const selected = [...new Set(channelIds)].filter(id => active.some(c => c.id === id));
  const selectedPlatform = requested;
  // Unknown ids or platforms narrow to an empty report; they never widen it.
  const live = active.filter(c => (!channelIds.length || selected.includes(c.id))
    && (!selectedPlatform || platform(c.identifier).key === selectedPlatform));
  const ids = new Set(live.map(c => c.id));
  // Postiz dates posts by schedule; native counters hold when a video actually went live.
  const candidates = (feed?.data ?? []).filter(p => released(p) && ids.has(p.integration.id)
    && (nativeVideo(p) || inRange(Date.parse(p.publishDate))));
  const other = candidates.filter(p => !nativeVideo(p))
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  const [native, pages, counters, metrics, results, generated] = await Promise.all([
    youtubeHistory(live), facebookHistory(live), videoCounters(candidates),
    Promise.all(live.map(c => youtube(c) || facebook(c) ? null : settle(channelAnalytics(c.id, platform(c.identifier).key === 'instagram' ? days : 60)))),
    postResults([...other.slice(0, 10), ...sampleSettled(other, now)], now),
    candidates.length ? settle(postVideos(candidates.map(p => p.id))) : null,
  ]);
  const at = (p: Post) => counters.get(p.id)?.published_at.getTime() ?? Date.parse(p.publishDate);
  const published = candidates.filter(p => inRange(at(p))).sort((a, b) => at(b) - at(a));
  const videos = published.map(p => videoRow(p, at(p), results.get(p.id), counters.get(p.id), generated?.get(p.id)));
  const byChannel = Map.groupBy(videos, v => v.channelId);
  const pending = new Set(unreportedPosts(published, native, counters).map(p => p.id));
  const previousById = new Map<string, Values>();
  const postBased = new Set<string>();
  const missing = new Set<string>();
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
    if (!youtube(c) && !facebook(c) && rows.length && current.views == null && rows.every(v => v.views != null)) {
      postBased.add(network.name);
      for (const key of ['views', 'likes', 'comments'] as const) {
        if (rows.every(v => v[key] != null)) current[key] = total(rows.map(v => v[key]));
        prior[key] = null;
      }
      prior.engagement = null;
    }
    current.engagement = engagement(current);
    if (!(youtube(c) ? native.has(id) : facebook(c) ? pages.has(id) : metrics[i]) || current.views == null) missing.add(id);
    previousById.set(id, prior);
    const stats = summarize([{ ...current, posts: feed ? rows.length : null }], prior);
    const trend = history.slice(-14);
    const complete = trend.length === 14 && Date.parse(trend[13].date) - Date.parse(trend[0].date) === 13 * DAY;
    const direction = youtube(c) || facebook(c) ? (complete && !recent.length ? momentum(trend) : null) : momentum(daily);
    return { id, name, identifier, profile: profile ?? '', brand: brandOf(id), ...stats, daily, pendingViews, momentum: direction };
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
  // Assign colors before filtering so a brand keeps its color when the scope changes.
  const palette = [...new Set(active.flatMap(c => links.get(c.id)?.brandId ?? []))]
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
  const summary = summarize(accounts, previous);

  const label = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const list = (group: { name: string }[]) => group.map(c => c.name).join(', ');
  // Provider days stay as reported; name each channel whose cutoff differs.
  const through = (history: Map<string, { date: string }[]>) => {
    const byDate = Map.groupBy(live.filter(c => history.has(c.id)), c => history.get(c.id)!.at(-1)!.date);
    return [...byDate].sort(([a], [b]) => a.localeCompare(b))
      .map(([date, group]) => `${label.format(Date.parse(date))}${byDate.size > 1 ? ` for ${list(group)}` : ''}`).join(', ');
  };
  const notes = [`Post dates use ${timeZone}. When the release time is unavailable, the scheduled time is shown.`];
  if (native.size) {
    const extra = total(accounts.map(a => a.pendingViews));
    notes.push(`YouTube daily data uses Pacific Time days, through ${through(native)}.`);
    if (pending.size) notes.push(extra == null
      ? `${pending.size} newer YouTube ${pending.size === 1 ? 'post is' : 'posts are'} awaiting view counts.`
      : `Totals include ${extra.toLocaleString('en-US')} views from newer YouTube posts, not yet in the chart.`);
  }
  if (pages.size) notes.push(`Facebook Page Insights use Pacific Time days, through ${through(pages)}. They count views of all Page media and don't report daily comments. See Videos for lifetime video views and comments.`);
  const waiting = (match: (c: typeof live[number]) => boolean, source: string) => {
    const group = live.filter(c => match(c) && missing.has(c.id));
    if (group.length) notes.push(`Waiting for ${source}: ${list(group)}.`);
  };
  waiting(youtube, 'YouTube Analytics');
  waiting(facebook, 'Facebook Page Insights');
  const postiz = live.filter(c => !youtube(c) && !facebook(c));
  for (const [network, group] of Map.groupBy(postiz.filter(c => missing.has(c.id)), c => platform(c.identifier).name)) {
    notes.push(`No ${network} view data from Postiz for ${list(group)}.`);
  }
  const reported = [...new Set(accounts.filter(a => postiz.some(c => c.id === a.id) && a.daily.some(d => d.views != null))
    .map(a => platform(a.identifier).name))];
  if (reported.length) notes.push(`${reported.join(', ')} daily data comes from Postiz, dated as Postiz reports it.`);
  if (!feed) notes.push('Post history is unavailable, so post counts and videos are missing.');
  if (postBased.size) notes.push(`${[...postBased].join(', ')} views come from published posts and aren't in the daily chart.`);
  if ((['views', 'likes', 'comments', 'followers'] as const).some(k => summary[k] != null && previous[k] == null)) {
    notes.push(`Changes show only where both periods are reported for the same days.`);
  }
  if (!saved) notes.push('Brand assignments are unavailable.');
  const report: Report = { days, timeZone, accounts, brands: brands.sort(byViews), videos, total: summary, previous,
    coverage: notes.join(' '), postsAvailable: !!feed, missingChannelIds: accounts.filter(a => missing.has(a.id)).map(a => a.id) };
  return { report, platforms, selectedPlatform, options, selected };
}
