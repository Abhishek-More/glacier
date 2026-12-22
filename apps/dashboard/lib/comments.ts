import 'server-only';
import type postgres from 'postgres';
import { z } from 'zod';
import { read } from './data';
import { studioAccess } from './studio';

export const STATES = ['review', 'quarantined', 'pending', 'ready', 'sending', 'shadow', 'replied', 'failed', 'unknown', 'ignored'] as const;
export type State = (typeof STATES)[number];
export type Mode = 'off' | 'shadow' | 'live';
export type Reply = { intent: string; description: string; keyword: string; text: string };

export type Comment = {
  id: string; channel_id: string; platform: string; integration: string; brand: string; brand_id: string; post_id: string;
  video_id: string | null; title: string | null; external_id: string | null; body: string;
  occurred_at: Date; state: State; response: string | null; manual: boolean; error: string | null; eligible: boolean;
};
export type Account = {
  channel_id: string; account_id: string; platform: string; integration: string; brand_id: string; brand: string;
  mode: Mode; first_enabled: boolean; replies_enabled: boolean; daily_limit: number; enabled_at: Date | null;
  last_poll_at: Date | null; last_sync_at: Date | null; error: string | null; sent: number;
};
export type Bank = {
  id: string; niche_id: string; video_id: string | null; first_comment: string; replies: Reply[];
  approved_at: Date | null; updated_at: Date; version: string;
};
type ReplySet = {
  brand: string; niche_id: string; video_id: string | null; title: string | null; preview_url: string | null;
  id: string | null; approved: boolean; count: number;
};
type Tx = postgres.TransactionSql;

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

/** Comments, replies and banks are never public: every read here requires an unlocked session. */
async function privately<T>(fn: (tx: Tx) => Promise<T>) {
  if (await studioAccess() !== 'open') throw new Error('Sign in to see comments.');
  return read(fn);
}


export const commentControl = () => privately(async tx => {
  const [row] = await tx<{ paused: boolean; comments_paused: boolean }[]>`select paused, comments_paused from publication_control`;
  return { paused: row?.paused ?? false, comments: row?.comments_paused ?? false };
});

export const brands = () => privately(tx => tx<{ id: string; name: string }[]>`
  select id, coalesce(nullif(n.brand_name, ''), n.name) as name from niches n order by 2`.then(rows => [...rows]));

export const accounts = () => privately(tx => tx<Account[]>`
  select s.channel_id, s.account_id, ch.platform, ch.postiz_integration_id as integration, n.id as brand_id, coalesce(nullif(n.brand_name, ''), n.name) as brand,
    s.mode, s.first_enabled, s.replies_enabled, s.daily_limit, s.enabled_at, s.last_poll_at, s.last_sync_at, s.error,
    (select count(*)::int from comments c where c.channel_id = s.channel_id and c.state in ('sending', 'replied', 'unknown')
      and c.updated_at > now() - interval '24 hours') as sent
  from comment_settings s join channels ch on ch.id = s.channel_id join niches n on n.id = ch.niche_id
  order by 6, ch.platform`.then(rows => [...rows]));

export const PAGE_SIZE = 6;
export const QUEUES = {
  review: ['review'], issues: ['unknown', 'failed', 'quarantined'], queued: ['ready', 'sending', 'pending'], all: STATES,
} satisfies Record<string, readonly State[]>;
type Filter = { states: readonly State[]; brand?: string; channel?: string; q?: string; page: number };

export const inbox = (filter: Filter) => privately(async tx => {
  const like = filter.q && `%${filter.q.replace(/[\\%_]/g, '\\$&')}%`;
  const scope = () => tx`from comments c join channels ch on ch.id = c.channel_id
    join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
    join comment_settings s on s.channel_id = c.channel_id
    where true ${filter.brand ? tx`and ch.niche_id = ${filter.brand}` : tx``}
    ${filter.channel ? tx`and c.channel_id = ${filter.channel}` : tx``}
    ${like ? tx`and (c.body ilike ${like} or c.post_id ilike ${like}
      or coalesce(v.script->>'title', v.narration->>'title') ilike ${like})` : tx``}`;
  const counts = new Map((await tx<{ state: State; count: number }[]>`
    select c.state, count(*)::int as count ${scope()} group by c.state`).map(r => [r.state, r.count]));
  const count = (states: readonly State[]) => states.reduce((sum, s) => sum + (counts.get(s) ?? 0), 0);
  const total = count(filter.states);
  const page = Math.max(1, Math.min(filter.page, Math.ceil(total / PAGE_SIZE)));
  const rows = await tx<Comment[]>`
    select c.id, c.channel_id, ch.platform, ch.postiz_integration_id as integration, n.id as brand_id,
      coalesce(nullif(n.brand_name, ''), n.name) as brand, c.post_id, c.video_id,
      coalesce(v.script->>'title', v.narration->>'title') as title, c.external_id, c.body, c.occurred_at,
      c.state, c.response, c.manual, c.error, n.status = 'active' and s.mode = 'live' and
      case when c.external_id is null then s.first_enabled and c.occurred_at > s.first_since
        else s.replies_enabled and c.occurred_at > s.replies_since end as eligible
    ${scope()} and c.state in ${tx([...filter.states])}
    order by c.occurred_at desc, c.id desc limit ${PAGE_SIZE} offset ${(page - 1) * PAGE_SIZE}`;
  return { rows, page, total, count };
});

/** Match the worker: a video replaces all brand variations for the same topic. */
export const replyOptions = (comment: Comment) => privately(async tx => {
  const sets = await tx<Pick<Bank, 'video_id' | 'replies' | 'first_comment'>[]>`
    select video_id, replies, first_comment from comment_templates where niche_id = ${comment.brand_id}
    and (video_id is null or video_id = ${comment.video_id}) and approved_at is not null order by video_id nulls last`;
  if (!comment.external_id) {
    const first = sets.find(s => s.first_comment);
    return first ? [{ intent: 'FIRST_COMMENT', text: first.first_comment }] : [];
  }
  const specific = sets.find(s => s.video_id)?.replies ?? [];
  const defaults = sets.find(s => !s.video_id)?.replies ?? [];
  const topics = new Set(specific.map(r => r.intent));
  return specific.concat(defaults.filter(r => !topics.has(r.intent))).map(({ intent, text }) => ({ intent, text }));
});

export const replySets = (brand?: string) => privately(tx => tx<ReplySet[]>`
  with targets as (
    select id as niche_id, null::uuid as video_id, null as title, null as preview_url, null::timestamptz as created_at from niches
    union all
    select t.niche_id, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake), v.preview_url, v.created_at
    from videos v join tips t on t.id = v.tip_id
    where cardinality(v.postiz_post_ids) > 0
      or exists (select 1 from deliveries d where d.video_id = v.id and d.post_id is not null)
      or exists (select 1 from comment_templates ct where ct.video_id = v.id)
  )
  select coalesce(nullif(n.brand_name, ''), n.name) as brand, t.niche_id, t.video_id, t.title, t.preview_url,
    ct.id, ct.approved_at is not null as approved, coalesce(jsonb_array_length(ct.replies), 0) as count
  from targets t join niches n on n.id = t.niche_id
  left join comment_templates ct on ct.niche_id = t.niche_id and ct.video_id is not distinct from t.video_id
  ${brand ? tx`where t.niche_id = ${brand}` : tx``}
  order by t.created_at desc nulls last, brand, t.video_id`.then(rows => [...rows]));

export const approvedBrands = () => privately(async tx => new Set((await tx<{ niche_id: string }[]>`
  select distinct niche_id from comment_templates where approved_at is not null and (first_comment <> '' or replies <> '[]'::jsonb)`)
  .map(row => row.niche_id)));

export const videoContext = (id: string) => privately(async tx => {
  const [row] = await tx<{ preview_url: string | null; beats: { narration: string }[] | null }[]>`
    select preview_url, coalesce(script->'beats', narration->'beats') as beats from videos where id = ${id}`;
  return { preview: row?.preview_url, script: row?.beats?.map(b => b.narration).join(' ') };
});

const UUID = z.uuid();
export const isId = (value: unknown): value is string => UUID.safeParse(value).success;

/** One bank to edit: a video's (by video id) or a brand default. `bank` is null when none exists yet. */
export const bankFor = (target: { video: string } | { brand: string }) => privately(async tx => {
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
