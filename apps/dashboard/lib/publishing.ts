import 'server-only';
import { read } from './data';
import { demoPosts } from './demo';
import { postRows, toPost, type Post } from './posts';
import { isDemo } from './session';
import { instant } from './slots';

const DAY = 86_400_000;
// The demo's posts are all within a month of today.
const everyDemoPost = () => demoPosts(new Date(Date.now() - 31 * DAY), new Date(Date.now() + 31 * DAY));
const STORED = { DRAFT: 'draft', ERROR: 'failed' } as const;
/** The oldest and newest of these are the ones that matter least, and nobody reads past this many. */
const MOST = 500;

/** Every draft or failed post, whenever it was due. Drafts come soonest first, failures latest first. */
export async function postsIn(state: keyof typeof STORED): Promise<Post[]> {
  if (await isDemo()) return (await everyDemoPost()).filter(p => p.state === state);
  return read(async tx => (await tx<Parameters<typeof toPost>[0][]>`${postRows(tx)} where p.state = ${STORED[state]}
    order by p.publish_at ${state === 'ERROR' ? tx`desc` : tx``}, p.id limit ${MOST}`).map(toPost));
}

/** How many posts wait for someone, whenever they were due. */
export async function waiting() {
  if (await isDemo()) {
    const all = await everyDemoPost();
    return { drafts: all.filter(p => p.state === 'DRAFT').length, failed: all.filter(p => p.state === 'ERROR').length };
  }
  return read(async tx => (await tx<{ drafts: number; failed: number }[]>`select count(*) filter (where state = 'draft')::int as drafts,
    count(*) filter (where state = 'failed')::int as failed from posts where state in ('draft', 'failed')`)[0]);
}

/** A post as the month needs it: without its text, because a busy month has megabytes of that. */
export type Mark = { id: string; account: string; at: number; state: Post['state']; video: string };

/** Posts from the start of day `from` up to the start of day `to`, both YYYY-MM-DD in `zone`. */
export async function marksBetween(from: string, to: string, zone: string): Promise<Mark[]> {
  const [start, end] = [from, to].map(day => new Date(instant(day, '00:00', zone)));
  if (await isDemo()) return (await demoPosts(start, end)).map(p => ({ id: p.id, account: p.integration.id, at: Date.parse(p.publishDate), state: p.state, video: p.videoId ?? p.media }));
  return read(async tx => (await tx<(Omit<Mark, 'at'> & { at: Date })[]>`select id, account_id as account, publish_at as at, coalesce(video_id::text, media_url) as video,
      case state when 'queued' then 'QUEUE' when 'failed' then 'ERROR' else upper(state) end as state
    from posts where publish_at >= ${start} and publish_at < ${end}`).map(row => ({ ...row, at: row.at.getTime() })));
}
