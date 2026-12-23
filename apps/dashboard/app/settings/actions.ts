'use server';

import { revalidatePath } from 'next/cache';
import { ALERTS } from '../../lib/alerts';
import { ADMIN } from '../../lib/session';
import { requireWrite, writeDb } from '../../lib/studio';

export type Result = { ok: boolean; text: string } | null;

export async function changeAlerts(_: Result, form: FormData): Promise<Result> {
  let origin: string;
  try { origin = await requireWrite(); } catch (error) { return { ok: false, text: (error as Error).message }; }
  if (!ADMIN) return { ok: false, text: 'Set ADMIN_EMAIL on the dashboard first. Alerts go to that address.' };
  const test = form.get('intent') === 'test';
  const rules = Object.fromEntries(ALERTS.map(a => [a.key, form.get(a.key) === 'on']));
  const sql = writeDb();
  try {
    // A test saves the switches too, so what is on screen is what runs. Saving from a local copy keeps the public address.
    await sql`insert into alert_settings ${sql({ email: ADMIN, url: origin, ...rules, test_requested_at: test ? new Date() : null })}
      on conflict (singleton) do update set email = excluded.email, ${sql(rules)},
        url = case when excluded.url like 'https:%' then excluded.url else alert_settings.url end,
        test_requested_at = coalesce(excluded.test_requested_at, alert_settings.test_requested_at)`;
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save. Check the dashboard database permissions and migrations.' };
  }
  revalidatePath('/settings');
  return { ok: true, text: test ? 'Saved. The test email goes out with the next check, within 30 minutes.' : 'Alerts saved.' };
}
