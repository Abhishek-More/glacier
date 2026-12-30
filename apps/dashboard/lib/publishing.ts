import 'server-only';
import { inArray, sql } from '@glacier/database';
import { posts } from '@glacier/database/schema';
import { read } from './data';
import { demoPosts } from './demo';
import { postRows, toPost, type Post } from './posts';
import { isDemo } from './session';

const DAY = 86_400_000;
// The demo's posts are all within a month of today.
const everyDemoPost = () => demoPosts(new Date(Date.now() - 31 * DAY), new Date(Date.now() + 31 * DAY));
const STORED = { DRAFT: 'draft', ERROR: 'failed' } as const;
/** The oldest and newest of these are the ones that matter least, and nobody reads past this many. */
const MOST = 500;

/** Every draft or failed post, whenever it was due. Drafts come soonest first, failures latest first. */
export async function postsIn(state: keyof typeof STORED): Promise<Post[]> {
  if (await isDemo()) return (await everyDemoPost()).filter(p => p.state === state);
  return read(async tx => (await tx.execute<Parameters<typeof toPost>[0]>(sql`${postRows} where p.state = ${STORED[state]}
    order by p.publish_at ${state === 'ERROR' ? sql`desc` : sql``}, p.id limit ${MOST}`)).map(toPost));
}

/** How many posts wait for someone, whenever they were due. */
export async function waiting() {
  if (await isDemo()) {
    const all = await everyDemoPost();
    return { drafts: all.filter(p => p.state === 'DRAFT').length, failed: all.filter(p => p.state === 'ERROR').length };
  }
  return read(async tx => (await tx.select({
    drafts: sql<number>`count(*) filter (where ${posts.state} = 'draft')::int`, failed: sql<number>`count(*) filter (where ${posts.state} = 'failed')::int`,
  }).from(posts).where(inArray(posts.state, ['draft', 'failed'])))[0]);
}
