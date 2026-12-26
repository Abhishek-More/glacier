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
  /** Daily views over the last 14 days. */
  spark: Series;
};
export type Brand = Summary & { id: string; name: string; color: string; channelIds: string[] };

export type Series = (number | null)[];
export type Metric = 'views' | 'followers' | 'posts' | 'engagement';
/** What the bars are stacked by: brands, or channels when only one brand is shown. */
export type Stack = Summary & { id: string; name: string; color: string; bars: { views: Series; posts: Series } };
export type Chart = {
  /** One per day, or per week on long ranges. */
  points: Span[]; weekly: boolean;
  /** Lifetime views of posts by the day they went out, because no channel here has daily views. */
  byPost: boolean;
  stacks: Stack[]; by: 'brand' | 'channel';
  lines: { followers: Series; engagement: Series };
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
  curve: number[] | null;
};
export type TagRow = Record<'views' | 'typical' | 'engagement' | 'percent', number | null> & {
  /** Empty for posts without a tag. */
  id: string;
  name: string; color: string; posts: number; curve: number[] | null;
};

export type Report = {
  range: Range;
  /** The range as it reads in a sentence: "in the last 30 days". */
  period: string;
  /** Data the platforms or Glacier don't have for this range. */
  gaps: string[];
  days: number;
  filter: Filter;
  options: { brands: { id: string; name: string }[]; channels: { id: string; name: string; identifier: string }[]; platforms: string[]; tags: Tag[] };
  accounts: Account[]; brands: Brand[];
  total: Summary; previous: Values & { net: number | null };
  /** Numbers only YouTube gives per day, kept apart from the totals. */
  youtube: { now: Values; previous: Values } | null;
  chart: Chart;
  posts: PostRow[]; tags: TagRow[];
};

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
  const channel = options.channels.find(c => c.id === filter.channel);
  return [
    options.brands.find(b => b.id === filter.brand)?.name, channel && `${channel.name} on ${platform(channel.identifier).name}`,
    filter.platforms.map(p => platform(p).name).join(' and '), filter.tag && `posts tagged ${options.tags.find(t => t.id === filter.tag)?.name}`,
  ].filter(Boolean).join(', ');
}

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
