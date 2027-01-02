import 'server-only';
import { and, asc, count, desc, eq, gt, ilike, or, sql, within, type Tx } from '@glacier/database';
import { alert_settings, niches, tips, videos, workspaces } from '@glacier/database/schema';
import { notFound } from 'next/navigation';
import type { AlertSettings } from './alerts';
import { demoDb, systemDb } from './db';
import { ADMIN } from './auth';
import { session } from './session';

export type Video = {
  id: string;
  title: string | null;
  tip: string;
  niche: string;
  status: 'rendered' | 'drafted' | 'scheduled' | 'published';
  created_at: Date;
  duration_seconds: number | null;
  /** Null before the upload, and again once the file was deleted. */
  preview_url: string | null;
  /** A still that outlives the file. */
  thumbnail_url: string | null;
  post_ids: string[];
};
export type Visual = {
  camera: string;
  swing?: boolean;
  face?: string;
  path?: string;
  label?: { text: string; tone: 'bad' | 'good' | 'neutral' };
};
export type Beat = { narration: string; shotHint?: string };
export type Script = { title: string; hook: string; caption: string; beats: (Beat & { visual?: Visual })[] };

/**
 * Every dashboard read goes through here, and sees only the signed-in workspace. Signed-out visitors read the demo schema
 * alone: keep table names unqualified, so a table it lacks fails rather than falling back to the real one.
 */
export async function read<T>(fn: (tx: Tx) => Promise<T>) {
  const who = await session();
  return within(who ? systemDb() : demoDb(), who?.workspace ?? null, who?.member ?? null, async tx => {
    if (!who) await tx.execute(sql`set local search_path to demo`);
    return fn(tx);
  }, 'read only');
}

/** A write() that keeps working after the request's cookies are out of reach, such as inside a stream. */
export async function writer() {
  const who = await session();
  if (!who) throw new Error('Sign in to make changes.');
  return <T>(fn: (tx: Tx) => Promise<T>) => within(systemDb(), who.workspace, who.member, fn);
}

/** Runs `fn` in one transaction limited to the signed-in workspace. Doesn't check where the request came from: call requireWrite() first. */
export const write = async <T>(fn: (tx: Tx) => Promise<T>) => (await writer())(fn);

/** Whether to show the video library and costs: the operator's own workspace, and the demo of it. Customers only publish. */
export const isStudio = async () => (await session())?.studio ?? true;

/** Call first on a page customers don't have. */
export async function studioPage() {
  if (!await isStudio()) notFound();
}

/** The Google account this workspace belongs to. ADMIN fills in until its first sign-in, or without Google sign-in. Empty once it was removed. */
export const owner = () => read(async tx => {
  const [row] = await tx.select({ email: workspaces.email }).from(workspaces);
  return row ? row.email ?? ADMIN : '';
});

/**
 * Whether a row of `posts`, under that name, is out. A draft sent to the TikTok app isn't, though its state is the same; see sentDraft() in
 * post-rules.ts. Read from the row as JSON, because the demo's posts have no options.
 */
export const isRelease = sql`(posts.state = 'published' and (not exists (select from accounts where accounts.id = posts.account_id and accounts.platform = 'tiktok')
  or to_jsonb(posts)->'options'->'tiktok' is not null))`;
/** A video counts as published once any of its posts is out. One that only went to the TikTok app as a draft has nothing scheduled any more. */
export const videoDisplayStatus = sql<Video['status']>`case
  when exists (select 1 from posts where id = any(${videos.post_ids}) and ${isRelease}) then 'published'
  when ${videos.status} = 'scheduled' and (select bool_or(state = 'published') and not bool_or(state in ('queued', 'publishing')) from posts where id = any(${videos.post_ids})) then 'drafted'
  else ${videos.status} end`;
/** From its script, or from its narration before there is one. */
export const videoTitle = sql<string | null>`coalesce(${videos.script}->>'title', ${videos.narration}->>'title')`;

const VIDEO = {
  id: videos.id, title: videoTitle, tip: tips.mistake, niche: niches.name, status: videoDisplayStatus,
  created_at: videos.created_at, duration_seconds: videos.duration_seconds, preview_url: videos.preview_url, thumbnail_url: videos.thumbnail_url, post_ids: videos.post_ids,
};

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The name people see. The other one is what the brand was made with. */
export const brandName = sql<string>`coalesce(nullif(${niches.brand_name}, ''), ${niches.name})`;

export type LibraryFilter = { q?: string; status?: Video['status']; brand?: string; days?: number; oldest?: boolean };

// ponytail: ilike scan over title and tip; add a trigram index if the library grows past a few thousand videos.
export const library = (f: LibraryFilter, limit: number | null) => read(async tx => {
  const like = f.q && `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
  const scope = and(
    like ? or(ilike(videoTitle, like), ilike(tips.mistake, like)) : undefined,
    f.brand ? eq(niches.id, f.brand) : undefined,
    f.days ? gt(videos.created_at, sql`now() - make_interval(days => ${f.days})`) : undefined,
  );
  const list = tx.select(VIDEO).from(videos).innerJoin(tips, eq(tips.id, videos.tip_id)).innerJoin(niches, eq(niches.id, tips.niche_id))
    .where(and(scope, f.status && eq(videoDisplayStatus, f.status))).orderBy((f.oldest ? asc : desc)(videos.created_at), videos.id);
  const [rows, counts, brands] = await Promise.all([
    limit === null ? list : list.limit(limit),
    tx.select({ status: videoDisplayStatus, count: count() }).from(videos).innerJoin(tips, eq(tips.id, videos.tip_id)).innerJoin(niches, eq(niches.id, tips.niche_id))
      .where(scope).groupBy(sql`1`),
    tx.select({ id: niches.id, name: brandName }).from(niches).orderBy(brandName),
  ]);
  return { list: rows, counts: new Map(counts.map(c => [c.status, c.count])), brands };
});

export async function video(id: string) {
  if (!UUID.test(id)) return null;
  return read(async tx => {
    const [row] = await tx.select({
      ...VIDEO, script: sql<Script | null>`${videos.script}`,
      // Files the public demo plays are never deleted.
      kept: sql<boolean>`exists(select from demo.clips c where c.preview_url = ${videos.preview_url})`,
    }).from(videos).innerJoin(tips, eq(tips.id, videos.tip_id)).innerJoin(niches, eq(niches.id, tips.niche_id)).where(eq(videos.id, id));
    return row ?? null;
  });
}

export type PostVideo = { post: string; id: string; title: string; preview_url: string | null; thumbnail_url: string | null };
// Post id -> the generated video it came from.
export const postVideos = (ids: string[]) => read(async tx => new Map(
  (await tx.execute<PostVideo>(sql`
    select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url, v.thumbnail_url
    from videos v join tips t on t.id = v.tip_id cross join unnest(v.post_ids) p join unnest(${sql.param(ids)}::text[]) wanted on wanted = p`)).map(row => [row.post, row]),
));

/** An uploaded video's file -> its still. Older uploads have none, and the demo has no uploads. */
export async function uploadStills(paths: string[]) {
  if (!paths.length || !await session()) return new Map<string, string>();
  return read(async tx => new Map((await tx.execute<{path: string; still: string}>(sql`
    select path, still_url as still from manual_uploads where path=any(${sql.param(paths)}::text[]) and still_url is not null
    union all select path, still from retained_stills where path=any(${sql.param(paths)}::text[])`))
    .map(row => [row.path, row.still])));
}

export const alertSettings = () => read(async tx => {
  const { post_failed, channel_disconnected, queue_low, comments_waiting, post_live, email, checked_at, test_requested_at, error } = alert_settings;
  // Named one by one, because the demo doesn't have them all.
  const [row] = await tx.select({ post_failed, channel_disconnected, queue_low, comments_waiting, post_live, email, checked_at, test_requested_at, error }).from(alert_settings);
  return row satisfies AlertSettings | undefined ?? null;
});

export const health = () => read(async tx => {
  const started = performance.now();
  await tx.execute(sql`select 1`);
  return { latency: Math.round(performance.now() - started) };
});
