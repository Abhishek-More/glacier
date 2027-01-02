/**
 * What each plan includes. glaciersocials.com/pricing shows these too. Infinity means no limit. `scheduled` is videos waiting at a time, `days` how far back analytics go,
 * `sorts` whether AI picks automatic replies, `ai` US dollars a month and `storage` bytes. Moving a workspace to a plan copies
 * the last two to its row, where the operator can still change them. `price` is US dollars a month and only shown: Stripe has
 * its own, so change both.
 */
export type Limits = { name: string; price: number; brands: number; scheduled: number; people: number; days: number; sorts: boolean; ai: number; storage: number };

export const PLANS = {
  beta: { name: 'Beta', price: 0, brands: Infinity, scheduled: Infinity, people: 50, days: Infinity, sorts: true, ai: 3, storage: 1e9 },
  free: { name: 'Free', price: 0, brands: 1, scheduled: 10, people: 1, days: 30, sorts: false, ai: 0.25, storage: 5e8 },
  creator: { name: 'Creator', price: 5, brands: 3, scheduled: Infinity, people: 1, days: Infinity, sorts: true, ai: 1, storage: 2e9 },
  team: { name: 'Team', price: 20, brands: 10, scheduled: Infinity, people: 10, days: Infinity, sorts: true, ai: 6, storage: 1e10 },
} satisfies Record<string, Limits>;
export type Plan = keyof typeof PLANS;

const NOUNS = { brands: ['brand', 'brands'], scheduled: ['scheduled video at a time', 'scheduled videos at a time'], people: ['person', 'people'] } as const;

/** Tells someone they reached a limit, and which plan has more. */
export function full(limits: Limits, what: keyof typeof NOUNS) {
  const most = limits[what], more = [PLANS.creator, PLANS.team].find(plan => plan[what] > most);
  const next = more && ` ${more.name} ${more[what] === Infinity ? 'has no limit' : `includes ${more[what]}`}.`;
  return `The ${limits.name} plan includes ${most} ${NOUNS[what][most === 1 ? 0 : 1]}.${next ?? ''}`;
}
