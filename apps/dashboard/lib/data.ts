import 'server-only';
import { within } from '@glacier/accounts';
import { notFound } from 'next/navigation';
import type postgres from 'postgres';
import { cache } from 'react';
import type { AlertSettings } from './alerts';
import { demoDb, systemDb } from './db';
import { ADMIN, isDemo, signedIn } from './session';

export type Stage = { name: string; at: string };
export type Video = {
  id: string;
  title: string | null;
  tip: string;
  niche: string;
  // Automated runs stay 'generating' through quality checks and scheduling, then end 'scheduled' or 'failed'.
  status: 'generating' | 'rendered' | 'drafted' | 'scheduled' | 'published' | 'failed';
  stage: string | null;
  progress: number | null;
  stages: Stage[];
  error: string | null;
  created_at: Date;
  updated_at: Date;
  rendered_at: Date | null;
  duration_seconds: number | null;
  preview_url: string | null;
  postiz_post_ids: string[];
};
export type Visual = {
  camera: string;
  swing?: boolean;
  face?: string;
  path?: string;
  label?: { text: string; tone: 'bad' | 'good' | 'neutral' };
};
export type Beat = { narration: string; shotHint?: string };
export type Script = { title: string; hook: string; caption: string; beats: (Beat & { visual: Visual })[] };
type Tx = postgres.TransactionSql;

/**
 * Every dashboard read goes through here, and sees only the signed-in workspace. Signed-out visitors read the demo schema
 * alone: keep table names unqualified, so a table it lacks fails rather than falling back to the real one.
 */
export async function read<T>(fn: (tx: Tx) => Promise<T>) {
  const workspace = await signedIn();
  return within(workspace ? systemDb() : demoDb(), workspace, async tx => {
    if (!workspace) await tx`set local search_path to demo`;
    return fn(tx);
  }, 'read only');
}

/** A write() that keeps working after the request's cookies are out of reach, such as inside a stream. */
export async function writer() {
  const workspace = await signedIn();
  if (!workspace) throw new Error('Sign in to make changes.');
  return <T>(fn: (tx: Tx) => Promise<T>) => within(systemDb(), workspace, fn);
}

/** Runs `fn` in one transaction limited to the signed-in workspace. Doesn't check where the request came from: call requireWrite() first. */
export const write = async <T>(fn: (tx: Tx) => Promise<T>) => (await writer())(fn);

/** Whether to show making videos, automation and costs: the operator's own workspace, and the demo of it. Customers only publish. */
export const isStudio = cache(async () => await isDemo() || await read(async tx => !!(await tx<{ studio: boolean }[]>`select studio from workspaces`)[0]?.studio));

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
  when exists (select 1 from posts where id = any(v.postiz_post_ids) and state = 'published') then 'published' else v.status end`;

const videos = (tx: Tx, status = tx`v.status`) => tx`
  select v.id, coalesce(v.script->>'title', v.narration->>'title') as title, t.mistake as tip, n.name as niche, ${status} as status, v.stage, v.progress, v.stages,
    v.error, v.created_at, v.updated_at, v.rendered_at, v.duration_seconds, v.preview_url, v.postiz_post_ids
  from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id`;

const HEARTBEAT_MS = 20 * 60_000;
export const isOnline = (lastSeen: Date | null) => !!lastSeen && Date.now() - lastSeen.getTime() < HEARTBEAT_MS;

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
      tx<{ script: Script | null }[]>`select script from videos where id = ${id}`,
    ]);
    return row ? { ...row, script: extra.script } : null;
  });
}

export type PostVideo = { post: string; id: string; title: string; preview_url: string | null };
// Post id -> the generated video it came from.
export const postVideos = (ids: string[]) => read(async tx => new Map(
  (await tx<PostVideo[]>`
    select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url
    from videos v join tips t on t.id = v.tip_id, unnest(v.postiz_post_ids) p
    where p in ${tx(ids)}`).map(row => [row.post, row]),
));

export const alertSettings = () => read(tx => tx<AlertSettings[]>`select * from alert_settings`.then(rows => rows[0] ?? null));

export const health = () => read(async tx => {
  const started = performance.now();
  const [[counts], [beat]] = await Promise.all([
    tx<{ running: number; stalled: number; failed: number; rendered: number }[]>`
      select count(*) filter (where status = 'generating')::int as running,
        count(*) filter (where status = 'generating' and updated_at < now() -
          (case when stage = 'Queued' then interval '20 minutes' else interval '10 minutes' end))::int as stalled,
        count(*) filter (where status = 'failed' and updated_at > now() - interval '24 hours')::int as failed,
        count(*) filter (where rendered_at > now() - interval '24 hours')::int as rendered
      from videos`,
    tx<{ last_seen: Date }[]>`select last_seen from generator_health`,
  ]);
  return { ...counts, lastSeen: beat?.last_seen ?? null, latency: Math.round(performance.now() - started) };
});
