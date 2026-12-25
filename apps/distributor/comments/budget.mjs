/**
 * What a customer may still spend on comment AI this month, shared with their chat (036 and 037 migrations). The operator's
 * own workspace has no limit here and isn't counted.
 */
export const budget = (sql, workspace) => ({
  async left() {
    const [row] = await sql`select w.studio or coalesce(s.usd, 0) < w.ai_budget as ok from workspaces w
      left join chat_spend s on s.workspace_id = w.id and s.month = date_trunc('month', now()) where w.id = ${workspace}`;
    return !!row?.ok;
  },
  async spend(usd) {
    await sql`insert into chat_spend (workspace_id, month, usd)
      select id, date_trunc('month', now()), ${usd}::numeric from workspaces where id = ${workspace} and not studio
      on conflict (workspace_id, month) do update set usd = chat_spend.usd + excluded.usd`;
  },
});
