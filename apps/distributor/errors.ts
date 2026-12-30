import { createHash } from 'node:crypto';
import { reason, sql, type Db } from '@glacier/database';

// An error passes through more than one place that records it.
const recorded = new WeakSet<Error>();

/** Leaves out what can belong to a person: addresses, and anything long enough to be a key. */
const clean = (text: string) => text.replace(/[^\s@"'<(]+@[^\s@"'>)]+/g, '[email]').replace(/\?[^\s"')]+/g, '').replace(/[\w-]{32,}/g, '[id]');

/**
 * Keeps an error in app_errors, where the same problem adds to one row, and emails ADMIN_EMAIL about a new one, or one that is
 * back after a quiet week. Never throws.
 */
export async function recordError(open: () => Db, place: string, error: unknown) {
  if (!(error instanceof Error) || recorded.has(error)) return;
  recorded.add(error);
  const message = clean(reason(error)).slice(0, 500);
  // The first lines of a stack repeat the message, with the query Drizzle puts in it.
  const stack = (error.stack ?? '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 12).join('\n');
  const id = createHash('sha256').update(JSON.stringify([place, error.name, message.replace(/\d+/g, '0')])).digest('hex').slice(0, 16);
  const release = process.env.VERCEL_GIT_COMMIT_SHA ?? '';
  try {
    const db = open();
    const [{ notify }] = await db.execute<{ notify: boolean }>(sql`with before as (select last_seen from app_errors where id = ${id})
      insert into app_errors as e (id, place, message, stack, release) values (${id}, ${place}, ${message}, ${stack}, ${release})
      on conflict (id) do update set count = e.count + 1, last_seen = now(), message = excluded.message, stack = excluded.stack, release = excluded.release
      returning coalesce((select last_seen from before) < now() - interval '7 days', true) as notify`);
    if (notify) await email(db, id, place, message);
  } catch (problem) {
    // Not console.error, which the dashboard sends here.
    console.warn('Could not record an error:', reason(problem));
  }
}

async function email(db: Db, id: string, place: string, message: string) {
  const { RESEND_API_KEY, ADMIN_EMAIL, ALERT_FROM } = process.env;
  if (!RESEND_API_KEY || !ADMIN_EMAIL) return;
  // When everything breaks at once, five emails an hour say enough.
  const claimed = await db.execute(sql`update app_errors set emailed_at = now() where id = ${id}
    and (select count(*) from app_errors where emailed_at > now() - interval '1 hour') < 5 returning id`);
  if (!claimed.length) return;
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: ALERT_FROM || 'Glacier <onboarding@resend.dev>', to: ADMIN_EMAIL, subject: `Glacier error in ${place}`, text: `${message}\n\nThe table app_errors has the details under ${id}.` }),
  });
  if (!response.ok) throw new Error(`Resend failed (${response.status})`);
}
