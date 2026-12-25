'use server';

import type postgres from 'postgres';
import { z } from 'zod';
import { write } from '../../lib/data';
import { platform } from '../../lib/format';
import { LEAD_MS, postProblem, same, type Operation } from '../../lib/post-rules';
import { postRows, toPost } from '../../lib/posts';
import { expireDue, syncVideo } from '../../lib/queue';
import { requireWrite } from '../../lib/studio';

type Result = { ok: boolean; message: string };

const iso = z.iso.datetime({ offset: true });
const Input = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  date: iso,
  operation: z.enum(['publish', 'schedule', 'draft', 'cancel', 'retry', 'restart']),
  at: iso.optional(),
});

const LABEL: Record<Operation, string> = {
  draft: 'Moved to draft', schedule: 'Scheduled', publish: 'Publishing now', cancel: 'Cancelled', retry: 'Retrying', restart: 'Starting over',
};

const fail = (message: string): Result => ({ ok: false, message });

function apply(tx: postgres.TransactionSql, id: string, operation: Operation, at: Date) {
  switch (operation) {
    case 'cancel': return tx`delete from posts where id = ${id}`;
    case 'draft': return tx`update posts set state = 'draft', updated_at = now() where id = ${id}`;
    // The saved upload stays, so the publisher asks the platform about it before sending anything. Only starting over drops it.
    default: return tx`update posts set state = 'queued', publish_at = ${at}, attempts = 0, next_at = null, error = null, updated_at = now()
      ${operation === 'restart' ? tx`, upload = null, upload_started_at = null` : tx``} where id = ${id}`;
  }
}

/** Changes one post. `date` is the time the page showed; `at` (schedule only) is the new UTC time. */
export async function changePost(input: { id: string; date: string; operation: Operation; at?: string }): Promise<Result> {
  try {
    await requireWrite();
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Sign in to make changes.');
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return fail('Choose a valid post and time.');
  const { id, date, operation, at } = parsed.data;
  if (at && operation !== 'schedule') return fail('Only scheduling takes a new time.');
  if (at && !(Date.parse(at) >= Date.now() + LEAD_MS && Date.parse(at) <= Date.now() + 365 * 86_400_000)) {
    return fail('Pick a time at least 2 minutes ahead and within a year.');
  }

  let result: Result;
  try {
    result = await write(async (tx): Promise<Result> => {
      // Locked against the publisher: it skips a post being changed, and a post it already took shows as publishing here.
      const [row] = await tx<(Parameters<typeof toPost>[0] & { video: string | null })[]>`
        select p.*, q.video_id as video from (${postRows(tx)}) p join posts q using (id) where id = ${id} for update of q`;
      if (!row) return fail('This post no longer exists. Refresh to see what changed.');
      const { video, ...rest } = row;
      const post = toPost(rest);
      if (!same(post.publishDate, date)) return fail('This post changed since the page loaded. Refresh and try again.');
      const why = postProblem(operation, post, at);
      if (why) return fail(why);
      await apply(tx, id, operation, operation === 'schedule' ? new Date(at ?? post.publishDate) : new Date());
      if (video) await syncVideo(tx, video, `${LABEL[operation]} \u00b7 ${post.integration.name} on ${platform(post.integration.providerIdentifier).name}`);
      return { ok: true, message: operation === 'cancel' ? 'Post cancelled.' : 'Post updated.' };
    });
  } catch (error) {
    console.error(error);
    return fail('Could not save the change. Refresh and check this post before trying again.');
  }
  if (result.ok) expireDue();
  return result;
}
