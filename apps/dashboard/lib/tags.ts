import 'server-only';
import { and, count, eq, inArray, notInArray, sql, type Tx } from '@glacier/database';
import { post_tags, tags as tagTable } from '@glacier/database/schema';
import { read } from './data';

export type Tag = { id: string; name: string; /** 1 to 6, for chartColor(). */ color: number };
export type TagUse = Tag & { posts: number };

const TAG = { id: tagTable.id, name: tagTable.name, color: tagTable.color };
const byName = sql`lower(${tagTable.name})`;

export const tags = () => read(async (tx): Promise<Tag[]> => tx.select(TAG).from(tagTable).orderBy(byName));

/** Every tag, with how many posts have it. */
export const tagUse = () => read(async (tx): Promise<TagUse[]> => tx.select({ ...TAG, posts: count(post_tags.post_id) })
  .from(tagTable).leftJoin(post_tags, eq(post_tags.tag_id, tagTable.id)).groupBy(tagTable.id, tagTable.name, tagTable.color).orderBy(byName));

/** Post id -> its tags. */
export const postTags = (ids: string[]) => read(async tx => Map.groupBy(
  ids.length ? await tx.select({ post: post_tags.post_id, ...TAG }).from(post_tags).innerJoin(tagTable, eq(tagTable.id, post_tags.tag_id))
    .where(inArray(post_tags.post_id, ids)).orderBy(byName) : [], row => row.post));

/** Replaces the tags on these posts. Tags that no longer exist are left out. */
export async function setTags(tx: Tx, posts: string[], tagIds: string[]) {
  await tx.delete(post_tags).where(and(inArray(post_tags.post_id, posts), notInArray(post_tags.tag_id, tagIds)));
  await tx.execute(sql`insert into post_tags (post_id, tag_id) select p, t.id from unnest(${sql.param(posts)}::text[]) p cross join tags t
    where t.id = any(${sql.param(tagIds)}::uuid[]) on conflict do nothing`);
}
