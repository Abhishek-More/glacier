import 'server-only';
import { and, desc, eq, gt, ilike, inArray, isNotNull, isNull, min, ne, or, sql, type SQL, type Tx } from '@glacier/database';
import { channels, comment_settings, comment_templates, comments, niches, publication_control, tips, videos } from '@glacier/database/schema';
import { z } from 'zod';
import { brandName, read, videoTitle } from './data';
import { today } from './format';
import { posts, settle } from './posts';
import { isDemo } from './session';

export const STATES = ['review', 'quarantined', 'pending', 'ready', 'sending', 'shadow', 'replied', 'failed', 'unknown', 'ignored'] as const;
export type State = (typeof STATES)[number];
export type Mode = 'off' | 'shadow' | 'live';
export type Reply = { intent: string; description: string; keyword: string; text: string };

export type Comment = {
  id: string; channel_id: string; platform: string; integration: string; brand: string; brand_id: string; post_id: string;
  video_id: string | null; title: string | null; preview_url: string | null; external_id: string; body: string;
  occurred_at: Date; state: State; response: string | null; manual: boolean; error: string | null; mode: Mode;
  thread_id: string | null; reply_id: string | null;
};
/** One bubble of a conversation. `state` is set only on a reply of ours that has no message of its own on the platform yet. */
export type Message = { id: string; body: string; at: Date; ours: boolean; state: State | null };
export type Account = {
  channel_id: string; account_id: string; platform: string; integration: string; brand_id: string; brand: string;
  mode: Mode; first_enabled: boolean; replies_enabled: boolean; daily_limit: number; enabled_at: Date | null;
  last_poll_at: Date | null; defaults_approved: boolean; error: string | null; sent: number;
};
export type Bank = {
  id: string; niche_id: string; video_id: string | null; first_comment: string; replies: Reply[];
  approved_at: Date | null; updated_at: Date; version: string;
};

// Same rules the worker enforces before it sends anything; approval re-checks the saved row with these.
const INTENT = /^[A-Z][A-Z0-9_]{0,39}$/;
const ReplyRow = z.object({
  intent: z.string().trim().regex(INTENT, 'Start the topic with a letter. Use letters, digits and spaces only (max 40).')
    .refine(i => i !== 'REVIEW' && i !== 'QUARANTINE', 'Review and Quarantine are reserved topic names.'),
  description: z.string().trim().min(1, 'Describe when each reply applies.').max(200, 'Keep descriptions to 200 characters.'),
  keyword: z.string().trim().regex(/^([A-Za-z0-9]{1,40})?$/, 'A keyword is one word of letters and digits (max 40), or empty.'),
  text: z.string().trim().min(1, 'Every reply needs text.').max(500, 'Keep replies to 500 characters.'),
});
export const BankContent = z.object({
  first_comment: z.string().trim().max(500, 'Keep the first comment to 500 characters.'),
  replies: z.array(ReplyRow).max(40, 'Use at most 40 replies.'),
}).superRefine(({ replies }, ctx) => {
  const intents = new Map<string, Reply>();
  const keywords = new Map<string, string>();
  for (const reply of replies) {
    const seen = intents.get(reply.intent);
    if (seen && (seen.description !== reply.description || seen.keyword.toLowerCase() !== reply.keyword.toLowerCase())) {
      ctx.addIssue({ code: 'custom', message: `Variations of ${reply.intent} need the same description and keyword.` });
      return;
    }
    intents.set(reply.intent, reply);
    const word = reply.keyword.toLowerCase();
    if (word && (keywords.get(word) ?? reply.intent) !== reply.intent) {
      ctx.addIssue({ code: 'custom', message: `The keyword “${reply.keyword}” is used by more than one topic.` });
      return;
    }
    if (word) keywords.set(word, reply.intent);
  }
});

export const commentControl = () => read(async tx => {
  const [row] = await tx.select({ paused: publication_control.comments_paused }).from(publication_control);
  return { paused: row?.paused ?? false };
});

/** Viewer comments held for a person, for the Overview. */
export const waitingComments = (brand?: string) => read(async tx => {
  const [row] = await tx.select({ count: sql<number>`count(*)::int`, oldest: min(comments.occurred_at) })
    .from(comments).innerJoin(channels, eq(channels.id, comments.channel_id))
    .where(and(eq(comments.state, 'review'), isNotNull(comments.external_id), brand ? eq(channels.niche_id, brand) : undefined));
  return row;
});

export const brands = () => read(async tx => tx.select({ id: niches.id, name: brandName }).from(niches).orderBy(brandName));

/** Every channel's comment settings, or only one brand's. */
export const accounts = (brand?: string): Promise<Account[]> => read(async tx => tx.select({
  channel_id: comment_settings.channel_id, account_id: comment_settings.account_id, platform: channels.platform, integration: channels.integration_id,
  brand_id: niches.id, brand: brandName, mode: sql<Mode>`${comment_settings.mode}`, first_enabled: comment_settings.first_enabled,
  replies_enabled: comment_settings.replies_enabled, daily_limit: comment_settings.daily_limit, enabled_at: comment_settings.enabled_at,
  last_poll_at: comment_settings.last_poll_at, error: comment_settings.error,
  defaults_approved: sql<boolean>`exists(select 1 from comment_templates t where t.niche_id = ${niches.id} and t.video_id is null and t.approved_at is not null)`,
  sent: sql<number>`(select count(*)::int from comments c where c.channel_id = ${comment_settings.channel_id}
    and (c.state in ('sending', 'sent', 'unknown') or (c.state = 'replied' and c.reply_id is null))
    and c.updated_at > now() - interval '24 hours')`,
}).from(comment_settings).innerJoin(channels, eq(channels.id, comment_settings.channel_id)).innerJoin(niches, eq(niches.id, channels.niche_id))
  .where(brand ? eq(niches.id, brand) : undefined).orderBy(brandName, channels.platform));

/** What people choose once for a brand. Each of its channels has its own copy, with its own start times. */
export type CommentSettings = { mode: Mode; first: boolean; replies: boolean; limit: number };
type SettingsRow = Pick<Account, 'channel_id' | 'account_id' | 'mode' | 'first_enabled' | 'replies_enabled' | 'daily_limit'>;

/** The settings a brand's channels share. `same` is false while they still differ, and then these are the most careful of them. Null without any. */
export function sharedSettings(rows: SettingsRow[]): CommentSettings & { same: boolean } | null {
  const [first] = rows;
  if (!first) return null;
  const same = rows.every(r => r.mode === first.mode && r.first_enabled === first.first_enabled && r.replies_enabled === first.replies_enabled && r.daily_limit === first.daily_limit);
  const mode = (['off', 'shadow', 'live'] as const).find(m => rows.some(r => r.mode === m))!;
  return { same, mode, first: rows.every(r => r.first_enabled), replies: rows.every(r => r.replies_enabled), limit: Math.min(...rows.map(r => r.daily_limit)) };
}

/** Names exactly which channels and settings someone saw, so a save never lands on others. */
export const seenSettings = (rows: SettingsRow[]) =>
  JSON.stringify(rows.map(r => [r.channel_id, r.account_id, r.mode, r.first_enabled, r.replies_enabled, r.daily_limit]).sort());

const settingsRows = async (tx: Tx, where: SQL | undefined): Promise<SettingsRow[]> => tx.select({
  channel_id: comment_settings.channel_id, account_id: comment_settings.account_id, mode: sql<Mode>`${comment_settings.mode}`,
  first_enabled: comment_settings.first_enabled, replies_enabled: comment_settings.replies_enabled, daily_limit: comment_settings.daily_limit,
}).from(comment_settings).innerJoin(channels, eq(channels.id, comment_settings.channel_id)).where(where)
  .orderBy(comment_settings.channel_id).for('update', { of: comment_settings });
/** A brand's settings, locked. */
export const lockSettings = (tx: Tx, brand: string) => settingsRows(tx, eq(channels.niche_id, brand));

/**
 * Gives these channels the same settings. Turning comments on, or preview to live, starts a channel from now, so nothing
 * earlier is ever answered automatically. So does turning on one of the two switches, for what it covers.
 */
export const applySettings = (tx: Tx, ids: string[], { mode, first, replies, limit }: CommentSettings) => tx.execute(sql`
  update comment_settings s set mode = ${mode}, first_enabled = ${first}, replies_enabled = ${replies}, daily_limit = ${limit},
    enabled_at = case when o.starts or (s.enabled_at is null and ${mode !== 'off'}) then now() else s.enabled_at end,
    first_since = case when not ${first} then null when o.starts or not s.first_enabled then now() else coalesce(s.first_since, now()) end,
    replies_since = case when not ${replies} then null when o.starts or not s.replies_enabled then now() else coalesce(s.replies_since, now()) end,
    updated_at = now()
  from (select channel_id, (mode = 'off' and ${mode !== 'off'}) or (mode = 'shadow' and ${mode === 'live'}) as starts
    from comment_settings where channel_id = any(${sql.param(ids)}::uuid[])) o
  where o.channel_id = s.channel_id`);

/** Gives a channel that joined a brand the settings its others share. Without others, or while they differ, it keeps its own. */
export async function adoptSettings(tx: Tx, channel: string, brand: string) {
  const shared = sharedSettings(await settingsRows(tx, and(eq(channels.niche_id, brand), ne(channels.id, channel))));
  if (shared?.same) await applySettings(tx, [channel], shared);
}

export const PAGE_SIZE = 20;
export const QUEUES = {
  review: ['review'], issues: ['unknown', 'failed', 'quarantined'], queued: ['ready', 'sending', 'pending'], all: STATES,
} satisfies Record<string, readonly State[]>;
type Filter = { states: readonly State[]; id?: string; brand?: string; platform?: string; q?: string; page: number };

/** Viewer comments only: a null external_id is the first comment we post ourselves.
 *  Returns every page up to `page`, plus one more row so the last one knows what follows it. */
// ponytail: each scroll reloads the rows above it too; switch to a cursor if inboxes reach thousands (rows are deleted after 30 days).
export const inbox = (filter: Filter) => read(async tx => {
  const like = filter.q && `%${filter.q.replace(/[\\%_]/g, '\\$&')}%`;
  const title = sql<string | null>`coalesce(${videoTitle}, ${comments.post_title})`;
  const scope = and(
    isNotNull(comments.external_id),
    filter.brand ? eq(channels.niche_id, filter.brand) : undefined,
    filter.platform ? eq(channels.platform, filter.platform) : undefined,
    filter.id ? eq(comments.id, filter.id) : undefined,
    like ? or(ilike(comments.body, like), ilike(comments.post_id, like), ilike(title, like)) : undefined,
  );
  const state = sql<State>`${comments.state}`;
  const counts = new Map((await tx.select({ state, count: sql<number>`count(*)::int` })
    .from(comments).innerJoin(channels, eq(channels.id, comments.channel_id)).innerJoin(niches, eq(niches.id, channels.niche_id))
    .leftJoin(videos, eq(videos.id, comments.video_id)).innerJoin(comment_settings, eq(comment_settings.channel_id, comments.channel_id))
    .where(scope).groupBy(comments.state)).map(r => [r.state, r.count]));
  const count = (states: readonly State[]) => states.reduce((sum, s) => sum + (counts.get(s) ?? 0), 0);
  const total = count(filter.states);
  const page = Math.max(1, Math.min(filter.page, Math.ceil(total / PAGE_SIZE)));
  const rows: Comment[] = await tx.select({
    id: comments.id, channel_id: comments.channel_id, platform: channels.platform, integration: channels.integration_id, brand_id: niches.id, brand: brandName,
    post_id: comments.post_id, video_id: comments.video_id, title, preview_url: sql<string | null>`coalesce(${videos.preview_url}, ${comments.post_preview})`,
    external_id: sql<string>`${comments.external_id}`, body: comments.body, occurred_at: comments.occurred_at, state, response: comments.response,
    manual: comments.manual, error: comments.error, thread_id: comments.thread_id, reply_id: comments.reply_id, mode: sql<Mode>`${comment_settings.mode}`,
  }).from(comments).innerJoin(channels, eq(channels.id, comments.channel_id)).innerJoin(niches, eq(niches.id, channels.niche_id))
    .leftJoin(videos, eq(videos.id, comments.video_id)).innerJoin(comment_settings, eq(comment_settings.channel_id, comments.channel_id))
    .where(and(scope, inArray(comments.state, [...filter.states])))
    .orderBy(desc(comments.occurred_at), desc(comments.id)).limit(page * PAGE_SIZE + 1);
  return { rows, page, total, count };
});

/** The whole thread a comment is in, oldest first: every viewer's messages, ours, and replies of ours still on their way. */
export const conversation = ({ id, channel_id, external_id, thread_id }: Comment) => read(async tx => {
  const top = thread_id ?? external_id;
  return [...await tx.execute<Message>(sql`
    with thread as (select * from comments where channel_id = ${channel_id} and (external_id = ${top} or thread_id = ${top}))
    select id::text, body, occurred_at as at, state in ('sent', 'own') as ours, null as state from thread where body <> '' or id = ${id}
    union all
    select 'reply:' || t.id, t.response, t.updated_at, true, t.state from thread t
    where t.response is not null and t.state in ('ready', 'sending', 'unknown', 'failed', 'shadow', 'replied')
      and not (t.state = 'replied' and exists (select 1 from thread m where m.state in ('sent', 'own') and (m.external_id = t.reply_id or m.body = t.response)))
    order by at`)];
});

/** Where a comment's post is on its platform, or null. */
export async function commentUrl(c: Comment) {
  if (await isDemo()) return c.preview_url;
  if (c.platform === 'youtube') return `https://www.youtube.com/watch?v=${encodeURIComponent(c.post_id)}&lc=${encodeURIComponent(c.external_id)}`;
  if (c.platform === 'facebook') return `https://www.facebook.com/${encodeURIComponent(c.post_id)}`;
  if (c.platform !== 'instagram') return null;
  const feed = await settle(posts(today()));
  const url = feed?.find(p => p.integration.id === c.integration && p.releaseId === c.post_id)?.releaseURL;
  return url && /^https:\/\/(www\.)?instagram\.com\//i.test(url) ? url : null;
}

/** A brand's library videos that can have replies of their own, and whether they do. */
export const replyVideos = (brand: string) => read(async tx => {
  const has_bank = sql<boolean>`exists(select 1 from comment_templates ct where ct.video_id = ${videos.id})`;
  return tx.select({ id: videos.id, title: sql<string>`coalesce(${videoTitle}, ${tips.mistake})`, has_bank })
    .from(videos).innerJoin(tips, eq(tips.id, videos.tip_id))
    .where(and(eq(tips.niche_id, brand), or(
      gt(sql`cardinality(${videos.post_ids})`, 0),
      sql`exists (select 1 from deliveries d where d.video_id = ${videos.id} and d.post_id is not null)`,
      has_bank,
    ))).orderBy(desc(videos.created_at), videos.id);
});

/** The approved replies a person can start from when answering this comment: its video's own first, then the brand's. */
export const savedReplies = ({ brand_id, video_id }: Pick<Comment, 'brand_id' | 'video_id'>) => read(async tx => (await tx.execute<{ topic: string; text: string }>(sql`
  select r->>'intent' as topic, r->>'text' as text from comment_templates t, jsonb_array_elements(t.replies) with ordinality e(r, n)
  where t.niche_id = ${brand_id} and t.approved_at is not null and (t.video_id is null or t.video_id = ${video_id})
  order by t.video_id is null, n`)).map(({ topic, text }) => ({ topic: topic[0] + topic.slice(1).toLowerCase().replaceAll('_', ' '), text })));

const UUID = z.uuid();
export const isId = (value: unknown): value is string => UUID.safeParse(value).success;

const BANK = {
  id: comment_templates.id, niche_id: comment_templates.niche_id, video_id: comment_templates.video_id, first_comment: comment_templates.first_comment,
  replies: sql<Reply[]>`${comment_templates.replies}`, approved_at: comment_templates.approved_at, updated_at: comment_templates.updated_at, version: sql<string>`xmin::text`,
};

/** One bank to edit: a video's (by video id) or a brand default. `bank` is null when none exists yet. */
export const bankFor = (target: { video: string } | { brand: string }) => read(async tx => {
  if ('video' in target) {
    const [video] = await tx.select({ id: videos.id, title: sql<string>`coalesce(${videoTitle}, ${tips.mistake})`, niche_id: tips.niche_id, brand: brandName })
      .from(videos).innerJoin(tips, eq(tips.id, videos.tip_id)).innerJoin(niches, eq(niches.id, tips.niche_id)).where(eq(videos.id, target.video));
    if (!video) return null;
    const [bank]: Bank[] = await tx.select(BANK).from(comment_templates).where(eq(comment_templates.video_id, video.id));
    return { brandId: video.niche_id, brand: video.brand, video: { id: video.id, title: video.title }, bank: bank ?? null };
  }
  const [brand] = await tx.select({ id: niches.id, name: brandName }).from(niches).where(eq(niches.id, target.brand));
  if (!brand) return null;
  const [bank]: Bank[] = await tx.select(BANK).from(comment_templates).where(and(eq(comment_templates.niche_id, brand.id), isNull(comment_templates.video_id)));
  return { brandId: brand.id, brand: brand.name, video: null, bank: bank ?? null };
});
