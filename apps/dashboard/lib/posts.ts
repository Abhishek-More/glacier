import 'server-only';
import { and, eq, gte, inArray, isNull, lt, sql, type Db, type Tx } from '@glacier/database';
import { accounts, posts as postTable, publisher_health } from '@glacier/database/schema';
import { cache } from 'react';
import { read } from './data';
import { demoChannels, demoPosts } from './demo';
import { today } from './format';
import type { PostOptions } from './post-options';
import type { Tone } from '../components/bits';
import { isDemo } from './session';

export type Channel = {
  id: string;
  name: string;
  /** The platform. */
  identifier: string;
  picture: string;
  disabled: boolean;
  profile: string;
  /** The platform ended the sign-in. */
  reconnect: boolean;
  /** Null before the first reading, or when the channel hides it. */
  followers: number | null;
};
export type Post = {
  id: string;
  content: string;
  publishDate: string;
  releaseURL: string | null;
  releaseId: string | null;
  state: 'DRAFT' | 'QUEUE' | 'PUBLISHING' | 'PUBLISHED' | 'ERROR';
  error: string | null;
  /** The upload began, so the platform may have it. */
  started: boolean;
  /** Changes with every save, so nobody saves over a change they haven't seen. */
  version: string;
  /** Instagram has none. */
  title: string;
  visibility: 'public' | 'unlisted' | 'private';
  madeWithAi: boolean;
  options: PostOptions;
  /** Posted under it once it is out, or '' for the brand's own. */
  firstComment: string;
  /** `ms` is the moment in the video, unless the cover is its own picture. */
  cover: { url: string; ms: number | null } | null;
  /** The generated video it came from. */
  videoId: string | null;
  /** The video file. */
  media: string;
  /** A contributor's draft, which an editor has to approve. */
  needsApproval: boolean;
  /** Who made it, by email, when known. */
  author: string | null;
  /** The person asking made it. */
  mine: boolean;
  integration: { id: string; providerIdentifier: string; name: string; picture: string };
};

type Row = Omit<Post, 'publishDate'> & { at: Date };

/** Every connected account, for a write that must check it. */
export const currentChannels = async (db: Db | Tx): Promise<Channel[]> => db.select({
  id: accounts.id, name: accounts.name, identifier: accounts.platform, picture: accounts.picture, disabled: accounts.disabled,
  profile: accounts.username, reconnect: accounts.reconnect, followers: accounts.followers,
}).from(accounts).where(isNull(accounts.disconnected_at)).orderBy(accounts.created_at, accounts.id);
export const channels = cache(async () => await isDemo() ? demoChannels() : read(currentChannels));

// The timer checks in at least every 16 minutes.
const TIMER_MS = 40 * 60_000;
/** When the timer last reached the publisher, and whether it stopped. Without it nothing goes out. */
export const timer = cache(() => read(async tx => {
  const [row] = await tx.select({ last_seen: publisher_health.last_seen }).from(publisher_health);
  return { last: row?.last_seen ?? null, stopped: !row || Date.now() - row.last_seen.getTime() > TIMER_MS };
}));

/** Only the current workspace. A signed-out demo has no queue, leases or provider limits. */
export const queueHealth = cache(async () => {
  if (await isDemo()) return null;
  return read(async tx => {
    const [summary] = await tx.execute<{
      due: number; retrying: number; failed: number; live: number; oldest_seconds: number | null;
      limited: number; sync_errors: number;
    }>(sql`select
      count(*) filter (where state = 'queued' and publish_at <= now())::int as due,
      count(*) filter (where state = 'publishing' and attempts > 0)::int as retrying,
      count(*) filter (where state = 'failed' and updated_at >= now() - interval '24 hours')::int as failed,
      count(*) filter (where state = 'published' and published_at >= now() - interval '24 hours')::int as live,
      extract(epoch from now() - min(publish_at) filter (where state = 'queued' and publish_at <= now()))::int as oldest_seconds,
      (select count(*)::int from channel_limits where limited_until > now()) as limited,
      (select count(distinct account_id)::int from channel_jobs where failures > 0) as sync_errors
      from posts where state in ('queued', 'publishing') or
        (state = 'failed' and updated_at >= now() - interval '24 hours') or
        (state = 'published' and published_at >= now() - interval '24 hours')`);
    return summary;
  });
});

/** `from` + columns for a Post; append `where ...`. Aliases p, a, m. Not for the demo, which has no members. */
export const postRows = sql`
  select p.id, p.caption as content, p.publish_at as at, p.release_url as "releaseURL", p.release_id as "releaseId",
    case when p.media_expired then 'This video expired. Replace it before scheduling or retrying.' else p.error end as error,
    case p.state when 'queued' then 'QUEUE' when 'failed' then 'ERROR' else upper(p.state) end as state, p.upload is not null as started,
    p.xmin::text as version, p.title, p.visibility, p.made_with_ai as "madeWithAi", p.options, p.first_comment as "firstComment",
    p.video_id as "videoId", p.media_url as media,
    case when p.cover_url is not null then json_build_object('url', p.cover_url, 'ms', p.cover_ms) end as cover,
    p.state = 'draft' and p.needs_approval as "needsApproval", m.email as author, p.created_by is not distinct from current_member() as mine,
    json_build_object('id', a.id, 'providerIdentifier', a.platform, 'name', a.name, 'picture', a.picture) as integration
  from posts p join accounts a on a.id = p.account_id left join members m on m.id = p.created_by`;
export const toPost = ({ at, ...post }: Row): Post => ({ ...post, publishDate: at.toISOString() });

/** Posts from `from` up to, not including, `to`. */
export const postsBetween = cache(async (from: string, to: string) => {
  const [start, end] = [new Date(from), new Date(to)];
  if (await isDemo()) return demoPosts(start, end);
  return read(async tx => (await tx.execute<Row>(sql`${postRows} where p.publish_at >= ${start} and p.publish_at < ${end} order by p.publish_at, p.id`)).map(toPost));
});

/** Posts from 30 days before to 30 days after the given UTC day (YYYY-MM-DD). */
export const posts = (day: string) => {
  const [from, to] = [-30, 31].map(days => new Date(Date.parse(day) + days * 86_400_000).toISOString());
  return postsBetween(from, to);
};

/** What analytics needs of a post that is out. */
export type Published = {
  id: string; integration: { id: string }; at: number; title: string; url: string | null; releaseId: string | null;
  /** The generated video it came from, and its own file. */
  videoId: string | null; media: string;
};
const published = ({ id, integration, publishDate, title, content, releaseURL, releaseId, videoId, media }: Post): Published =>
  ({ id, integration: { id: integration.id }, at: Date.parse(publishDate), title: title || excerpt(content).slice(0, 160), url: releaseURL, releaseId, videoId, media });

/** The posts that went out on these accounts from `from` up to, not including, `to`. Leaves captions behind: a busy year has megabytes of them. */
export async function publishedPosts(channelIds: string[], from: Date, to: Date): Promise<Published[]> {
  if (await isDemo()) return (await demoPosts(from, to)).filter(p => released(p) && channelIds.includes(p.integration.id)).map(published);
  const p = postTable;
  const rows = await read(async tx => tx.select({
    id: p.id, account: p.account_id, at: p.publish_at, title: p.title, caption: sql<string>`case when ${p.title} = '' then left(${p.caption}, 600) else '' end`,
    url: p.release_url, releaseId: p.release_id, videoId: p.video_id, media: p.media_url,
  }).from(p).where(and(inArray(p.account_id, channelIds), eq(p.state, 'published'), gte(p.publish_at, from), lt(p.publish_at, to))));
  return rows.map(({ account, at, caption, ...row }) => ({ ...row, integration: { id: account }, at: at.getTime(), title: row.title || excerpt(caption).slice(0, 160) }));
}
export const publishedById = async (ids: string[]) => (await postsById(ids)).filter(released).map(published);

/** These posts, however old. The demo's are all recent. */
export async function postsById(ids: string[]) {
  if (await isDemo()) return (await posts(today())).filter(p => ids.includes(p.id));
  return read(async tx => (await tx.execute<Row>(sql`${postRows} where p.id = any(${sql.param(ids)}::text[]) order by p.publish_at, p.id`)).map(toPost));
}

export const released = (post: Post) => post.state === 'PUBLISHED';
export const recentReleases = async () => (await settle(posts(today())))?.filter(released) ?? [];

/** A failing source degrades a panel instead of failing the page. */
export async function settle<T>(promise: Promise<T>) {
  try {
    return await promise;
  } catch (error) {
    console.error(error);
    return null;
  }
}

/** Omit the legacy disclosure prefix from older posts. */
export const excerpt = (content: string) => content.replace(/^\s*I earn commissions[^\n]*?AI-generated voice\.\s*/i, '').replace(/\s+/g, ' ').trim();

export const POST_STATE = {
  DRAFT: ['Draft', 'neutral'],
  QUEUE: ['Scheduled', 'neutral'],
  PUBLISHING: ['Publishing', 'neutral'],
  PUBLISHED: ['Published', 'neutral'],
  ERROR: ['Failed', 'danger'],
} as const;
export const postStatus = (post: Post): readonly [string, Tone] => post.needsApproval ? ['Needs approval', 'warning'] : POST_STATE[post.state];
