import 'server-only';
import { sql } from '@glacier/database';
import { read } from './data';
import type { Channel, Post } from './posts';

// Channels and posts for signed-out visitors. These tables exist only in the demo schema (packages/database/db/023_demo.sql),
// which read() selects for them.

export const demoChannels = () => read(async tx => [...await tx.execute<Channel>(sql`
  select a.id, n.brand_name as name, a.platform as identifier, '' as picture, false as disabled, false as reconnect,
    lower(replace(n.brand_name, ' ', '')) || '_demo' as profile, a.followers::float8
  from accounts a join niches n on n.slug = a.niche order by a.id`)]);

export const demoPosts = (start: Date, end: Date) => read(async tx => {
  const rows = await tx.execute<Omit<Post, 'publishDate'> & { at: Date }>(sql`
    select c.id, c.content, c.publish_at as at, c.state,
      case when c.state = 'PUBLISHED' then c.release_url end as "releaseURL", case when c.state = 'PUBLISHED' then c.id end as "releaseId",
      false as started, case when c.state = 'ERROR' then 'Instagram timed out while processing the video.' end as error,
      '' as version, case when c.platform = 'instagram' then '' else k.script->>'title' end as title, 'public' as visibility,
      p.made_with_ai as "madeWithAi", '{}'::json as options, '' as "firstComment", null::json as cover, p.video_id as "videoId", k.preview_url as media,
      p.needs_approval as "needsApproval", null::text as author, false as mine,
      json_build_object('id', c.integration_id, 'providerIdentifier', c.platform, 'name', c.name, 'picture', '') as integration
    from calendar_posts c join posts p using (id) join clips k on k.slug = c.slug
    where c.publish_at >= ${start} and c.publish_at < ${end} order by c.publish_at, c.id`);
  return rows.map(({ at, ...post }): Post => ({ ...post, publishDate: at.toISOString() }));
});
