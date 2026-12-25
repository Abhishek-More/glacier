import 'server-only';
import { nextDue, publishDue } from '@glacier/publisher';
import { cacheLife, cacheTag, revalidateTag } from 'next/cache';
import { writeDb } from './studio';

const DUE = 'posts-due';

// The timer asks every minute. Remembering the next due time answers most of those without waking the database, which would
// otherwise never sleep. Anything that queues or moves a post must expire DUE; writes from elsewhere show within 15 minutes.
async function due() {
  'use cache: remote';
  cacheLife({ stale: 60, revalidate: 900, expire: 86_400 });
  cacheTag(DUE);
  return (await nextDue(writeDb()))?.getTime() ?? null;
}

/** One tick of the timer. `ms` is how long it may take. */
export async function tick(ms: number) {
  const next = await due();
  if (next === null || next > Date.now()) return { idle: true };
  try {
    return await publishDue(writeDb(), ms);
  } finally {
    revalidateTag(DUE, { expire: 0 });
  }
}
