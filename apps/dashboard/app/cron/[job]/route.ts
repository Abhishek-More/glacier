import { createHash, timingSafeEqual } from 'node:crypto';
import { alerts } from '@glacier/distributor/alerts';
import { syncAnalytics } from '@glacier/distributor/analytics';
import { syncComments } from '@glacier/distributor/comments';
import { syncCosts } from '@glacier/distributor/costs';
import { systemDb } from '../../../lib/db';
import { tick } from '../../../lib/queue';

// The longest a Vercel Hobby function may run. The rest is for saving results; unfinished work carries on next time.
export const maxDuration = 300;
const RUN_MS = 270_000;

/** The background work. apps/timer decides when each one runs. */
const JOBS: Record<string, () => Promise<object>> = {
  publish: () => tick(RUN_MS),
  async comments() {
    const { RESEND_API_KEY, TOKEN_KEY, OPENAI_API_KEY } = process.env, start = Date.now();
    // Email alerts need no connected accounts, so they go out even while comments are off, and first, so nothing delays them.
    if (RESEND_API_KEY) await alerts(systemDb(), { until: start + 60_000 }).catch((error: Error) => console.error('Alert check failed', error.message));
    if (!TOKEN_KEY || !OPENAI_API_KEY) return { off: true };
    // From the start, so slow emails can't push a reply past maxDuration while it is being sent.
    return { ran: await syncComments(systemDb(), start + 210_000) };
  },
  analytics: async () => ({ failed: await syncAnalytics(systemDb()) }),
  costs: async () => ({ ok: await syncCosts(systemDb(), new Date()) }),
};

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Called by the timer, or by Vercel Cron, which sends the same header on GET. */
export async function GET(request: Request, { params }: RouteContext<'/cron/[job]'>) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'Set CRON_SECRET.' }, { status: 503 });
  if (!timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) {
    return Response.json({ error: 'Wrong secret.' }, { status: 401 });
  }
  const { job } = await params;
  if (!Object.hasOwn(JOBS, job)) return Response.json({ error: 'No such job.' }, { status: 404 });
  return Response.json(await JOBS[job](), { headers: { 'Cache-Control': 'no-store' } });
}
