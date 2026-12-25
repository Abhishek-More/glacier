import 'server-only';
import type postgres from 'postgres';
import { cache } from 'react';
import { read } from './data';
import { demoChannels, demoPosts } from './demo';
import { today } from './format';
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
  integration: { id: string; providerIdentifier: string; name: string; picture: string };
};

type Sql = postgres.Sql | postgres.TransactionSql;
type Row = Omit<Post, 'publishDate'> & { at: Date };

const accountRows = (sql: Sql) => sql<Channel[]>`
  select id, name, platform as identifier, picture, disabled, username as profile, reconnect, followers::float8 from accounts
  where disconnected_at is null order by created_at, id`;
/** Every connected account, for a write that must check it. */
export const currentChannels = async (sql: Sql) => [...await accountRows(sql)];
export const channels = cache(async () => await isDemo() ? demoChannels() : read(currentChannels));

// The timer checks in at least every 16 minutes.
const TIMER_MS = 40 * 60_000;
/** When the timer last reached the publisher, and whether it stopped. Without it nothing goes out. */
export const timer = cache(() => read(async tx => {
  const [row] = await tx<{ last_seen: Date }[]>`select last_seen from publisher_health`;
  return { last: row?.last_seen ?? null, stopped: !row || Date.now() - row.last_seen.getTime() > TIMER_MS };
}));

/** `from` + columns for a Post; append `where ...`. Aliases p, a. */
export const postRows = (sql: Sql) => sql`
  select p.id, p.caption as content, p.publish_at as at, p.release_url as "releaseURL", p.release_id as "releaseId", p.error,
    case p.state when 'queued' then 'QUEUE' when 'failed' then 'ERROR' else upper(p.state) end as state, p.upload is not null as started,
    json_build_object('id', a.id, 'providerIdentifier', a.platform, 'name', a.name, 'picture', a.picture) as integration
  from posts p join accounts a on a.id = p.account_id`;
export const toPost = ({ at, ...post }: Row): Post => ({ ...post, publishDate: at.toISOString() });

/** Posts from `from` up to, not including, `to`. */
export const postsBetween = cache(async (from: string, to: string) => {
  const [start, end] = [new Date(from), new Date(to)];
  if (await isDemo()) return demoPosts(start, end);
  return read(async tx => (await tx<Row[]>`${postRows(tx)} where p.publish_at >= ${start} and p.publish_at < ${end} order by p.publish_at, p.id`).map(toPost));
});

/** Posts from 30 days before to 30 days after the given UTC day (YYYY-MM-DD). */
export const posts = (day: string) => {
  const [from, to] = [-30, 31].map(days => new Date(Date.parse(day) + days * 86_400_000).toISOString());
  return postsBetween(from, to);
};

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
  QUEUE: ['Scheduled', 'accent'],
  PUBLISHING: ['Publishing', 'accent'],
  PUBLISHED: ['Published', 'success'],
  ERROR: ['Failed', 'danger'],
} as const;
