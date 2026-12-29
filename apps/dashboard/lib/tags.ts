import 'server-only';
import type postgres from 'postgres';
import { read } from './data';

export type Tag = { id: string; name: string; /** 1 to 6, for var(--chart-N). */ color: number };
export type TagUse = Tag & { posts: number };

export const tags = () => read(async tx => [...await tx<Tag[]>`select id, name, color from tags order by lower(name)`]);

/** Every tag, with how many posts have it. */
export const tagUse = () => read(async tx => [...await tx<TagUse[]>`select t.id, t.name, t.color, count(pt.post_id)::int as posts
  from tags t left join post_tags pt on pt.tag_id = t.id group by t.id, t.name, t.color order by lower(t.name)`]);

/** Post id -> its tags. */
export const postTags = (ids: string[]) => read(async tx => Map.groupBy(
  ids.length ? await tx<(Tag & { post: string })[]>`select pt.post_id as post, t.id, t.name, t.color from post_tags pt join tags t on t.id = pt.tag_id
    where pt.post_id = any(${ids}::text[]) order by lower(t.name)` : [], row => row.post));

/** Replaces the tags on these posts. Tags that no longer exist are left out. */
export async function setTags(tx: postgres.TransactionSql, posts: string[], tagIds: string[]) {
  await tx`delete from post_tags where post_id = any(${posts}) and not (tag_id = any(${tagIds}::uuid[]))`;
  await tx`insert into post_tags (post_id, tag_id) select p, t.id from unnest(${posts}::text[]) p cross join tags t
    where t.id = any(${tagIds}::uuid[]) on conflict do nothing`;
}
