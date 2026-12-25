import 'server-only';
import { read } from './data';
import type { Metric } from './postiz';
import type { Channel, Post } from './posts';

// Channels, posts and numbers for signed-out visitors. These tables exist only in the demo schema (apps/generator/db/023_demo.sql),
// which read() selects for them.

export const demoChannels = () => read(tx => tx<Channel[]>`
  select a.id, n.brand_name as name, a.platform as identifier, '' as picture, false as disabled, false as reconnect,
    lower(replace(n.brand_name, ' ', '')) || '_demo' as profile
  from accounts a join niches n on n.slug = a.niche order by a.id`.then(rows => [...rows]));

export const demoPosts = (start: Date, end: Date) => read(async tx => {
  const rows = await tx<(Omit<Post, 'publishDate'> & { at: Date })[]>`
    select id, content, publish_at as at, state,
      case when state = 'PUBLISHED' then release_url end as "releaseURL", case when state = 'PUBLISHED' then id end as "releaseId",
      false as started, case when state = 'ERROR' then 'Instagram timed out while processing the video.' end as error,
      json_build_object('id', integration_id, 'providerIdentifier', platform, 'name', name, 'picture', '') as integration
    from postiz_posts where publish_at >= ${start} and publish_at < ${end} order by publish_at, id`;
  return rows.map(({ at, ...post }): Post => ({ ...post, publishDate: at.toISOString() }));
});

export const demoChannelMetrics = (id: string) => read(async tx => {
  const [[account], days] = await Promise.all([
    tx<{ followers: number }[]>`select followers from accounts where id = ${id}`,
    tx<{ date: string; views: string; likes: string; comments: string; gained: string }[]>`
      select to_char(day, 'YYYY-MM-DD') as date, views, likes, comments, gained from daily where integration_id = ${id} order by day`,
  ]);
  const series = (label: string, key: 'views' | 'likes' | 'comments' | 'gained'): Metric =>
    ({ label, data: days.map(d => ({ date: d.date, total: d[key] })) });
  return [
    { label: 'Followers', total: String(account.followers), aggregation: 'latest', data: [] } satisfies Metric,
    series('Views', 'views'), series('Likes', 'likes'), series('Comments', 'comments'), series('New followers', 'gained'),
  ];
});

export const demoPostMetrics = (id: string) => read(async tx => {
  const [row] = await tx<{ views: string; likes: string; comments: string }[]>`select views, likes, comments from post_stats where post_id = ${id}`;
  if (!row) return [];
  return Object.entries(row).map(([label, total]): Metric => ({ label, total, data: [] }));
});
