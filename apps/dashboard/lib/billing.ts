import 'server-only';
import { eq, type SQL } from '@glacier/database';
import { PLANS, type Plan } from '@glacier/database/plans';
import { workspaces } from '@glacier/database/schema';
import Stripe from 'stripe';
import { HOSTED } from './auth';
import { systemDb } from './db';
import { setPlan } from './plan';

/** The plans someone can pay for, the largest first. In Stripe, each has a price with the lookup key glacier_<plan> and that plan in its metadata. */
const PAID = ['team', 'creator'] as const satisfies Plan[];
export type PaidPlan = (typeof PAID)[number];
const isPaid = (plan: unknown): plan is PaidPlan => PAID.some(paid => paid === plan);

/** Whether people can pay here. Never on the service itself with a test key, because anyone could then pay with a test card. */
export function billingOn() {
  const { STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: secret } = process.env;
  return !!key && !!secret && !(HOSTED && key.includes('_test_'));
}

const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!, { httpClient: Stripe.createFetchHttpClient(), timeout: 20_000 });

/** What someone on Free can move to. Empty where nobody can pay. */
export const forSale = () => billingOn() ? PAID.toReversed().map(plan => {
  const { name, price, brands, people, ai, storage } = PLANS[plan];
  return { plan, name, usd_a_month: price, includes: [`${brands} brands`, ...people > 1 ? [`${people} people`] : [], 'no limit on scheduled videos',
    'automatic replies picked by AI', '2 years of analytics', `$${ai} of AI a month`, `${storage / 1e9} GB of storage`].join(', ') };
}) : [];

/** The subscription that pays for this customer's plan, or null. While Stripe still retries a failed payment, it counts. */
async function subscriptionOf(customer: string) {
  const { data } = await stripe().subscriptions.list({ customer, limit: 100 });
  const live = data.filter(s => ['active', 'trialing', 'past_due'].includes(s.status)).map(({ id, items }) => {
    const plan = items.data[0]?.price.metadata.plan;
    // Throwing keeps the plan they have. Taking it away over a price someone forgot to label would be worse.
    if (!isPaid(plan)) throw new Error(`The price of subscription ${id} has no plan in its metadata.`);
    return { id, plan };
  });
  return live.sort((a, b) => PAID.indexOf(a.plan) - PAID.indexOf(b.plan))[0] ?? null;
}

/**
 * Gives a workspace the plan it pays for at this moment. Always asks Stripe, so it doesn't matter in what order or how often
 * events arrive. The row stays locked meanwhile, or an older answer could overwrite a newer one.
 */
const sync = (which: SQL) => systemDb().transaction(async tx => {
  const [row] = await tx.select({ id: workspaces.id, plan: workspaces.plan, customer: workspaces.stripe_customer, subscription: workspaces.stripe_subscription })
    .from(workspaces).where(which).for('no key update');
  if (!row?.customer) return;
  const paid = await subscriptionOf(row.customer);
  // They only looked at checkout.
  if (!paid && !row.subscription) return;
  const plan = paid?.plan ?? 'free';
  await tx.update(workspaces).set({ stripe_subscription: paid?.id ?? null }).where(eq(workspaces.id, row.id));
  // Stripe also reports every renewal, which must not reset limits the operator changed.
  if (plan !== row.plan) await setPlan(tx, row.id, plan);
});
export const syncWorkspace = (id: string) => sync(eq(workspaces.id, id));

/** Handles what Stripe sent to /billing/webhook. False when it isn't from Stripe. */
export async function receive(body: string, signature: string) {
  let event: Stripe.Event;
  try {
    event = await stripe().webhooks.constructEventAsync(body, signature, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch {
    return false;
  }
  switch (event.type) {
    case 'checkout.session.completed': case 'customer.subscription.created': case 'customer.subscription.updated': case 'customer.subscription.deleted': {
      const { customer } = event.data.object;
      if (customer) await sync(eq(workspaces.stripe_customer, typeof customer === 'string' ? customer : customer.id));
    }
  }
  return true;
}

const portal = async (customer: string, origin: string) => (await stripe().billingPortal.sessions.create({ customer, return_url: `${origin}/billing/return` })).url;

/** Stripe's page where a customer changes or cancels their plan, or null if this workspace never was one. */
export async function portalFor(workspace: string, origin: string) {
  const [row] = await systemDb().select({ customer: workspaces.stripe_customer }).from(workspaces).where(eq(workspaces.id, workspace));
  return row?.customer ? portal(row.customer, origin) : null;
}

/** Stripe's page to pay for a plan. Whoever pays already gets the portal, so nobody ends up with two subscriptions. */
export const checkout = (workspace: string, plan: PaidPlan, origin: string): Promise<string | null> => systemDb().transaction(async tx => {
  const [row] = await tx.select({ plan: workspaces.plan, studio: workspaces.studio, email: workspaces.email, customer: workspaces.stripe_customer })
    .from(workspaces).where(eq(workspaces.id, workspace)).for('no key update');
  // Beta includes more than what they would pay for.
  if (!row || row.studio || row.plan === 'beta') return null;
  const api = stripe();
  let { customer } = row;
  if (customer) {
    if (await subscriptionOf(customer)) return portal(customer, origin);
    // One left open in another tab could still be paid.
    for (const { id } of (await api.checkout.sessions.list({ customer, status: 'open' })).data) await api.checkout.sessions.expire(id);
  } else {
    ({ id: customer } = await api.customers.create({ email: row.email ?? undefined, metadata: { workspace } }));
    await tx.update(workspaces).set({ stripe_customer: customer }).where(eq(workspaces.id, workspace));
  }
  const { data: [price] } = await api.prices.list({ lookup_keys: [`glacier_${plan}`], active: true });
  if (!price) throw new Error(`Stripe has no price with the lookup key glacier_${plan}.`);
  const { url } = await api.checkout.sessions.create({
    mode: 'subscription', customer, line_items: [{ price: price.id, quantity: 1 }], success_url: `${origin}/billing/return`, cancel_url: `${origin}/settings`,
  });
  return url;
});

/** Ends a customer's subscription at once and removes them from Stripe. */
export async function forgetCustomer(customer: string) {
  try {
    await stripe().customers.del(customer);
  } catch (error) {
    if (!(error instanceof Stripe.errors.StripeInvalidRequestError && error.code === 'resource_missing')) throw error;
  }
}
