'use server';

import { remove } from '@glacier/storage';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ALERTS } from '../../lib/alerts';
import { owner, write } from '../../lib/data';
import { systemDb } from '../../lib/db';
import { managesPeople } from '../../lib/people';
import { expireDue } from '../../lib/queue';
import { ADMIN } from '../../lib/session';
import { requireWrite } from '../../lib/studio';

export type Result = { ok: boolean; text: string } | null;

export async function changeAlerts(_: Result, form: FormData): Promise<Result> {
  let origin: string;
  try { origin = await requireWrite(); } catch (error) { return { ok: false, text: (error as Error).message }; }
  const test = form.get('intent') === 'test';
  const rules = Object.fromEntries(ALERTS.map(a => [a.key, form.get(a.key) === 'on']));
  try {
    const email = await owner();
    if (!email) return { ok: false, text: 'Set ADMIN_EMAIL on the dashboard first. Alerts go to that address.' };
    // A test saves the switches too, so what is on screen is what runs. Saving from a local copy keeps the public address.
    await write(tx => tx`insert into alert_settings ${tx({ email, url: origin, ...rules, test_requested_at: test ? new Date() : null })}
      on conflict (workspace_id) do update set email = excluded.email, ${tx(rules)},
        url = case when excluded.url like 'https:%' then excluded.url else alert_settings.url end,
        test_requested_at = coalesce(excluded.test_requested_at, alert_settings.test_requested_at)`);
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save. Check the dashboard database permissions and migrations.' };
  }
  revalidatePath('/settings');
  return { ok: true, text: test ? 'Saved. The test email goes out with the next check, within 30 minutes.' : 'Alerts saved.' };
}

/** The two actions below reach other workspaces, so they are the operator's alone. Returns a problem to show, or ''. */
async function notOperator() {
  try { await requireWrite(); } catch (error) { return (error as Error).message; }
  return await managesPeople() ? '' : 'Only the owner of this Glacier can do that.';
}

/** Makes an empty workspace that this Google account can sign in to. */
export async function invite(_: Result, form: FormData): Promise<Result> {
  const refused = await notOperator();
  if (refused) return { ok: false, text: refused };
  const { data: email } = z.string().trim().toLowerCase().pipe(z.email().max(254)).safeParse(form.get('email'));
  if (!email) return { ok: false, text: 'Enter an email address.' };
  if (email === ADMIN) return { ok: false, text: 'That’s your own account.' };
  try {
    const [added] = await systemDb()`insert into workspaces (name, email) values (${email}, ${email}) on conflict (email) do nothing returning id`;
    if (!added) return { ok: false, text: `${email} is already invited.` };
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save the invite. Try again.' };
  }
  revalidatePath('/settings');
  return { ok: true, text: `${email} can sign in now. Send them the address below.` };
}

/** Deletes a customer's workspace with everything in it, uploaded videos included. */
export async function removePerson(_: string, form: FormData): Promise<string> {
  const refused = await notOperator();
  if (refused) return refused;
  const id = form.get('id');
  if (typeof id !== 'string' || !z.uuid().safeParse(id).success) return 'Reload the page and try again.';
  if (form.get('confirm') !== 'on') return 'Confirm that this deletes everything.';
  let files: { path: string }[];
  try {
    const found = await systemDb().begin(async tx => {
      const [customer] = await tx`select 1 from workspaces where id = ${id} and not studio for update`;
      if (!customer) return null;
      // Locked, so the publisher can't start one of these while they are deleted.
      const waiting = await tx<{ state: string }[]>`select state from posts where workspace_id = ${id} and state in ('queued', 'publishing') for update`;
      if (waiting.some(p => p.state === 'publishing')) return 'busy';
      const uploads = await tx<{ path: string }[]>`select path from manual_uploads where workspace_id = ${id}`;
      await tx`delete from workspaces where id = ${id}`;
      return uploads;
    });
    if (!found) return 'This person was already removed.';
    if (found === 'busy') return 'One of their posts is going out right now. Try again in a few minutes.';
    files = found;
  } catch (error) {
    console.error(error);
    return 'Could not remove them. Nothing was changed. Try again.';
  }
  expireDue();
  await Promise.all(files.map(({ path }) => remove(path).catch(error => console.error('Could not delete an upload:', error.message))));
  revalidatePath('/settings');
  return '';
}
