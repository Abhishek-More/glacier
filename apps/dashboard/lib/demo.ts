import 'server-only';
import { read } from './data';
import type { Channel, Post } from './posts';

// Channels and posts for signed-out visitors. These tables exist only in the demo schema (packages/database/db/023_demo.sql),
// which read() selects for them.

export const demoChannels = () => read(tx => tx<Channel[]>`
  select a.id, n.brand_name as name, a.platform as identifier, '' as picture, false as disabled, false as reconnect,
    lower(replace(n.brand_name, ' ', '')) || '_demo' as profile, a.followers::float8
  from accounts a join niches n on n.slug = a.niche order by a.id`.then(rows => [...rows]));

export const demoPosts = (start: Date, end: Date) => read(async tx => {
  const rows = await tx<(Omit<Post, 'publishDate'> & { at: Date })[]>`
    select id, content, publish_at as at, state,
      case when state = 'PUBLISHED' then release_url end as "releaseURL", case when state = 'PUBLISHED' then id end as "releaseId",
      false as started, case when state = 'ERROR' then 'Instagram timed out while processing the video.' end as error,
      json_build_object('id', integration_id, 'providerIdentifier', platform, 'name', name, 'picture', '') as integration
    from calendar_posts where publish_at >= ${start} and publish_at < ${end} order by publish_at, id`;
  return rows.map(({ at, ...post }): Post => ({ ...post, publishDate: at.toISOString() }));
});
