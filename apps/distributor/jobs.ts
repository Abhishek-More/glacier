import { createHash, timingSafeEqual } from 'node:crypto';
import { and, eq, lt, notExists, sql, type Db } from '@glacier/database';
import * as tables from '@glacier/database/schema';
import { nextDue, publishDue } from '@glacier/publisher';
import { remove } from '@glacier/storage';
import { maintainStorage } from './storage.ts';
import { alerts } from './comments/alerts.mjs';
import { syncAnalytics } from './analytics.mjs';
import { syncComments } from './comments/worker.mjs';
import { syncCosts } from './costs/sync.mjs';

const { publisher_health } = tables;
const RUN_MS = 270_000;
const digest = (value: string) => createHash('sha256').update(value).digest();

export async function heartbeat(db: Db) {
  await db.insert(publisher_health).values({}).onConflictDoUpdate({ target: publisher_health.singleton, set: { last_seen: sql`now()` } });
}

// A separate process cannot see the dashboard's cache invalidations.
async function publish(db: Db, ms: number) {
  await heartbeat(db);
  const next = await nextDue(db);
  return !next || next.getTime() > Date.now() ? { idle: true } : publishDue(db, ms);
}

/** The timer uses the same authenticated endpoints on either host. Only the dashboard supplies a cached tick. */
export async function runJob(request: Request, job: string, db: () => Db, tick = (ms: number): Promise<object> => publish(db(), ms)) {
  const JOBS: Record<string, () => Promise<object>> = {
    publish: () => tick(RUN_MS),
    async comments() {
      const { RESEND_API_KEY, TOKEN_KEY, OPENAI_API_KEY } = process.env, start = Date.now();
      // Email alerts need no connected accounts, so they go out even while comments are off, and first, so nothing delays them.
      if (RESEND_API_KEY) await alerts(db(), { until: start + 60_000 }).catch((error: Error) => console.error('Alert check failed', error.message));
      if (!TOKEN_KEY || !OPENAI_API_KEY) return { off: true };
      // From the start, so slow emails can't push a reply past maxDuration while it is being sent.
      return { ran: await syncComments(db(), start + 210_000) };
    },
    analytics: async () => ({ failed: await syncAnalytics(db()) }),
    async costs() {
      // The hourly tick also handles housekeeping, away from the publishing deadline.
      const [ok, maintained] = await Promise.all([syncCosts(db(), new Date()), maintain(db())]);
      return { ok: ok && maintained };
    },
  };
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'Set CRON_SECRET.' }, { status: 503 });
  if (!timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) {
    return Response.json({ error: 'Wrong secret.' }, { status: 401 });
  }
  if (!Object.hasOwn(JOBS, job)) return Response.json({ error: 'No such job.' }, { status: 404 });
  const start = Date.now();
  try {
    const result = await JOBS[job]();
    console.info(JSON.stringify({ job, ms: Date.now() - start, result }));
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    console.error(JSON.stringify({ job, ms: Date.now() - start, failed: true }));
    return Response.json({ error: 'Job failed.' }, { status: 500 });
  }
}

async function maintain(db: Db) {
  const results = await Promise.allSettled([
    maintainStorage(db), sweepLibrary(db), sweepSignIns(db),
  ]);
  const names = ['storage', 'library', 'sign-ins'];
  results.forEach((result, i) => {
    if (result.status === 'rejected') console.error('Maintenance failed', names[i]);
  });
  return results.every(result => result.status === 'fulfilled');
}

/** Clears what is over, which nothing else does. Apps that registered and were never allowed go after a day. */
async function sweepSignIns(db: Db) {
  const { sessionInBetter_auth: sessions, verificationInBetter_auth: checks, oauthRefreshTokenInBetter_auth: refresh, oauthClientInBetter_auth: clients, oauthConsentInBetter_auth: consents } = tables;
  const now = sql`now()`;
  await db.delete(sessions).where(lt(sessions.expiresAt, now));
  await db.delete(checks).where(lt(checks.expiresAt, now));
  await db.delete(refresh).where(lt(refresh.expiresAt, now));
  await db.delete(clients).where(and(lt(clients.createdAt, sql`now() - interval '1 day'`), notExists(db.select({ id: consents.id }).from(consents).where(eq(consents.clientId, clients.clientId)))));
}

/**
 * Deletes a library video's file two days after its last post went out. The video itself stays, with its script and thumbnail,
 * so one without a thumbnail is kept. The public demo plays some of them, so those are kept too.
 */
async function sweepLibrary(db: Db) {
  await removeAll(await db.execute<{ path: string }>(sql`
    with old as (select v.id, v.preview_url from videos v
      where v.preview_url is not null and v.thumbnail_url is not null and not exists (select from demo.clips c where c.preview_url = v.preview_url)
        and not exists (select from manual_uploads where path=v.preview_url)
        and exists (select from posts p where p.media_url = v.preview_url)
        and not exists (select from posts p where p.media_url = v.preview_url and (p.state <> 'published' or coalesce(p.published_at,p.updated_at) > now() - interval '2 days'))
      limit 20 for update of v skip locked)
    update videos v set preview_url = null, updated_at = now() from old where v.id = old.id returning old.preview_url as path`));
}

const removeAll = (files: { path: string }[]) =>
  Promise.all(files.map(({ path }) => remove(path).catch(error => console.error('Could not delete an old upload:', error.message))));
