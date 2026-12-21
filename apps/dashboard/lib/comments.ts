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
  id: string; channel_id: string; platform: string; integration: string; brand: string; post_id: string;
  video_id: string | null; title: string | null; external_id: string | null; author_id: string | null; body: string;
  occurred_at: Date; state: State; intent: string | null; response: string | null; manual: boolean; reply_id: string | null;
  error: string | null; updated_at: Date;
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
export type BankStatus = { id: string; niche_id: string; video_id: string | null; approved: boolean; empty: boolean };
type Tx = postgres.TransactionSql;

// Same rules the worker enforces before it sends anything; approval re-checks the saved row with these.
const INTENT = /^[A-Z][A-Z0-9_]{0,39}$/;
const ReplyRow = z.object({
  intent: z.string().trim().regex(INTENT, 'Intents are upper case letters, digits and underscores, starting with a letter (max 40).')
    .refine(i => i !== 'REVIEW' && i !== 'QUARANTINE', 'REVIEW and QUARANTINE are reserved intents.'),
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
      ctx.addIssue({ code: 'custom', message: `The keyword “${reply.keyword}” is used by more than one intent.` });
      return;
    }
    if (word) keywords.set(word, reply.intent);
  }
});

/** Comments, replies and banks are never public: every read here requires an unlocked session. */
async function privately<T>(fn: (tx: Tx) => Promise<T>) {
  if (await studioAccess() !== 'open') throw new Error('Unlock the dashboard to see comments.');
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

export type Filter = { state?: State; brand?: string; channel?: string };

export const inbox = (filter: Filter) => privately(async tx => {
  // postgres.js fragments are single-use, so each query builds its own.
  const scope = () => tx`${filter.brand ? tx`and ch.niche_id = ${filter.brand}` : tx``} ${filter.channel ? tx`and c.channel_id = ${filter.channel}` : tx``}`;
  const [rows, counts] = await Promise.all([
    tx<Comment[]>`
      select c.id, c.channel_id, ch.platform, ch.postiz_integration_id as integration, coalesce(nullif(n.brand_name, ''), n.name) as brand, c.post_id,
        c.video_id, coalesce(v.script->>'title', v.narration->>'title') as title, c.external_id, c.author_id, c.body, c.occurred_at,
        c.state, c.intent, c.response, c.manual, c.reply_id, c.error, c.updated_at
      from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id left join videos v on v.id = c.video_id
      where true ${filter.state ? tx`and c.state = ${filter.state}` : tx``} ${scope()}
      -- ponytail: newest 100 per filter; add paging if an inbox regularly holds more.
      order by c.occurred_at desc limit 100`,
    tx<{ state: State; count: number }[]>`
      select c.state, count(*)::int as count from comments c join channels ch on ch.id = c.channel_id
      where true ${scope()} group by c.state`,
  ]);
  return { rows: [...rows], counts: new Map(counts.map(r => [r.state, r.count])) };
});

export const bankStatuses = () => privately(tx => tx<BankStatus[]>`
  select id, niche_id, video_id, approved_at is not null as approved, first_comment = '' and replies = '[]'::jsonb as empty
  from comment_templates`.then(rows => [...rows]));

/** Videos of a brand that went (or may go) out as posts, newest first, plus any that already have a bank. */
export const brandVideos = (brand: string) => privately(tx => tx<{ id: string; title: string; status: string; created_at: Date }[]>`
  select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.status, v.created_at
  from videos v join tips t on t.id = v.tip_id
  where t.niche_id = ${brand} and (cardinality(v.postiz_post_ids) > 0
    or exists (select 1 from deliveries d where d.video_id = v.id and d.post_id is not null)
    or exists (select 1 from comment_templates ct where ct.video_id = v.id))
  order by v.created_at desc limit 50`.then(rows => [...rows]));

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
