import { createHash, timingSafeEqual } from 'node:crypto';
import { tick } from '../../../lib/queue';

// The longest a Vercel Hobby function may run. The rest is for saving results; unfinished uploads carry on next time.
export const maxDuration = 300;
const RUN_MS = 270_000;

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Called every minute by the timer, or by Vercel Cron, which sends the same header on GET. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return Response.json({ error: 'Set CRON_SECRET.' }, { status: 503 });
  if (!timingSafeEqual(digest(request.headers.get('authorization') ?? ''), digest(`Bearer ${secret}`))) {
    return Response.json({ error: 'Wrong secret.' }, { status: 401 });
  }
  return Response.json(await tick(RUN_MS), { headers: { 'Cache-Control': 'no-store' } });
}
