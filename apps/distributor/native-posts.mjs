import { KEEP } from './history.mjs';

/** The most videos to keep per account. */
export const MOST = 200;
export const oldest = now => new Date(now - KEEP * 86_400_000);

/** The first line of a caption. */
export const title = caption => [...(caption ?? '').trim().split('\n')[0].trim()].slice(0, 160).join('');

/** A video can be listed while Glacier is still posting it, before its post has an id to compare. */
export const dropPosted = db => db`delete from native_posts n using posts p where p.account_id = n.integration_id and p.release_id = n.video_id`;

/** Saves the videos an account posted without Glacier. `since` is how far back the listing is complete: older ones may just not be listed. */
export async function saveListing(db, account, { posts, since }) {
  const ids = posts.map(post => post.video_id);
  await db.begin(async tx => {
    await tx`delete from native_posts where integration_id = ${account.id} and published_at >= ${since} and not (video_id = any(${ids}::text[]))`;
    const ours = new Set((await tx`select release_id from posts where account_id = ${account.id} and release_id = any(${ids}::text[])`).map(p => p.release_id));
    const rows = posts.filter(post => !ours.has(post.video_id)).map(post => ({ id: `${account.id}:${post.video_id}`, integration_id: account.id, ...post }));
    if (rows.length) await tx`insert into native_posts ${tx(rows, 'id', 'integration_id', 'video_id', 'title', 'url', 'thumbnail_url', 'published_at')}
      on conflict (id) do update set title = excluded.title, url = excluded.url, thumbnail_url = excluded.thumbnail_url,
        published_at = excluded.published_at, listed_at = excluded.listed_at`;
  });
}
