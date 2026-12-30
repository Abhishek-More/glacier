import type postgres from 'postgres';
import type { Cover } from '../../../components/cover-picker';
import type { PostOptions } from '../../../lib/post-options';
import { instant, wall } from '../../../lib/slots';

export type Visibility = 'public' | 'private' | 'unlisted';

export const MAX_CHANNELS = 20;
export const MAX_FIRST_COMMENT = 500;

/** By how many days apart. */
export const REPEATS = { 1: 'Every day', 7: 'Every week', 14: 'Every 2 weeks', 28: 'Every 4 weeks' } as const;
/** `times` counts the first one. */
export type Repeat = { every: keyof typeof REPEATS; times: number };

/** When each copy of a post goes out: `every` days apart, at the same time on a zone's clocks. */
export function occurrences(at: number, repeat: Repeat | null, zone: string) {
  const [day, time] = wall(at, zone).split(' ');
  return Array.from({ length: repeat?.times ?? 1 }, (_, i) => i
    ? instant(new Date(Date.parse(day) + i * repeat!.every * 86_400_000).toISOString().slice(0, 10), time.slice(0, 5), zone) : at);
}

/**
 * One manual publish request. `date` is ISO UTC. Each caption already holds links, brand default text and the
 * Instagram title; the server only appends hashtags.
 * Reuse `requestId` when repeating a submission so destinations that already went out are not posted again.
 */
export type PublishInput = {
  requestId: string;
  source: { videoId: string } | { uploadId: string };
  brandId: string | null;
  tags: string[];
  /** `ms` is the moment in the video the cover shows, or null for an image of its own. */
  cover: { uploadId: string; ms: number | null } | null;
  /** Told to Instagram and YouTube, which may label the post. */
  madeWithAi: boolean;
  type: 'draft' | 'now' | 'schedule';
  date: string;
  /** `options` may hold other platforms' too; each post keeps its own platform's. */
  destinations: { id: string; title: string; caption: string; hashtags: string; visibility: Visibility; options?: PostOptions }[];
  /** Posted under each video once it is out. */
  firstComment?: string;
  /** Not for library videos, which go to each channel once. */
  repeat?: Repeat | null;
};

export type Source = { kind: 'video'; id: string } | { kind: 'upload'; id: string; name: string; /** Its stored address. */ path: string; bytes: number | null };
export type Fields = { title: string; body: string; hashtags: string };

/** What a new post starts from: an unfinished one, or a copy of another. */
export type Start = {
  /** Kept with an unfinished post, so sending it again can't add what an unconfirmed send already did. */
  requestId?: string;
  source: Source | null;
  brandKey: string;
  selected: string[];
  productIds: string[];
  /** By platform, or SHARED for all of them. */
  edits: Record<string, Partial<Fields>>;
  /** What the caption starts from, before the brand's own text: from a sheet, or written by AI. */
  written: string;
  ai: boolean | null;
  /** YouTube's. */
  visibility: Visibility;
  options: PostOptions;
  firstComment: string;
  tags: string[];
  cover: Cover | null;
  /** Picked by hand. Null: the brand's next free time. */
  at: number | null;
  /** Goes out right away instead. */
  now: boolean;
  repeat: Repeat | null;
  /** What couldn't come along. */
  note?: string;
};
export const blank: Start = {
  source: null, brandKey: '', selected: [], productIds: [], edits: {}, written: '', ai: null, visibility: 'public', options: {}, firstComment: '', tags: [],
  cover: null, at: null, now: false, repeat: null,
};
/** Stands in for a brand id where there is none. */
export const NONE = 'none';
export const SHARED = 'shared';

export type Brand = { id: string; name: string; defaultCaption: string; hashtags: string; disclosure: string; madeWithAi: boolean };
/** A connected channel; brandId is null if neither a saved route nor a unique name matches. */
export type Destination = {
  id: string; name: string; profile: string; identifier: string; brandId: string | null; disabled: boolean; reconnect: boolean;
};
export type Product = { id: string; brandId: string; name: string; category: string; link: string; affiliate: boolean; tipIds: string[] };
/**
 * An uploaded video from the library that automation didn't post.
 * `postedTo` holds the channels that already have a post of it, drafts included.
 */
export type Render = {
  id: string; title: string; caption: string; tip: string; tipId: string; brandId: string; status: string; duration: number | null;
  preview: string; postedTo: string[];
};

/**
 * `from` + `where` for renders publish() accepts (aliases v, t, d), shared by the composer and the video page; append
 * `and ...` to narrow.
 */
export const publishableRenders = (tx: postgres.TransactionSql) => tx`videos v join tips t on t.id = v.tip_id
  left join lateral (select array_agg(p.account_id) as "postedTo" from posts p where p.video_id = v.id or p.id = any(v.post_ids)) d on true
  where v.pipeline_niche_id is null and v.preview_url is not null and v.status in ('rendered', 'drafted', 'scheduled', 'published')`;
