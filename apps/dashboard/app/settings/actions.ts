'use server';

import { revokeYouTube } from '@glacier/accounts';
import { and, eq, inArray, isNull, ne, reason, refusal, sql } from '@glacier/database';
import { full, PLANS, type Plan } from '@glacier/database/plans';
import { accounts, alert_settings, members, posts, workspaces } from '@glacier/database/schema';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { ALERTS } from '../../lib/alerts';
import { billingOn, checkout, forgetCustomer, portalFor } from '../../lib/billing';
import { moveZone } from '../../lib/brands';
import { owner, write } from '../../lib/data';
import { systemDb } from '../../lib/db';
import { zoneLabel } from '../../lib/format';
import { managesPeople } from '../../lib/people';
import { planIn } from '../../lib/plan';
import { memberStorage, setPlan } from '../../lib/set-plan';
import { expireDue } from '../../lib/queue';
import { ADMIN } from '../../lib/auth';
import { session } from '../../lib/session';
import { requireWrite } from '../../lib/studio';
import { knownZone } from '../../lib/zone';

export type Result = { ok: boolean; text: string } | null;

export async function changeAlerts(_: Result, form: FormData): Promise<Result> {
  let origin: string;
  try { origin = await requireWrite('owner'); } catch (error) { return { ok: false, text: reason(error) }; }
  const test = form.get('intent') === 'test';
  const rules = Object.fromEntries(ALERTS.map(a => [a.key, form.get(a.key) === 'on'])) as Record<(typeof ALERTS)[number]['key'], boolean>;
  try {
    const email = await owner();
    if (!email) return { ok: false, text: 'Set ADMIN_EMAIL on the dashboard first. Alerts go to that address.' };
    // A test saves the switches too, so what is on screen is what runs. Saving from a local copy keeps the public address.
    await write(async tx => tx.insert(alert_settings).values({ email, url: origin, ...rules, test_requested_at: test ? new Date() : null }).onConflictDoUpdate({
      target: alert_settings.workspace_id,
      set: {
        email: sql`excluded.email`, ...rules,
        url: sql`case when excluded.url like 'https:%' then excluded.url else ${alert_settings.url} end`,
        test_requested_at: sql`coalesce(excluded.test_requested_at, ${alert_settings.test_requested_at})`,
      },
    }));
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save. Check the dashboard database permissions and migrations.' };
  }
  revalidatePath('/settings');
  return { ok: true, text: test ? 'Saved. The test email goes out with the next check, within 30 minutes.' : 'Alerts saved.' };
}

/** Changes the workspace's time zone. Brands keep their usual posting times; posts already scheduled keep their moment. */
export async function changeZone(name: string): Promise<Result> {
  try { await requireWrite('owner'); } catch (error) { return { ok: false, text: reason(error) }; }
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
const taken = (error: unknown) => refusal(error)?.constraint_name === 'members_email_key';

/** Lets a Google account into this workspace. */
export async function addTeammate(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite('owner'); } catch (error) { return { ok: false, text: reason(error) }; }
  const { data: email } = Email.safeParse(form.get('email')), { data: role } = TeamRole.safeParse(form.get('role'));
  if (!email) return { ok: false, text: 'Enter an email address.' };
  if (!role) return { ok: false, text: 'Choose a role.' };
  const elsewhere = { ok: false, text: `${email} already belongs to another workspace. Ask them for a different Google account.` };
  try {
    const problem = await write(async tx => {
      // Locked, so two invites at once can't both take the last place.
      await tx.select({ id: workspaces.id }).from(workspaces).for('update');
      const team = await tx.select({ email: members.email }).from(members);
      if (team.some(m => m.email === email)) return { ok: false, text: `${email} is already on your team.` };
      const limits = await planIn(tx);
      if (team.length >= limits.people) return { ok: false, text: full(limits, 'people') };
      // Before the operator's first sign-in their address isn't in the table yet, and taking it would lock them out.
      if (email === ADMIN) return elsewhere;
      await tx.insert(members).values({ email, role, storage_limit: memberStorage(limits) });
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
  try { await requireWrite('owner'); } catch (error) { return reason(error); }
  const { data: id } = z.uuid().safeParse(member), { data: role } = TeamRole.safeParse(wanted);
  if (!id || !role) return 'Reload the page and try again.';
  try {
    const { count } = await write(async tx => tx.update(members).set({ role }).where(eq(members.id, id)));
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
  try { await requireWrite(id && id === (await session())?.member ? 'viewer' : 'owner'); } catch (error) { return reason(error); }
  if (!id) return 'Reload the page and try again.';
  try {
    const { count } = await write(async tx => tx.delete(members).where(eq(members.id, id)));
    if (!count) return 'This person was already removed.';
  } catch (error) {
    console.error(error);
    return 'Could not remove them. Nothing was changed. Try again.';
  }
  revalidatePath('/settings');
  return '';
}

/** The page of Stripe's to go to, or a problem to show. */
export type Payment = { url: string } | { problem: string };

/** Finds a page of Stripe's for the owner of this workspace. */
async function toStripe(open: (workspace: string, origin: string) => Promise<string | null>): Promise<Payment> {
  let origin: string;
  try { origin = await requireWrite('owner'); } catch (error) { return { problem: reason(error) }; }
  if (!billingOn()) return { problem: 'Plans can’t be bought on this Glacier.' };
  try {
    const url = await open((await session())!.workspace, origin);
    return url ? { url } : { problem: 'There is nothing to pay for on your plan.' };
  } catch (error) {
    console.error('Opening Stripe', error);
    return { problem: 'Stripe could not be opened. Nothing was charged. Try again.' };
  }
}

/** Starts paying for a plan. It only changes once Stripe says it is paid. */
export async function subscribe(wanted: 'creator' | 'team'): Promise<Payment> {
  const { data: plan } = z.enum(['creator', 'team']).safeParse(wanted);
  return toStripe(async (workspace, origin) => plan ? checkout(workspace, plan, origin) : null);
}

/** Where a customer changes or cancels their plan, their card and their invoices. */
export async function manageBilling(): Promise<Payment> {
  return toStripe(portalFor);
}

/** The actions below reach other workspaces, so they are the operator's alone. Returns a problem to show, or ''. */
async function notOperator() {
  try { await requireWrite('owner'); } catch (error) { return reason(error); }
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
    const [added] = await systemDb().transaction(async tx => {
      // An invite they never took up must not keep them from a workspace of their own.
      await tx.delete(members).where(and(eq(members.email, email), ne(members.role, 'owner'), isNull(members.joined_at)));
      return tx.insert(workspaces).values({ name: email, email }).onConflictDoNothing({ target: workspaces.email }).returning({ id: workspaces.id });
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
  try {
    const found = await systemDb().transaction(async tx => {
      const [customer] = await tx.select({ stripe: workspaces.stripe_customer }).from(workspaces).where(and(eq(workspaces.id, id), eq(workspaces.studio, false))).for('update');
      if (!customer) return null;
      // Locked, so the publisher can't start one of these while they are deleted.
      const waiting = await tx.select({ state: posts.state }).from(posts).where(and(eq(posts.workspace_id, id), inArray(posts.state, ['queued', 'publishing']))).for('update');
      if (waiting.some(p => p.state === 'publishing')) return 'busy';
      const channels = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.workspace_id, id), isNull(accounts.disconnected_at)));
      for (const channel of channels) await revokeYouTube(tx, channel.id);
      // First, so nobody keeps paying for a workspace that is gone.
      if (customer.stripe) await forgetCustomer(customer.stripe);
      // The cleanup queue survives the cascade. Remove retained stills with the workspace too.
      await tx.delete(workspaces).where(eq(workspaces.id, id));
      await tx.execute(sql`update storage_cleanup set due=now() where workspace_id=${id}`);
      return true;
    });
    if (!found) return 'This person was already removed.';
    if (found === 'busy') return 'One of their posts is going out right now. Try again in a few minutes.';
  } catch (error) {
    console.error(error);
    return 'Could not remove them. Nothing was changed. Try again.';
  }
  expireDue();
  revalidatePath('/settings');
  return '';
}

/** Moves a customer to another plan; see setPlan(). Returns a problem to show, or ''. */
export async function changePlan(workspace: string, wanted: string): Promise<string> {
  const refused = await notOperator();
  if (refused) return refused;
  const { data: id } = z.uuid().safeParse(workspace), { data: plan } = z.enum(Object.keys(PLANS) as Plan[]).safeParse(wanted);
  if (!id || !plan) return 'Reload the page and try again.';
  try {
    const problem = await systemDb().transaction(async tx => {
      const [customer] = await tx.select({ subscription: workspaces.stripe_subscription }).from(workspaces)
        .where(and(eq(workspaces.id, id), eq(workspaces.studio, false))).for('update');
      if (!customer) return 'This person was already removed.';
      if (customer.subscription) return 'They pay for their plan, so only they can change it.';
      await setPlan(tx, id, plan);
      return '';
    });
    if (problem) return problem;
  } catch (error) {
    console.error('Changing a plan', error);
    return 'Could not change the plan. Try again.';
  }
  revalidatePath('/settings');
  return '';
}

/** Operator only. Limits are expressed as decimal MB, stored as integer bytes. */
export async function changeStorage(_: Result, form: FormData): Promise<Result> {
  const refused = await notOperator();
  if (refused) return { ok: false, text: refused };
  const scope = form.get('scope'), id = form.get('id'), raw = form.get('limit');
  if (typeof raw !== 'string' || !/^\d{1,7}(\.\d{1,6})?$/.test(raw) || typeof id !== 'string' ||
      (scope === 'global' ? id !== 'all' : !z.uuid().safeParse(id).success)) {
    return { ok: false, text: 'Enter a nonnegative amount in MB.' };
  }
  const bytes = Math.round(Number(raw) * 1e6);
  if (bytes > (scope === 'global' ? 9e9 : 1e12)) return { ok: false, text: 'That limit is too high.' };
  const changed = await systemDb().transaction(async tx => {
    await tx.execute(sql`select singleton from storage_policy for update`);
    if (scope === 'global') return tx.execute(sql`update storage_policy set capacity=${bytes} returning singleton`);
    if (scope === 'workspace') return tx.update(workspaces).set({ storage_limit: bytes }).where(eq(workspaces.id, id)).returning({ id: workspaces.id });
    if (scope === 'member') return tx.update(members).set({ storage_limit: bytes }).where(eq(members.id, id)).returning({ id: members.id });
    return null;
  });
  if (!changed?.length) return { ok: false, text: 'Reload the page and try again.' };
  revalidatePath('/settings');
  return { ok: true, text: 'Limit saved.' };
}
