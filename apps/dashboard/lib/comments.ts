import 'server-only';
import type postgres from 'postgres';
import { z } from 'zod';
import { read } from './data';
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
  const [row] = await tx<{ paused: boolean }[]>`select comments_paused as paused from publication_control`;
  return { paused: row?.paused ?? false };
});

/** Viewer comments held for a person, for the Overview. */
export const waitingComments = (brand?: string) => read(async tx => {
  const [row] = await tx<{ count: number; oldest: Date | null }[]>`select count(*)::int as count, min(c.occurred_at) as oldest
    from comments c join channels ch on ch.id = c.channel_id
    where c.state = 'review' and c.external_id is not null ${brand ? tx`and ch.niche_id = ${brand}` : tx``}`;
  return row;
});

export const brands = () => read(tx => tx<{ id: string; name: string }[]>`
  select id, coalesce(nullif(n.brand_name, ''), n.name) as name from niches n order by 2`.then(rows => [...rows]));

/** Every channel's comment settings, or only one brand's. */
export const accounts = (brand?: string) => read(tx => tx<Account[]>`
  select s.channel_id, s.account_id, ch.platform, ch.integration_id as integration, n.id as brand_id, coalesce(nullif(n.brand_name, ''), n.name) as brand,
    s.mode, s.first_enabled, s.replies_enabled, s.daily_limit, s.enabled_at, s.last_poll_at, s.error,
    exists(select 1 from comment_templates where niche_id = n.id and video_id is null and approved_at is not null) as defaults_approved,
    (select count(*)::int from comments c where c.channel_id = s.channel_id
      and (c.state in ('sending', 'sent', 'unknown') or (c.state = 'replied' and c.reply_id is null))
      and c.updated_at > now() - interval '24 hours') as sent
  from comment_settings s join channels ch on ch.id = s.channel_id join niches n on n.id = ch.niche_id
  ${brand ? tx`where n.id = ${brand}` : tx``} order by 6, ch.platform`.then(rows => [...rows]));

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

type Tx = postgres.TransactionSql;
const settingsRows = (tx: Tx, where: postgres.Fragment) => tx<SettingsRow[]>`
  select s.channel_id, s.account_id, s.mode, s.first_enabled, s.replies_enabled, s.daily_limit
  from comment_settings s join channels c on c.id = s.channel_id where ${where} order by s.channel_id for update of s`;
/** A brand's settings, locked. */
export const lockSettings = (tx: Tx, brand: string) => settingsRows(tx, tx`c.niche_id = ${brand}`);

/**
 * Gives these channels the same settings. Turning comments on, or preview to live, starts a channel from now, so nothing
 * earlier is ever answered automatically. So does turning on one of the two switches, for what it covers.
 */
export const applySettings = (tx: Tx, channels: string[], { mode, first, replies, limit }: CommentSettings) => tx`
  update comment_settings s set mode = ${mode}, first_enabled = ${first}, replies_enabled = ${replies}, daily_limit = ${limit},
    enabled_at = case when o.starts or (s.enabled_at is null and ${mode !== 'off'}) then now() else s.enabled_at end,
    first_since = case when not ${first} then null when o.starts or not s.first_enabled then now() else coalesce(s.first_since, now()) end,
    replies_since = case when not ${replies} then null when o.starts or not s.replies_enabled then now() else coalesce(s.replies_since, now()) end,
    updated_at = now()
  from (select channel_id, (mode = 'off' and ${mode !== 'off'}) or (mode = 'shadow' and ${mode === 'live'}) as starts
    from comment_settings where channel_id = any(${channels}::uuid[])) o
  where o.channel_id = s.channel_id`;

/** Gives a channel that joined a brand the settings its others share. Without others, or while they differ, it keeps its own. */
export async function adoptSettings(tx: Tx, channel: string, brand: string) {
  const shared = sharedSettings(await settingsRows(tx, tx`c.niche_id = ${brand} and c.id <> ${channel}`));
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
  const title = tx`coalesce(v.script->>'title', v.narration->>'title', c.post_title)`;
  const scope = () => tx`from comments c join channels ch on ch.id = c.channel_id
    join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
    join comment_settings s on s.channel_id = c.channel_id
    where c.external_id is not null ${filter.brand ? tx`and ch.niche_id = ${filter.brand}` : tx``}
    ${filter.platform ? tx`and ch.platform = ${filter.platform}` : tx``}
    ${filter.id ? tx`and c.id = ${filter.id}` : tx``}
    ${like ? tx`and (c.body ilike ${like} or c.post_id ilike ${like}
      or ${title} ilike ${like})` : tx``}`;
  const counts = new Map((await tx<{ state: State; count: number }[]>`
    select c.state, count(*)::int as count ${scope()} group by c.state`).map(r => [r.state, r.count]));
  const count = (states: readonly State[]) => states.reduce((sum, s) => sum + (counts.get(s) ?? 0), 0);
  const total = count(filter.states);
  const page = Math.max(1, Math.min(filter.page, Math.ceil(total / PAGE_SIZE)));
  const rows = await tx<Comment[]>`
    select c.id, c.channel_id, ch.platform, ch.integration_id as integration, n.id as brand_id,
      coalesce(nullif(n.brand_name, ''), n.name) as brand, c.post_id, c.video_id,
      ${title} as title, coalesce(v.preview_url, c.post_preview) as preview_url, c.external_id, c.body, c.occurred_at,
      c.state, c.response, c.manual, c.error, c.thread_id, c.reply_id, s.mode
    ${scope()} and c.state in ${tx([...filter.states])}
    order by c.occurred_at desc, c.id desc limit ${page * PAGE_SIZE + 1}`;
  return { rows, page, total, count };
});

/** The whole thread a comment is in, oldest first: every viewer's messages, ours, and replies of ours still on their way. */
export const conversation = ({ id, channel_id, external_id, thread_id }: Comment) => read(async tx => {
  const top = thread_id ?? external_id;
  return [...await tx<Message[]>`
    with thread as (select * from comments where channel_id = ${channel_id} and (external_id = ${top} or thread_id = ${top}))
    select id::text, body, occurred_at as at, state in ('sent', 'own') as ours, null as state from thread where body <> '' or id = ${id}
    union all
    select 'reply:' || t.id, t.response, t.updated_at, true, t.state from thread t
    where t.response is not null and t.state in ('ready', 'sending', 'unknown', 'failed', 'shadow', 'replied')
      and not (t.state = 'replied' and exists (select 1 from thread m where m.state in ('sent', 'own') and (m.external_id = t.reply_id or m.body = t.response)))
    order by at`];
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
export const replyVideos = (brand: string) => read(tx => tx<{ id: string; title: string; has_bank: boolean }[]>`
  select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, exists(select 1 from comment_templates ct where ct.video_id = v.id) as has_bank
  from videos v join tips t on t.id = v.tip_id
  where t.niche_id = ${brand} and (cardinality(v.post_ids) > 0
    or exists (select 1 from deliveries d where d.video_id = v.id and d.post_id is not null)
    or exists (select 1 from comment_templates ct where ct.video_id = v.id))
  order by v.created_at desc, v.id`);

/** The approved replies a person can start from when answering this comment: its video's own first, then the brand's. */
export const savedReplies = ({ brand_id, video_id }: Pick<Comment, 'brand_id' | 'video_id'>) => read(async tx => (await tx<{ topic: string; text: string }[]>`
  select r->>'intent' as topic, r->>'text' as text from comment_templates t, jsonb_array_elements(t.replies) with ordinality e(r, n)
  where t.niche_id = ${brand_id} and t.approved_at is not null and (t.video_id is null or t.video_id = ${video_id})
  order by t.video_id is null, n`).map(({ topic, text }) => ({ topic: topic[0] + topic.slice(1).toLowerCase().replaceAll('_', ' '), text })));

const UUID = z.uuid();
export const isId = (value: unknown): value is string => UUID.safeParse(value).success;

/** One bank to edit: a video's (by video id) or a brand default. `bank` is null when none exists yet. */
export const bankFor = (target: { video: string } | { brand: string }) => read(async tx => {
  if ('video' in target) {
    const [video] = await tx<{ id: string; title: string; niche_id: string; brand: string }[]>`
      select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, t.niche_id, coalesce(nullif(n.brand_name, ''), n.name) as brand
      from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id where v.id = ${target.video}`;
    if (!video) return null;
    const [bank] = await tx<Bank[]>`select id, niche_id, video_id, first_comment, replies, approved_at, updated_at, xmin::text as version
      from comment_templates where video_id = ${video.id}`;
    return { brandId: video.niche_id, brand: video.brand, video: { id: video.id, title: video.title }, bank: bank ?? null };
  }
  const [brand] = await tx<{ id: string; name: string }[]>`select id, coalesce(nullif(n.brand_name, ''), n.name) as name from niches n where id = ${target.brand}`;
  if (!brand) return null;
  const [bank] = await tx<Bank[]>`select id, niche_id, video_id, first_comment, replies, approved_at, updated_at, xmin::text as version
    from comment_templates where niche_id = ${brand.id} and video_id is null`;
  return { brandId: brand.id, brand: brand.name, video: null, bank: bank ?? null };
});
