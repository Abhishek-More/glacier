import 'server-only';
import { eq, type Tx } from '@glacier/database';
import { PLANS, type Limits, type Plan } from '@glacier/database/plans';
import { members, workspaces } from '@glacier/database/schema';

/** How much one member may upload. On beta that is the database's own default; on the others, people share all of the workspace's space. */
export const memberStorage = (limits: Limits) => limits === PLANS.beta ? null : limits.storage;

/** Moves a workspace to a plan, with its AI and storage. Needs systemDb(). Nothing they have goes away: over a limit, they only can't add more. */
export async function setPlan(tx: Tx, workspace: string, plan: Plan) {
  const limits = PLANS[plan];
  await tx.update(workspaces).set({ plan, ai_budget: limits.ai, storage_limit: limits.storage }).where(eq(workspaces.id, workspace));
  await tx.update(members).set({ storage_limit: memberStorage(limits) }).where(eq(members.workspace_id, workspace));
}
