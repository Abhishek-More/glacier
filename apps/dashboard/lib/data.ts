import 'server-only';
import { within } from '@glacier/accounts';
import { notFound } from 'next/navigation';
import type postgres from 'postgres';
import type { AlertSettings } from './alerts';
import { demoDb, systemDb } from './db';
import { ADMIN, session } from './session';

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
type Tx = postgres.TransactionSql;

/**
 * Every dashboard read goes through here, and sees only the signed-in workspace. Signed-out visitors read the demo schema
 * alone: keep table names unqualified, so a table it lacks fails rather than falling back to the real one.
 */
export async function read<T>(fn: (tx: Tx) => Promise<T>) {
  const who = await session();
  return within(who ? systemDb() : demoDb(), who?.workspace ?? null, who?.member ?? null, async tx => {
    if (!who) await tx`set local search_path to demo`;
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
  const [row] = await tx<{ email: string | null }[]>`select email from workspaces`;
  return row ? row.email ?? ADMIN : '';
});

/** A video counts as published once any of its posts is out. */
export const videoDisplayStatus = (tx: Tx) => tx`case
  when exists (select 1 from posts where id = any(v.post_ids) and state = 'published') then 'published' else v.status end`;

const videos = (tx: Tx, status = tx`v.status`) => tx`
  select v.id, coalesce(v.script->>'title', v.narration->>'title') as title, t.mistake as tip, n.name as niche, ${status} as status,
    v.created_at, v.duration_seconds, v.preview_url, v.thumbnail_url, v.post_ids
  from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id`;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type LibraryFilter = { q?: string; status?: Video['status']; brand?: string; days?: number; oldest?: boolean };

// ponytail: ilike scan over title and tip; add a trigram index if the library grows past a few thousand videos.
export const library = (f: LibraryFilter, limit: number | null) => read(async tx => {
  const status = videoDisplayStatus(tx);
  const like = f.q && `%${f.q.replace(/[\\%_]/g, '\\$&')}%`;
  const scope = tx`where true
    ${like ? tx`and (coalesce(v.script->>'title', v.narration->>'title') ilike ${like} or t.mistake ilike ${like})` : tx``}
    ${f.brand ? tx`and n.id = ${f.brand}` : tx``}
    ${f.days ? tx`and v.created_at > now() - make_interval(days => ${f.days})` : tx``}`;
  const [list, counts, brands] = await Promise.all([
    tx<Video[]>`${videos(tx, status)} ${scope} ${f.status ? tx`and ${status} = ${f.status}` : tx``}
      order by v.created_at ${f.oldest ? tx`asc` : tx`desc`}, v.id limit ${limit}`,
    tx<{ status: Video['status']; count: number }[]>`
      select ${status} as status, count(*)::int as count from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id ${scope} group by 1`,
    tx<{ id: string; name: string }[]>`select id, coalesce(nullif(brand_name, ''), name) as name from niches order by 2`,
  ]);
  return { list: [...list], counts: new Map(counts.map(c => [c.status, c.count])), brands: [...brands] };
});

export async function video(id: string) {
  if (!UUID.test(id)) return null;
  return read(async tx => {
    const [[row], [extra]] = await Promise.all([
      tx<Video[]>`${videos(tx, videoDisplayStatus(tx))} where v.id = ${id}`,
      // Files the public demo plays are never deleted.
      tx<{ script: Script | null; kept: boolean }[]>`select script, exists(select from demo.clips c where c.preview_url = v.preview_url) as kept
        from videos v where id = ${id}`,
    ]);
    return row ? { ...row, ...extra } : null;
  });
}

export type PostVideo = { post: string; id: string; title: string; preview_url: string | null; thumbnail_url: string | null };
// Post id -> the generated video it came from.
export const postVideos = (ids: string[]) => read(async tx => new Map(
  (await tx<PostVideo[]>`
    select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url, v.thumbnail_url
    from videos v join tips t on t.id = v.tip_id cross join unnest(v.post_ids) p join unnest(${ids}::text[]) wanted on wanted = p`).map(row => [row.post, row]),
));

/** An uploaded video's file -> its still. Older uploads have none, and the demo has no uploads. */
export async function uploadStills(paths: string[]) {
  if (!paths.length || !await session()) return new Map<string, string>();
  return read(async tx => new Map(
    (await tx<{ path: string; still_url: string }[]>`
      select path, still_url from manual_uploads where path = any(${paths}::text[]) and still_url is not null`).map(row => [row.path, row.still_url]),
  ));
}

export const alertSettings = () => read(tx => tx<AlertSettings[]>`select * from alert_settings`.then(rows => rows[0] ?? null));

export const health = () => read(async tx => {
  const started = performance.now();
  await tx`select 1`;
  return { latency: Math.round(performance.now() - started) };
});
