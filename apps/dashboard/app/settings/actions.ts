'use server';

import { remove } from '@glacier/storage';
import { revalidatePath } from 'next/cache';
import postgres from 'postgres';
import { z } from 'zod';
import { ALERTS } from '../../lib/alerts';
import { moveZone } from '../../lib/brands';
import { owner, write } from '../../lib/data';
import { systemDb } from '../../lib/db';
import { zoneLabel } from '../../lib/format';
import { managesPeople } from '../../lib/people';
import { expireDue } from '../../lib/queue';
import { ADMIN, session } from '../../lib/session';
import { requireWrite } from '../../lib/studio';
import { knownZone } from '../../lib/zone';

export type Result = { ok: boolean; text: string } | null;

export async function changeAlerts(_: Result, form: FormData): Promise<Result> {
  let origin: string;
  try { origin = await requireWrite('owner'); } catch (error) { return { ok: false, text: (error as Error).message }; }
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

/** Changes the workspace's time zone. Brands keep their usual posting times; posts already scheduled keep their moment. */
export async function changeZone(name: string): Promise<Result> {
  try { await requireWrite('owner'); } catch (error) { return { ok: false, text: (error as Error).message }; }
  const zone = knownZone(name);
  if (!zone) return { ok: false, text: 'Choose a time zone from the list.' };
  try {
    await write(tx => moveZone(tx, zone));
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save the time zone. Nothing was changed. Try again.' };
  }
  revalidatePath('/', 'layout');
  return { ok: true, text: `Glacier now uses ${zoneLabel(zone)}.` };
}

const Email = z.string().trim().toLowerCase().pipe(z.email().max(254));
// The owner's role never changes here. The database refuses it too; see 046_teams.sql.
const TeamRole = z.enum(['editor', 'contributor', 'viewer']);
const TEAM = 50;
const taken = (error: unknown) => error instanceof postgres.PostgresError && error.constraint_name === 'members_email_key';

/** Lets a Google account into this workspace. */
export async function addTeammate(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite('owner'); } catch (error) { return { ok: false, text: (error as Error).message }; }
  const { data: email } = Email.safeParse(form.get('email')), { data: role } = TeamRole.safeParse(form.get('role'));
  if (!email) return { ok: false, text: 'Enter an email address.' };
  if (!role) return { ok: false, text: 'Choose a role.' };
  const elsewhere = { ok: false, text: `${email} already belongs to another workspace. Ask them for a different Google account.` };
  try {
    const problem = await write(async tx => {
      // Locked, so two invites at once can't both take the last place.
      await tx`select 1 from workspaces for update`;
      const members = await tx<{ email: string }[]>`select email from members`;
      if (members.some(m => m.email === email)) return { ok: false, text: `${email} is already on your team.` };
      if (members.length >= TEAM) return { ok: false, text: `A team can have up to ${TEAM} people. Remove someone first.` };
      // Before the operator's first sign-in their address isn't in the table yet, and taking it would lock them out.
      if (email === ADMIN) return elsewhere;
      await tx`insert into members (email, role) values (${email}, ${role})`;
      return null;
    });
    if (problem) return problem;
  } catch (error) {
    if (taken(error)) return elsewhere;
    console.error(error);
    return { ok: false, text: 'Could not save the invite. Try again.' };
  }
  revalidatePath('/settings');
  return { ok: true, text: `${email} can sign in now. Send them the address below.` };
}

/** Counts from their next click. Returns a problem to show, or ''. */
export async function changeRole(member: string, wanted: string): Promise<string> {
  try { await requireWrite('owner'); } catch (error) { return (error as Error).message; }
  const { data: id } = z.uuid().safeParse(member), { data: role } = TeamRole.safeParse(wanted);
  if (!id || !role) return 'Reload the page and try again.';
  try {
    const { count } = await write(tx => tx`update members set role = ${role} where id = ${id}`);
    if (!count) return 'This person is no longer on your team.';
  } catch (error) {
    console.error(error);
    return 'Could not change the role. Try again.';
  }
  revalidatePath('/settings');
  return '';
}

/** Ends someone's access at once, their AI apps' too. Their chats go with them; their posts stay. Everyone but the owner can remove themselves. Returns a problem to show, or ''. */
export async function removeTeammate(_: string, form: FormData): Promise<string> {
  const { data: id } = z.uuid().safeParse(form.get('id'));
  try { await requireWrite(id && id === (await session())?.member ? 'viewer' : 'owner'); } catch (error) { return (error as Error).message; }
  if (!id) return 'Reload the page and try again.';
  try {
    const { count } = await write(tx => tx`delete from members where id = ${id}`);
    if (!count) return 'This person was already removed.';
  } catch (error) {
    console.error(error);
    return 'Could not remove them. Nothing was changed. Try again.';
  }
  revalidatePath('/settings');
  return '';
}

/** The two actions below reach other workspaces, so they are the operator's alone. Returns a problem to show, or ''. */
async function notOperator() {
  try { await requireWrite('owner'); } catch (error) { return (error as Error).message; }
  return await managesPeople() ? '' : 'Only the owner of this Glacier can do that.';
}

/** Makes an empty workspace that this Google account can sign in to. */
export async function invite(_: Result, form: FormData): Promise<Result> {
  const refused = await notOperator();
  if (refused) return { ok: false, text: refused };
  const { data: email } = Email.safeParse(form.get('email'));
  if (!email) return { ok: false, text: 'Enter an email address.' };
  if (email === ADMIN) return { ok: false, text: 'That’s your own account.' };
  try {
    const [added] = await systemDb().begin(async tx => {
      // An invite they never took up must not keep them from a workspace of their own.
      await tx`delete from members where email = ${email} and role <> 'owner' and joined_at is null`;
      return tx`insert into workspaces (name, email) values (${email}, ${email}) on conflict (email) do nothing returning id`;
    });
    if (!added) return { ok: false, text: `${email} is already invited.` };
  } catch (error) {
    if (taken(error)) return { ok: false, text: `${email} is already on someone’s team. They have to be removed from it first.` };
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
      const uploads = await tx<{ path: string }[]>`select file.path from manual_uploads u cross join lateral (values (u.path), (u.still_url)) file(path)
        where u.workspace_id = ${id} and file.path is not null`;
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
