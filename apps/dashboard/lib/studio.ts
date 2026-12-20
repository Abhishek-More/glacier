import 'server-only';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import postgres from 'postgres';
import { isOnline, read, type Beat, type Script } from './data';

export type Tip = { id: string; niche: string; mistake: string; fix: string };
export type Draft = {
  id: string; tip_id: string; niche: string; mistake: string; brief: string; created_at: Date; started_at: Date | null;
  error: string | null; narration: (Omit<Script, 'beats'> & { beats: Beat[] }) | null;
  video_id: string | null; video_status: string | null; video_stage: string | null; video_error: string | null; eligible: boolean;
};

export const STUDIO = '/pipelines/new';
const password = process.env.DASHBOARD_PASSWORD;
// One site-wide session, renamed from the old studio-only cookie, which now expires unused.
const SESSION = 'glacier-session';
const MAX_AGE = 12 * 3600;
// Secure follows the validated Origin, so Vercel (https) and local production QA on http://127.0.0.1 both work.
const cookie = (origin: string) => ({ httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/' } as const);

export function studioNeedsLogin() { return !!password; }

const signature = (value: string) => createHmac('sha256', password!).update(`session:${value}`).digest('hex');

export async function studioAccess(): Promise<'open' | 'locked' | 'disabled'> {
  if (!process.env.DATABASE_URL) return 'disabled';
  if (!password) {
    // Only the loopback-bound `pnpm dev` command opts in. Never trust Host alone on a deployment.
    if (process.env.NODE_ENV !== 'development' || process.env.GLACIER_LOCAL_STUDIO !== '1') return 'disabled';
    const host = (await headers()).get('host') ?? '';
    return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'open' : 'disabled';
  }
  const token = (await cookies()).get(SESSION)?.value ?? '';
  const parts = /^(\d+)\.([a-f0-9]{64})$/.exec(token);
  if (!parts || Number(parts[1]) <= Date.now()) return 'locked';
  return timingSafeEqual(Buffer.from(parts[2]), Buffer.from(signature(parts[1]))) ? 'open' : 'locked';
}

/**
 * Rejects cross-site requests, including to route handlers, which skip Next's server action check. Browsers send Origin on
 * every POST; its host must match the public host (x-forwarded-host on Vercel, Host locally), the same rule Next applies.
 * Returns the origin.
 */
async function sameOrigin() {
  const h = await headers();
  const origin = h.get('origin');
  const host = h.get('x-forwarded-host')?.split(',')[0].trim() || h.get('host');
  const site = h.get('sec-fetch-site');
  if (!origin || !host || URL.parse(origin)?.host !== host || (site && site !== 'same-origin')) {
    throw new Error('Cross-origin request rejected.');
  }
  return origin;
}

/** Call first in every server action and upload route. Throws unless this is a same-origin request with an open session. */
export async function requireWrite(): Promise<void> {
  await sameOrigin();
  if (await studioAccess() !== 'open') throw new Error('Unlock the dashboard to make changes.');
}

let pool: postgres.Sql | undefined;
/** Writable connection. Not an auth check: call requireWrite() first. */
export function writeDb(): postgres.Sql {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL');
  return pool ??= postgres(url, { max: 2, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} });
}

/** Starts a signed 12h session. Returns a message for the form, empty on success. */
export async function openSession(input: FormDataEntryValue | null): Promise<string> {
  let origin: string;
  try { origin = await sameOrigin(); } catch { return 'Reload the page and try again.'; }
  if (!password || !process.env.DATABASE_URL) return 'Studio access is not configured.';
  if (typeof input !== 'string') return 'Enter the password.';
  const digest = (text: string) => createHash('sha256').update(text).digest();
  // ponytail: no attempt limit; rely on a long DASHBOARD_PASSWORD. Add one if the dashboard gets targeted.
  if (!timingSafeEqual(digest(input), digest(password))) return 'Incorrect password.';
  const expires = String(Date.now() + MAX_AGE * 1000);
  (await cookies()).set(SESSION, `${expires}.${signature(expires)}`, { ...cookie(origin), maxAge: MAX_AGE });
  return '';
}

export async function closeSession() {
  const origin = await sameOrigin();
  (await cookies()).set(SESSION, '', { ...cookie(origin), maxAge: 0 });
}

/** On the Mac, start the studio worker directly instead of keeping Neon awake with a permanent listener. Throws if it can't start. */
export async function wakeStudio(): Promise<void> {
  if (process.env.GLACIER_LOCAL_STUDIO !== '1') return;
  // Distributor env carries the R2 credentials for preview uploads.
  const worker = spawn(process.execPath, ['--env-file-if-exists=../../.env', '--env-file-if-exists=../distributor/.env', 'index.ts', 'studio'], {
    cwd: '../pipeline', detached: true, stdio: ['ignore', 'inherit', 'inherit'],
  });
  await once(worker, 'spawn');
  worker.unref();
}

export async function studioData() {
  return read(async tx => {
    const [tips, drafts, [health]] = await Promise.all([
      tx<Tip[]>`select t.id, n.name as niche, t.mistake, t.fix from tips t join niches n on n.id = t.niche_id
        where n.status = 'active' and t.status = 'approved' order by n.name, t.mistake`,
      tx<Draft[]>`select r.id, r.tip_id, n.name as niche, t.mistake, r.brief, r.created_at, r.started_at, r.error, r.narration,
          r.video_id, v.status as video_status, v.stage as video_stage, v.error as video_error,
          n.status = 'active' and t.status = 'approved' as eligible
        from script_requests r join tips t on t.id = r.tip_id join niches n on n.id = t.niche_id
        left join videos v on v.id = r.video_id order by r.created_at desc`,
      tx<{last_seen: Date}[]>`select last_seen from generator_health`,
    ]);
    return { tips: [...tips], drafts: [...drafts], online: isOnline(health?.last_seen ?? null) };
  });
}
