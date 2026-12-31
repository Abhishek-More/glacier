import 'server-only';
import { eq, sql, type Tx } from '@glacier/database';
import { full, PLANS, type Limits, type Plan } from '@glacier/database/plans';
import { members, workspaces } from '@glacier/database/schema';
import { MAX_DAYS } from '../app/analytics/range';
import { isStudio, read } from './data';

/** What this transaction's workspace may use. The operator's own has no plan. */
export async function planIn(tx: Tx): Promise<Limits> {
  const [row] = await tx.select({ plan: workspaces.plan, studio: workspaces.studio }).from(workspaces);
  return PLANS[row.studio ? 'beta' : row.plan as Plan];
}

/** The same for whoever is asking. The demo shows everything. */
export const plan = async (): Promise<Limits> => await isStudio() ? PLANS.beta : read(planIn);

/** How much one member may upload. On beta that is the database's own default; on the others, people share all of the workspace's space. */
export const memberStorage = (limits: Limits) => limits === PLANS.beta ? null : limits.storage;

/** Moves a workspace to a plan, with its AI and storage. Needs systemDb(). Nothing they have goes away: over a limit, they only can't add more. */
export async function setPlan(tx: Tx, workspace: string, plan: Plan) {
  const limits = PLANS[plan];
  await tx.update(workspaces).set({ plan, ai_budget: limits.ai, storage_limit: limits.storage }).where(eq(workspaces.id, workspace));
  await tx.update(members).set({ storage_limit: memberStorage(limits) }).where(eq(members.workspace_id, workspace));
}

/** How many days back analytics may start. */
export const historyDays = async () => Math.min((await plan()).days, MAX_DAYS);

// Held until the transaction ends, so two requests can't both take the last place. New posts and brands elsewhere don't wait for it.
const lock = (tx: Tx) => tx.select({ id: workspaces.id }).from(workspaces).for('no key update');

/** Why this workspace can't have another brand, or ''. */
export async function brandLimit(tx: Tx) {
  const limits = await planIn(tx);
  if (limits.brands === Infinity) return '';
  await lock(tx);
  const [{ brands }] = await tx.execute<{ brands: number }>(sql`select count(*)::int as brands from niches`);
  return brands >= limits.brands ? full(limits, 'brands') : '';
}

// Posts sent together are one video, whatever channels it goes to. "Publish now" also queues, so what is due counts as gone.
const waiting = sql`(select count(distinct coalesce(request_id::text, id))::int from posts where state = 'queued' and publish_at > now() + interval '1 minute')`;

/**
 * Call before queueing posts, and what it returns after, for why there are now too many, or ''. Someone who is already over the
 * limit, after moving to a smaller plan, can still change what is scheduled.
 */
export async function scheduleLimit(tx: Tx): Promise<() => Promise<string>> {
  const limits = await planIn(tx);
  if (limits.scheduled === Infinity) return async () => '';
  await lock(tx);
  const scheduled = async () => (await tx.execute<{ n: number }>(sql`select ${waiting} as n`))[0].n;
  const before = await scheduled();
  return async () => await scheduled() > Math.max(limits.scheduled, before) ? full(limits, 'scheduled') : '';
}

const most = (limit: number) => limit === Infinity ? null : limit;

/** The plan and how much of it is used, where null means no limit. Null for the operator and the demo. */
export async function planUsage() {
  if (await isStudio()) return null;
  return read(async tx => {
    const limits = await planIn(tx);
    const [used] = await tx.execute<{ brands: number; scheduled: number; people: number; spent: number; ai: number; customer: boolean }>(sql`
      select (select count(*)::int from niches) as brands, ${waiting} as scheduled, (select count(*)::int from members) as people,
        coalesce((select usd from chat_spend where month = date_trunc('month', now())), 0)::float8 as spent, ai_budget::float8 as ai,
        stripe_customer is not null as customer from workspaces`);
    return {
      name: limits.name, usd_a_month: limits.price, stripe_customer: used.customer, brands: { used: used.brands, limit: most(limits.brands) }, scheduled_videos: { used: used.scheduled, limit: most(limits.scheduled) },
      people: { used: used.people, limit: most(limits.people) }, ai_usd_this_month: { used: used.spent, limit: used.ai },
      analytics_days: Math.min(limits.days, MAX_DAYS), ai_picks_automatic_replies: limits.sorts,
    };
  });
}
