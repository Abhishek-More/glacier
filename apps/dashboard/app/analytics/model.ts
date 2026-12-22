export const COLORS = ['#5853DD', '#BD3674', '#087F76', '#AC6008', '#287AC2', '#A552AD'];
export type Measure = 'views' | 'engagement' | 'followers' | 'likes' | 'comments';
export type Values = Record<Measure, number | null>;
export type Summary = Values & {
  posts: number | null;
  change: number | null;
};
export type Account = Summary & {
  id: string; name: string; identifier: string; profile: string; brand: string | null;
  pendingViews: number | null;
  momentum: 'Accelerating' | 'Stagnant' | 'Declining' | null;
  daily: (Values & { date: string })[];
};
export type Brand = Summary & {
  id: string; name: string; color: string; channelIds: string[]; daily: Values[];
};
export type VideoRow = {
  id: string; channelId: string; title: string;
  /** Generated Glacier video id, shared by cross-posts of the same video. */
  videoId: string | null;
  /** https release URL on the platform, never an internal link. */
  href: string | null;
  poster: string | null;
  /** Actual publish time (ISO) when a native counter has it, else Postiz's publish date. */
  date: string;
  views: number | null; likes: number | null; comments: number | null; followers: number | null;
  checked: string | null;
};
export type Report = {
  days: number; accounts: Account[]; brands: Brand[]; videos: VideoRow[];
  total: Summary; previous: Values; coverage: string | null;
  /** IANA zone of the report's calendar days and post dates. */
  timeZone: string; postsAvailable: boolean; missingChannelIds: string[];
};

export function percentChange(value: number | null, prior: number | null) {
  return value == null || !prior ? null : 100 * (value - prior) / prior;
}

export function engagement({ views, likes, comments }: Pick<Values, 'views' | 'likes' | 'comments'>) {
  if (!views || (likes == null && comments == null)) return null;
  return 100 * ((likes ?? 0) + (comments ?? 0)) / views;
}

// A network without reaction data must not dilute another network's engagement rate.
export function combine(rows: Values[]): Values {
  let views = null, likes = null, comments = null, followers = null;
  let weighted = 0, weight = 0;
  for (const row of rows) {
    if (row.views != null) views = (views ?? 0) + row.views;
    if (row.likes != null) likes = (likes ?? 0) + row.likes;
    if (row.comments != null) comments = (comments ?? 0) + row.comments;
    if (row.followers != null) followers = (followers ?? 0) + row.followers;
    if (row.engagement == null || !row.views) continue;
    weighted += row.views * row.engagement;
    weight += row.views;
  }
  return { views, likes, comments, followers, engagement: weight ? weighted / weight : null };
}

export function momentum(daily: { views: number | null }[]): Account['momentum'] {
  const fortnight = daily.slice(-14);
  if (fortnight.length < 14 || fortnight.some(d => d.views == null)) return null;
  const before = fortnight.slice(0, 7).reduce((sum, d) => sum + d.views!, 0);
  const after = fortnight.slice(7).reduce((sum, d) => sum + d.views!, 0);
  if (Math.abs(after - before) <= before * 0.05) return 'Stagnant';
  return after > before ? 'Accelerating' : 'Declining';
}

export function summarize(rows: (Values & { posts: number | null })[], previous: Values): Summary {
  const metrics = combine(rows);
  const posts = rows.some(r => r.posts == null) ? null : rows.reduce((n, r) => n + r.posts!, 0);
  return { ...metrics, posts, change: percentChange(metrics.views, previous.views) };
}
