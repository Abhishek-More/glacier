import 'server-only';
import { eq, sql } from '@glacier/database';
import { chat_spend, workspaces } from '@glacier/database/schema';
import type { ResponseUsage } from 'openai/resources/responses/responses';
import { isStudio, write } from './data';

const CAP = Number(process.env.CHAT_MONTHLY_USD) || 20;
/** US dollars per million tokens. Without `cached`, cached input costs the same. */
type Price = { input: number; cached?: number; output: number };
/** `over` says why the budget doesn't cover the request. */
type Reservation = { over: string } | { settle: (usage?: ResponseUsage | null) => Promise<void> };

/**
 * Takes the most a request can cost out of this month's budget before it is sent, so requests at the same moment can't all
 * spend the same money. Only the one that crosses the limit can go over it. `settle` swaps that for the real cost, or gives it
 * back without `usage`. Comment replies draw on a customer's budget too; see apps/distributor/comments/budget.mjs.
 */
export async function reserve(price: Price, request: object, maxOutput: number): Promise<Reservation> {
  const studio = await isStudio();
  // A token is at least one byte.
  const held = (Buffer.byteLength(JSON.stringify(request)) * price.input + maxOutput * price.output) / 1e6;
  const month = await write(async tx => {
    const limit = studio ? CAP : (await tx.select({ budget: workspaces.ai_budget }).from(workspaces))[0].budget;
    if (limit <= 0) return undefined;
    const [row] = await tx.insert(chat_spend).values({ month: sql`date_trunc('month', now())`, usd: held }).onConflictDoUpdate({
      target: [chat_spend.workspace_id, chat_spend.month], set: { usd: sql`${chat_spend.usd} + excluded.usd` }, setWhere: sql`${chat_spend.usd} < ${limit}`,
    }).returning({ month: chat_spend.month });
    return row?.month;
  });
  if (!month) {
    return { over: studio ? `This month’s $${CAP} chat budget is used up. It resets on the 1st, or raise CHAT_MONTHLY_USD.`
      : 'You’ve used this month’s AI allowance. It starts again on the 1st. Everything else in Glacier keeps working.' };
  }
  return {
    async settle(usage) {
      const cached = usage?.input_tokens_details?.cached_tokens ?? 0;
      const usd = usage ? ((usage.input_tokens - cached) * price.input + cached * (price.cached ?? price.input) + usage.output_tokens * price.output) / 1e6 : 0;
      await write(async tx => tx.update(chat_spend).set({ usd: sql`greatest(0, ${chat_spend.usd} + ${usd - held}::numeric)` }).where(eq(chat_spend.month, month)));
    },
  };
}
