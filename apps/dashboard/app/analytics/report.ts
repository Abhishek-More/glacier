import { median } from '../../lib/best-times';
import { channelLinks, savedChannels } from '../../lib/channel-mapping';
import { isStudio, postVideos, read, type PostVideo } from '../../lib/data';
import { ago, platform } from '../../lib/format';
import {
  accountHistory, outsidePosts, postTimes, retentionCurves, unreportedPosts, videoCounters, type AccountDay, type OutsidePost, type VideoCounter,
} from '../../lib/native-analytics';
import { channels, excerpt, postsBetween, posts, settle, type Post } from '../../lib/posts';
import { postTags, tags } from '../../lib/tags';
import {
  combine, engagement, momentum, none, percentChange, SUMS, thin,
  type Account, type Brand, type Chart, type PostRow, type Report, type Series, type Stack, type Summary, type TagRow, type Values,
} from './model';
import { EVERYTHING, length, shift, span, type Filter, type Range } from './range';

const DAY = 86_400_000;
/** A follower total still counts this many days after its reading. */
const CARRY = 7;
const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)', 'var(--chart-6)'];
const UNASSIGNED = 'unassigned';
const byViews = (a: Values, b: Values) => (b.views ?? -1) - (a.views ?? -1);
const list = new Intl.ListFormat('en-US');
const on = (key: string) => ({ identifier }: { identifier: string }) => platform(identifier).key === key;
const [onInstagram, onYouTube] = [on('instagram'), on('youtube')];
const https = (url: string | null) => url && URL.canParse(url) && new URL(url).protocol === 'https:' ? url : null;
const utcDay = (at: number | Date) => new Date(at).toISOString().slice(0, 10);
const total = (values: Series) => values.some(v => v != null) ? values.reduce<number>((a, b) => a + (b ?? 0), 0) : null;

type Route = { id: string; name: string; channels: { id: string; platform: string }[] };
/** One day of one channel. `total` is all its followers. */
export type ChannelDay = Values & { date: string; reach: number | null; total: number | null };

const numbers = (c?: VideoCounter) => ({
  views: c?.views ?? null, likes: c?.likes ?? null, comments: c?.comments ?? null, shares: c?.shares ?? null, saves: c?.saves ?? null, reach: c?.reach ?? null,
  follows: c?.follows ?? null, watch: c?.watch ?? null, average: c?.average ?? null, percent: c?.percent ?? null, skip: c?.skip ?? null,
  engagement: c ? engagement(c) : null, checked: c ? ago(c.checked_at) : null,
});
const glacierRow = (post: Post, counter?: VideoCounter, video?: PostVideo): PostRow => ({
  ...numbers(counter), id: post.id, channelId: post.integration.id, at: counter?.published_at.getTime() ?? Date.parse(post.publishDate),
  title: video?.title || post.title || excerpt(post.content).slice(0, 160) || 'Untitled post',
  url: https(post.releaseURL), library: video ? `/videos/${video.id}` : null, video: https(video ? video.preview_url : post.media), image: https(video?.thumbnail_url ?? null), outside: false, tags: [], curve: null,
});
const outsideRow = (post: OutsidePost, counter?: VideoCounter): PostRow => ({
  ...numbers(counter), id: post.id, channelId: post.account, at: post.at.getTime(), title: post.title.slice(0, 160) || 'Untitled post',
  url: https(post.url), library: null, video: null, image: https(post.thumbnail), outside: true, tags: [], curve: null,
});

/** Totals for the range, and for the days of the comparison that match a reported one. A number missing on any of those has no comparison. */
function periods(now: Values[], before: Values[]) {
  const current = combine(now);
  const prior = none();
  for (const key of [...SUMS, 'seconds'] as const) {
    // Match a partial week or month only to the same elapsed days. Against a partly missing period, everything would look like growth.
    const paired = before.filter((_, i) => now[i][key] != null);
    if (paired.length && paired.every(day => day[key] != null)) prior[key] = combine(paired)[key];
  }
  const partial = (['likes', 'comments'] as const).some(key => current[key] != null && prior[key] == null);
  prior.engagement = partial ? null : engagement(prior);
  return { current, prior };
}

/** One follower total per date. A missed reading keeps the last one for up to a week. */
function carry(readings: Map<string, number> | undefined, dates: string[]): Series {
  let last: number | null = null, age = 0;
  return dates.map(date => {
    const reading = readings?.get(date);
    if (reading != null) [last, age] = [reading, 0];
    else if (++age > CARRY) last = null;
    return last;
  });
}

/** Adds up series day by day, only where all of them have a number. */
const together = (rows: Series[]): Series => rows.length
  ? rows[0].map((_, i) => rows.some(row => row[i] == null) ? null : rows.reduce((sum, row) => sum + row[i]!, 0)) : [];

/** The last total in a series that starts the day before the range, and how far it moved. */
function growth(totals: Series) {
  const known = totals.filter(v => v != null);
  return { total: known.at(-1) ?? null, net: known.length > 1 ? known.at(-1)! - known[0] : null };
}

/** Per tag, from the shown posts. Posts with several tags count for each. */
function tagRows(posts: PostRow[], all: Report['options']['tags']): TagRow[] {
  const row = (id: string, name: string, color: string, own: PostRow[]): TagRow => {
    const known = (key: 'views' | 'percent') => own.flatMap(p => p[key] ?? []);
    const sums = combine(own.map(p => ({ ...none(), views: p.views, engagement: p.engagement })));
    const curves = own.flatMap(p => p.curve ? [p.curve] : []);
    return { id, name, color, posts: own.length, views: sums.views, typical: median(known('views')), engagement: sums.engagement, percent: median(known('percent')),
      curve: curves.length ? curves[0].map((_, i) => median(curves.map(c => c[i]))!) : null };
  };
  const rows = all.map(t => row(t.id, t.name, `var(--chart-${t.color})`, posts.filter(p => p.tags.includes(t.id)))).filter(t => t.posts);
  const rest = posts.filter(p => !p.tags.length);
  return rows.length && rest.length ? [...rows, row('', 'No tag', 'var(--muted-foreground)', rest)] : rows;
}

/**
 * A report for `range`, against `range.compare` when set, narrowed to `wanted`. `day` is today in UTC. `history` has every
 * day of every shown channel, for exports: don't send it to the browser.
 */
export async function loadReport(range: Range, day: string, wanted: Filter = EVERYTHING): Promise<(Report & { history: Map<string, ChannelDay[]> }) | null> {
  const days = length(range);
  const since = Date.parse(range.from);
  const until = Math.min(Date.now(), Date.parse(range.to) + DAY - 1);
  const dates = Array.from({ length: days }, (_, i) => shift(range.from, i));
  const compare = range.compare;
  // posts() starts 30 days back.
  const recent = shift(day, -30);
  const [connected, scheduled, older, saved, known, studio] = await Promise.all([
    settle(channels()), settle(posts(day)), range.from < recent ? settle(postsBetween(range.from, recent)) : [],
    settle(read(tx => tx<Route[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name,
      ${savedChannels(tx)} as channels from niches n`)),
    settle(tags()), settle(isStudio()),
  ]);
  if (!connected) return null;
  const every = connected.filter(c => !c.disabled);
  const links = channelLinks(every, saved ?? []);
  const names = new Map(saved?.map(b => [b.id, b.name]));
  const brandOf = (id: string) => links.get(id)?.brandId ?? UNASSIGNED;
  const nameOf = (brand: string) => names.get(brand) ?? 'Unassigned';

  // A parameter that names nothing here is ignored, so an old link still opens.
  const brandIds = [...new Set(every.map(c => brandOf(c.id)))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const platforms = [...new Set(every.map(c => platform(c.identifier).key))].sort();
  const brand = brandIds.find(id => id === wanted.brand) ?? null;
  const chosen = platforms.filter(key => wanted.platforms.includes(key));
  const offered = every.filter(c => (!brand || brandOf(c.id) === brand) && (!chosen.length || chosen.includes(platform(c.identifier).key)));
  const channel = offered.find(c => c.id === wanted.channel)?.id ?? null;
  const tag = known?.find(t => t.id === wanted.tag) ?? null;
  const live = channel ? offered.filter(c => c.id === channel) : offered;
  const ids = live.map(c => c.id);

  // Keyed by id: a post at midnight on the boundary comes back from both reads.
  const published = [...new Map([...scheduled ?? [], ...older ?? []].map(p => [p.id, p])).values()].filter(p => p.state === 'PUBLISHED' && ids.includes(p.integration.id)
    && Date.parse(p.publishDate) >= since && Date.parse(p.publishDate) <= until);
  // Growth is measured from the day before, and a missed reading reaches back a week more.
  const readings = (from: string, to: string) => ({ from: shift(from, -1 - CARRY), to });
  // The trend needs 14 reported days, and YouTube runs a few days behind.
  const trendFrom = [range.from, shift(range.to, -21)].sort()[0];
  const outside = ids.length ? await settle(outsidePosts(ids, new Date(since), new Date(until + 1))) : [];
  const postIds = [...published.map(p => p.id), ...(outside ?? []).map(p => p.id)];
  const [history, counters, curves, tagged, library, earlier] = await Promise.all([
    ids.length ? settle(accountHistory(ids, [{ from: trendFrom, to: range.to }, ...compare ? [compare] : []],
      [readings(range.from, range.to), ...compare ? [readings(compare.from, compare.to)] : []])) : null,
    videoCounters(published, (outside ?? []).map(p => p.id)),
    postIds.length ? settle(retentionCurves(postIds)) : null,
    known?.length && published.length ? settle(postTags(published.map(p => p.id))) : null,
    studio && published.length ? settle(postVideos(published.map(p => p.id))) : null,
    // Up to the same moment, so today isn't measured against a whole day.
    compare && ids.length ? settle(postTimes(ids, new Date(compare.from), new Date(Date.parse(compare.from) + until - since + 1), tag?.id ?? null)) : null,
  ]);

  const rows = [...published.map(p => glacierRow(p, counters.get(p.id), library?.get(p.id))), ...(outside ?? []).map(p => outsideRow(p, counters.get(p.id)))]
    .map(row => ({ ...row, tags: tagged?.get(row.id)?.map(t => t.id) ?? [], curve: thin(curves?.get(row.id)) }))
    .sort((a, b) => b.at - a.at);
  const shown = tag ? rows.filter(row => row.tags.includes(tag.id)) : rows;
  const rowsOf = Map.groupBy(rows, row => row.channelId);
  const releases = new Map(published.map(p => [p.id, p.releaseId]));
  const reported = new Map(live.filter(onYouTube).flatMap(c => history?.extents.get(c.id) ?? []).map(e => [e.id, e.last]));
  const pending = unreportedPosts(rows.map(r => ({ id: r.id, account: r.channelId, at: r.at, releaseId: releases.get(r.id) ?? null })), reported, counters);
  const complete = !!scheduled && !!older && !!outside;

  /** Posts per UTC day, or null when nobody knows. */
  const perDay = (times: (number | Date)[], dates: string[], known: boolean): Series => {
    const byDay = Map.groupBy(times, utcDay);
    return dates.map(date => known ? byDay.get(date)?.length ?? 0 : null);
  };
  const before = compare ? Array.from({ length: days }, (_, i) => shift(compare.from, i)) : [];
  const shownOf = Map.groupBy(shown, row => row.channelId);
  const built = live.map(c => {
    const own = history?.days.get(c.id) ?? [];
    const byDate = new Map(own.map(row => [row.date, row]));
    const first = earlier?.first.get(c.id);
    const fill = (dates: string[], posts: Series): ChannelDay[] => {
      const totals = carry(history?.totals.get(c.id), [...Array.from({ length: CARRY }, (_, i) => shift(dates[0], i - CARRY)), ...dates]).slice(CARRY);
      return dates.map((date, i) => {
        const row: AccountDay | undefined = byDate.get(date);
        return { date, reach: null, ...none(), ...row, posts: posts[i], engagement: row ? engagement(row) : null, total: totals[i] };
      });
    };
    const now = fill(dates, perDay((shownOf.get(c.id) ?? []).map(p => p.at), dates, complete));
    // Before the first post we know of, there may have been others. A channel without any has none to miss.
    const then = compare ? fill(before, perDay(earlier?.times.get(c.id)?.map(t => t.at) ?? [], before, !!earlier && (!first || utcDay(first) <= compare.from))) : [];
    const { current, prior } = periods(now, then);

    const mine = rowsOf.get(c.id) ?? [];
    const late = mine.filter(p => pending.has(p.id));
    const pendingViews = total(late.map(p => p.views));
    if (late.length) {
      for (const key of ['views', 'likes', 'comments'] as const) {
        const extra = total(late.map(p => p[key]));
        if (extra != null) current[key] = (current[key] ?? 0) + extra;
        else if (!current[key]) current[key] = null;
        prior[key] = null;
      }
      prior.engagement = null;
    }
    if (onInstagram(c) && mine.length && current.views == null && mine.every(p => p.views != null)) {
      for (const key of ['views', 'likes', 'comments'] as const) {
        if (mine.every(p => p[key] != null)) current[key] = total(mine.map(p => p[key]));
        prior[key] = null;
      }
      prior.engagement = null;
    }
    current.engagement = engagement(current);

    const readingsOf = (days: ChannelDay[]) => days.length
      ? [carry(history?.totals.get(c.id), Array.from({ length: CARRY + 1 }, (_, i) => shift(days[0].date, i - CARRY - 1))).at(-1)!, ...days.map(d => d.total)] : [];
    const totals = readingsOf(now), totalsBefore = readingsOf(then);
    // Today is still filling up, so counting it would make every channel look like it is slowing down.
    const trend = own.filter(row => row.views != null && row.date <= range.to && row.date < day).slice(-14);
    const whole = trend.length === 14 && Date.parse(trend[13].date) - Date.parse(trend[0].date) === 13 * DAY;
    const sum = (rows: AccountDay[]) => rows.reduce((n, row) => n + row.views!, 0);
    const weeks = whole ? { to: trend[13].date, now: sum(trend.slice(7)), before: sum(trend.slice(0, 7)) } : null;
    const account: Account = {
      id: c.id, name: c.name, identifier: c.identifier, profile: c.profile, brand: names.get(brandOf(c.id)) ?? null,
      ...current, ...growth(totals), change: percentChange(current.views, prior.views), pendingViews, weeks,
      momentum: weeks && !late.length ? momentum(weeks) : null, spark: now.slice(-14).map(d => d.views),
    };
    return { account, now, then, prior, totals, totalsBefore };
  }).sort((a, b) => byViews(a.account, b.account));
  type Built = (typeof built)[number];

  /** A group's comparison. It needs one from every channel that has the number, or the rest would look like growth. */
  function previousOf(group: Built[]) {
    const previous = combine(group.map(b => b.prior));
    for (const key of Object.keys(previous) as (keyof Values)[]) {
      if (group.some(b => b.account[key] != null && b.prior[key] == null)) previous[key] = null;
    }
    return previous;
  }
  /** All followers of a group, from the day before the range. Channels that hide theirs are left out. */
  const followersOf = (group: Built[], key: 'totals' | 'totalsBefore' = 'totals') =>
    together(group.filter(b => b.totals.some(v => v != null)).map(b => b[key]));
  function summary(group: Built[], previous = previousOf(group)): Summary {
    const values = combine(group.map(b => b.account));
    return { ...values, ...growth(followersOf(group)), change: percentChange(values.views, previous.views) };
  }

  const accounts = built.map(b => b.account);
  // Assign colors by name so a brand keeps its color when the ranking or the filter changes.
  const colorOf = (id: string) => id === UNASSIGNED ? '#64748B' : COLORS[brandIds.filter(b => b !== UNASSIGNED).indexOf(id) % COLORS.length];
  const grouped = [...Map.groupBy(built, b => brandOf(b.account.id))].map(([id, group]) => ({ group,
    brand: { id, name: nameOf(id), color: colorOf(id), channelIds: group.map(b => b.account.id), ...summary(group) } satisfies Brand }))
    .sort((a, b) => byViews(a.brand, b.brand));

  // Weeks are counted back from the last day, so only the first can be short.
  const step = days > 92 ? 7 : 1;
  const parts: [number, number][] = [];
  for (let end = days; end > 0; end -= step) parts.unshift([Math.max(0, end - step), end]);
  const byPost = !accounts.some(onYouTube) && built.every(b => b.now.every(d => d.views == null)) && shown.some(p => p.views != null);
  const chunks = (group: Built[]) => parts.map(([from, to]) => combine(group.flatMap(b => b.now.slice(from, to))));
  function bars(group: Built[]): Stack['bars'] {
    const values = chunks(group);
    const own = byPost ? shown.filter(p => group.some(b => b.account.id === p.channelId)) : [];
    return {
      posts: values.map(v => v.posts),
      views: byPost ? parts.map(([from, to]) => total(own.filter(p => utcDay(p.at) >= dates[from] && utcDay(p.at) <= dates[to - 1]).map(p => p.views))) : values.map(v => v.views),
    };
  }
  const stacks: Stack[] = grouped.length > 1 ? grouped.map(({ brand: { channelIds: _, ...rest }, group }) => ({ ...rest, bars: bars(group) }))
    : built.map((b, i) => ({ ...summary([b]), id: b.account.id, color: COLORS[i % COLORS.length], bars: bars([b]),
      name: accounts.some(a => a !== b.account && a.name === b.account.name) ? platform(b.account.identifier).name : b.account.name }));
  const ends = (series: Series) => parts.map(([, to]) => series[to] ?? null);
  /** A point of the comparison, or null when any channel that reports now has a hole there. */
  const earlierPoints = (key: 'views' | 'posts' | 'engagement', needs: 'views' | 'posts') => {
    const reporting = built.filter(b => b.now.some(d => d[needs] != null));
    return parts.map(([from, to]) => {
      const part = reporting.flatMap(b => b.then.slice(from, to));
      return part.some(d => d[needs] == null) ? null : combine(part)[key];
    });
  };
  const chart: Chart = {
    points: parts.map(([from, to]) => ({ from: dates[from], to: dates[to - 1] })), weekly: step > 1, byPost, stacks, by: grouped.length > 1 ? 'brand' : 'channel',
    lines: { followers: ends(followersOf(built)), engagement: chunks(built).map(v => v.engagement) },
    before: compare && {
      views: byPost ? parts.map(() => null) : earlierPoints('views', 'views'), posts: earlierPoints('posts', 'posts'),
      engagement: earlierPoints('engagement', 'views'), followers: ends(followersOf(built, 'totalsBefore')),
    },
  };

  const previous = previousOf(built);
  const earlierFollowers = followersOf(built, 'totalsBefore');
  const youtube = built.filter(b => onYouTube(b.account));
  const all = summary(built, previous);

  const gaps: string[] = [];
  const silent = accounts.filter(a => onInstagram(a) && built.find(b => b.account === a)!.now.every(d => d.views == null)).map(a => a.name);
  if (silent.length) {
    gaps.push(`Instagram has no daily views for ${list.format(silent)} in this period. Any totals shown are all-time counts for the posts published then.`);
  }
  // The default range always has these gaps while a channel is new, so only other ranges mention them.
  if (range.key !== '30') {
    for (const [name, group] of Map.groupBy(live, c => platform(c.identifier).name)) {
      const first = group.flatMap(c => history?.extents.get(c.id)?.first ?? []).sort()[0];
      if (first && first > range.from) gaps.push(`${name} views start ${span({ from: first, to: first })}.`);
    }
    if (!older) gaps.push('Older posts couldn’t be loaded.');
  }
  if (!outside) gaps.push('Posts made outside Glacier couldn’t be loaded.');
  if (compare && all.views != null && previous.views == null) gaps.push(`Some daily numbers are missing, so views have no fair comparison with ${span(compare)} yet.`);
  if (tag) gaps.push(`The tag “${tag.name}” narrows posts only. Platforms don’t split channel totals by tag.`);
  return {
    range, days, gaps, period: range.to === day && range.key !== 'custom' && range.key !== 'month' ? `in the last ${days} days` : `from ${span(range)}`,
    filter: { brand, channel, platforms: chosen, tag: tag?.id ?? null },
    options: {
      brands: brandIds.map(id => ({ id, name: nameOf(id) })), platforms, tags: known ?? [],
      channels: offered.map(({ id, name, identifier }) => ({ id, name, identifier })).sort((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier)),
    },
    accounts, brands: grouped.map(g => g.brand), total: all,
    previous: { ...previous, net: earlierFollowers[0] == null ? null : growth(earlierFollowers).net },
    youtube: youtube.some(b => b.account.views != null) ? { now: combine(youtube.map(b => b.account)), previous: previousOf(youtube) } : null,
    chart, posts: shown, tags: tagRows(shown, known ?? []), history: new Map(built.map(b => [b.account.id, b.now])),
  };
}
