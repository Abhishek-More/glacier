import { and, eq, sql } from '@glacier/database';
import { chat_spend, workspaces } from '@glacier/database/schema';

/**
 * What a customer may still spend on comment AI this month, shared with their chat (036 and 037 migrations). The operator's
 * own workspace has no limit here and isn't counted.
 */
export const budget = (db, workspace) => ({
  async left() {
    const [row] = await db.select({ ok: sql`${workspaces.studio} or coalesce(${chat_spend.usd}, 0) < ${workspaces.ai_budget}` }).from(workspaces)
      .leftJoin(chat_spend, and(eq(chat_spend.workspace_id, workspaces.id), eq(chat_spend.month, sql`date_trunc('month', now())`)))
      .where(eq(workspaces.id, workspace));
    return !!row?.ok;
  },
  async spend(usd) {
    await db.execute(sql`insert into chat_spend (workspace_id, month, usd)
      select id, date_trunc('month', now()), ${usd}::numeric from workspaces where id = ${workspace} and not studio
      on conflict (workspace_id, month) do update set usd = chat_spend.usd + excluded.usd`);
  },
});
