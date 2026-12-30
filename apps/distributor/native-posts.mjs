import { and, eq, gte, inArray, notInArray, sql } from '@glacier/database';
import { native_posts, posts as published } from '@glacier/database/schema';
import { incoming, KEEP } from './history.mjs';

/** The most videos to keep per account. */
export const MOST = 200;
export const oldest = now => new Date(now - KEEP * 86_400_000);

/** The first line of a caption. */
export const title = caption => [...(caption ?? '').trim().split('\n')[0].trim()].slice(0, 160).join('');

/** A video can be listed while Glacier is still posting it, before its post has an id to compare. */
export const dropPosted = db => db.execute(sql`delete from native_posts n using posts p where p.account_id = n.integration_id and p.release_id = n.video_id`);

/** Saves the videos an account posted without Glacier. `since` is how far back the listing is complete: older ones may just not be listed. */
export async function saveListing(db, account, { posts, since }) {
  const ids = posts.map(post => post.video_id);
  await db.transaction(async tx => {
    await tx.delete(native_posts).where(and(eq(native_posts.integration_id, account.id), gte(native_posts.published_at, since), notInArray(native_posts.video_id, ids)));
    const ours = new Set((await tx.select({ release_id: published.release_id }).from(published)
      .where(and(eq(published.account_id, account.id), inArray(published.release_id, ids)))).map(p => p.release_id));
    const rows = posts.filter(post => !ours.has(post.video_id)).map(post => ({ id: `${account.id}:${post.video_id}`, integration_id: account.id, ...post }));
    if (rows.length) {
      await tx.insert(native_posts).values(rows)
        .onConflictDoUpdate({ target: native_posts.id, set: incoming('title', 'url', 'thumbnail_url', 'published_at', 'listed_at') });
    }
  });
}
