import type postgres from 'postgres';

export type Visibility = 'public' | 'private' | 'unlisted';

export const MAX_CHANNELS = 20;

/**
 * One manual publish request. `date` is ISO UTC. Each caption already holds links, brand default text and the
 * Instagram title; the server only appends hashtags.
 * Reuse `requestId` when repeating a submission so destinations that already went out are not posted again.
 */
export type PublishInput = {
  requestId: string;
  source: { videoId: string } | { uploadId: string };
  brandId: string | null;
  type: 'draft' | 'now' | 'schedule';
  date: string;
  destinations: { id: string; title: string; caption: string; hashtags: string; visibility: Visibility }[];
};

export type Brand = { id: string; name: string; defaultCaption: string; hashtags: string; disclosure: string };
/** A connected channel; brandId is null if neither a saved route nor a unique name matches. */
export type Destination = {
  id: string; name: string; profile: string; identifier: string; brandId: string | null; disabled: boolean; reconnect: boolean;
};
export type Product = { id: string; brandId: string; name: string; category: string; link: string; affiliate: boolean; tipIds: string[] };
/**
 * A finished render made outside the automated pipeline. `ready` means its video is uploaded.
 * `postedTo` holds the channels that already have a post of it, drafts included.
 */
export type Render = {
  id: string; title: string; caption: string; tip: string; tipId: string; brandId: string; status: string; duration: number | null;
  preview: string | null; ready: boolean; requested: boolean; previewError: string | null; postedTo: string[];
};

/**
 * `from` + `where` for renders publish() accepts (aliases v, t, d), shared by the composer and the video page; append
 * `and ...` to narrow.
 */
export const publishableRenders = (tx: postgres.TransactionSql) => tx`videos v join tips t on t.id = v.tip_id
  left join lateral (select array_agg(p.account_id) as "postedTo" from posts p where p.video_id = v.id) d on true
  where v.pipeline_niche_id is null and v.rendered_at is not null and v.status in ('rendered', 'drafted', 'scheduled', 'published')`;
