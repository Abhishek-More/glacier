import { platform } from '../../lib/format';
import type { Tag } from '../../lib/tags';
import type { Filter, Range, Span } from './range';

/** Added up over days and channels. */
export const SUMS = ['views', 'likes', 'comments', 'shares', 'followers', 'lost', 'minutes', 'posts'] as const;
/** Averaged, weighted by the views behind them. `seconds` is the average time watched. */
const RATES = ['engagement', 'seconds'] as const;
export type Measure = (typeof SUMS)[number] | (typeof RATES)[number];
/** Null is a number nobody reported, never zero. `followers` are new ones; `lost` is only known on YouTube. */
export type Values = Record<Measure, number | null>;
export type Summary = Values & {
  /** Percent, for views. */
  change: number | null;
  /** All followers at the end of the range, and how much that moved during it. */
  total: number | null;
  net: number | null;
};
export type Account = Summary & {
  id: string; name: string; identifier: string; profile: string; brand: string | null;
  pendingViews: number | null;
  momentum: 'Accelerating' | 'Stagnant' | 'Declining' | null;
  /** Views in the last 7 reported days, up to `to`, and the 7 before. */
  weeks: { to: string; now: number; before: number } | null;
  /** Daily views over the last 14 whole days, up to the end of the range. A brand's stop where its line in the chart does. */
  spark: Series;
};
export type Brand = Summary & Pick<Account, 'momentum' | 'spark'> & { id: string; name: string; color: string; channelIds: string[]; platforms: string[] };

export type Series = (number | null)[];
export type Metric = 'views' | 'followers' | 'posts' | 'engagement';
/** One line of the chart, or one part of its bars: a brand, or a platform when only one brand is shown. */
export type Stack = Summary & { id: string; name: string; color: string; series: Record<Metric, Series> };
export type Chart = {
  /** One per day, or per week on long ranges. */
  points: Span[]; weekly: boolean;
  /** Lifetime views of posts by the day they went out, because no channel here has daily views. */
  byPost: boolean;
  stacks: Stack[]; by: 'brand' | 'platform';
  /** Everything together. Views and engagement stop, here and in the stacks, at the last day reported by enough of their channels. */
  lines: Record<Metric, Series>;
  /** The comparison, point for point. Empty spots are days some channel has no number for. */
  before: Record<Metric, Series> | null;
};

/** Lifetime numbers of one post. */
export const POST_NUMBERS = ['views', 'engagement', 'likes', 'comments', 'shares', 'saves', 'reach', 'follows', 'watch', 'average', 'percent', 'skip'] as const;
export type PostNumber = (typeof POST_NUMBERS)[number];
export type PostRow = Record<PostNumber, number | null> & {
  id: string; channelId: string; title: string; at: number;
  /** On the platform. */
  url: string | null;
  /** In the operator's video library. */
  library: string | null;
  video: string | null; image: string | null;
  checked: string | null;
  /** Posted without Glacier. */
  outside: boolean;
  tags: string[];
};
/** Only read for an open video. `curve` is a whole graph for each post. */
export type PostDetail = PostRow & { curve: number[] | null };
/** One video, with its posts on the platforms of the report added up. */
export type VideoRow = {
  /** Of its first post. */
  id: string;
  title: string; brand: string; at: number; views: number | null; engagement: number | null;
  /** To show it by. */
  video: string | null; image: string | null;
  posts: { id: string; channelId: string }[];
};
export type VideoOrder = { key: 'at' | 'views'; /** 1 for newest or most first. */ dir: 1 | -1 };
export type TagRow = Record<'views' | 'typical' | 'engagement' | 'percent', number | null> & { name: string; posts: number };

export type Report = {
  range: Range;
  /** The range as it reads in a sentence: "in the last 30 days". */
  period: string;
  /** Data the platforms or Glacier don't have for this range. */
  gaps: string[];
  days: number;
  filter: Filter;
  options: { brands: { id: string; name: string; color: string }[]; platforms: string[]; tags: Tag[] };
  accounts: Account[]; brands: Brand[];
  total: Summary; previous: Values & { net: number | null };
  /** What `previous` is measured against: the total without today, which is still filling up. */
  compared: Values;
  /** Numbers only YouTube gives per day, kept apart from the totals. */
  youtube: { now: Values; previous: Values } | null;
  chart: Chart;
  posts: PostRow[]; videos: VideoRow[]; tags: TagRow[];
};
/** What the page itself shows. */
export type PageReport = Omit<Report, 'posts' | 'tags' | 'youtube'>;

export const UNTITLED = 'Untitled post';

export const none = (): Values => ({ views: null, likes: null, comments: null, shares: null, followers: null, lost: null, minutes: null, posts: null, engagement: null, seconds: null });

export function percentChange(value: number | null, prior: number | null) {
  return value == null || !prior ? null : 100 * (value - prior) / prior;
}

export function engagement({ views, likes, comments }: Pick<Values, 'views' | 'likes' | 'comments'>) {
  if (!views || (likes == null && comments == null)) return null;
  return 100 * ((likes ?? 0) + (comments ?? 0)) / views;
}

export function combine(rows: Values[]): Values {
  const out = none();
  for (const row of rows) for (const key of SUMS) if (row[key] != null) out[key] = (out[key] ?? 0) + row[key];
  for (const key of RATES) {
    let weighted = 0, weight = 0;
    for (const row of rows) {
      // A network without reaction data must not dilute another network's engagement rate.
      if (row[key] == null || !row.views) continue;
      weighted += row.views * row[key];
      weight += row.views;
    }
    if (weight) out[key] = weighted / weight;
  }
  return out;
}

/** One week of views against the week before it. */
export function momentum({ now, before }: { now: number; before: number }): Account['momentum'] {
  if (Math.abs(now - before) <= before * 0.05) return 'Stagnant';
  return now > before ? 'Accelerating' : 'Declining';
}

/** YouTube says how many people left, so what is left of the new ones is known there. */
export const kept = ({ followers, lost }: Pick<Values, 'followers' | 'lost'>) => followers == null || lost == null ? null : followers - lost;

/** The filters in words, for the printed page and exports. */
export function filterText({ filter, options }: Pick<Report, 'filter' | 'options'>) {
  return [
    words.format(options.brands.filter(b => filter.brands.includes(b.id)).map(b => b.name)),
    words.format(filter.platforms.map(p => platform(p).name)),
  ].filter(Boolean).join(', ');
}
const words = new Intl.ListFormat('en-US'), either = new Intl.ListFormat('en-US', { type: 'disjunction' });

/** The names of the platforms a report has numbers from. */
export const sources = ({ accounts }: Pick<Report, 'accounts'>) => [...new Set(accounts.map(a => platform(a.identifier).name))].sort();
/** YouTube wants numbers it didn't report to be told apart from its own. */
export const ownNumber = (report: Pick<Report, 'accounts'>) =>
  `Glacier works out engagement itself, as likes and comments divided by views. It isn’t a number from ${either.format(sources(report))}.`;

/** The same upload can reach the platforms this far apart and still be one video. Later, it was posted again. */
const TOGETHER = 2 * 86_400_000;
/**
 * Posts of the same video as one row, newest first. `fileOf` names the video behind a post Glacier made. The platforms don't say
 * which of their videos are the same, so the others go by title.
 */
export function videoRows(posts: PostRow[], fileOf: (id: string) => string | undefined, brandOf: (channelId: string) => { id: string; name: string }): VideoRow[] {
  type Group = { brand: { id: string; name: string }; posts: PostRow[]; files: Set<string>; titles: Set<string> };
  const open = new Map<string, Group[]>();
  const groups: Group[] = [];
  for (const post of posts.toSorted((a, b) => a.at - b.at)) {
    const brand = brandOf(post.channelId), file = fileOf(post.id);
    const title = post.title === UNTITLED ? '' : post.title.trim().toLowerCase();
    const near = (open.get(brand.id) ?? []).filter(g => post.at - g.posts[0].at <= TOGETHER);
    let group = near.find(g => (file ? g.files.has(file) : false) && g.posts.every(p => p.channelId !== post.channelId))
      ?? near.find(g => title && g.titles.has(title) && g.posts.every(p => p.channelId !== post.channelId));
    if (!group) {
      group = { brand, posts: [], files: new Set(), titles: new Set() };
      groups.push(group);
      near.push(group);
    }
    group.posts.push(post);
    if (file) group.files.add(file);
    if (title) group.titles.add(title);
    open.set(brand.id, near);
  }
  return groups.map(({ brand, posts }) => {
    const { views, engagement } = combine(posts.map(p => ({ ...none(), views: p.views, engagement: p.engagement })));
    return { id: posts[0].id, title: (posts.find(p => p.title !== UNTITLED) ?? posts[0]).title, brand: brand.name, at: posts[0].at, views, engagement,
      video: posts.find(p => p.video)?.video ?? null, image: posts.find(p => p.image)?.image ?? null, posts: posts.map(({ id, channelId }) => ({ id, channelId })) };
  }).sort((a, b) => b.at - a.at);
}

/** Videos without the number come last either way. */
export const sortVideos = (rows: VideoRow[], { key, dir }: VideoOrder) => rows.toSorted((a, b) => {
  const x = a[key], y = b[key];
  return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (y - x) * dir;
});

const STEPS = 40;
/** A retention curve as whole percents at 41 equal steps, enough to draw it and small enough to send with every post. */
export function thin(retention: number[] | undefined) {
  if (!retention || retention.length < 2) return null;
  return Array.from({ length: STEPS + 1 }, (_, i) => {
    const x = i * (retention.length - 1) / STEPS;
    const at = Math.min(Math.floor(x), retention.length - 2);
    return Math.round(100 * (retention[at] + (retention[at + 1] - retention[at]) * (x - at)));
  });
}
