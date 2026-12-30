import 'server-only';
import { desc, sql } from '@glacier/database';
import { members } from '@glacier/database/schema';
import { isStudio, read } from './data';
import { systemDb } from './db';
import { isDemo, session, type Role } from './session';

export type Person = {
  id: string; email: string; invited: Date; joined: Date | null; channels: number; posts: number;
  spent: number; budget: number; stored: number; limit: number;
};

/** Whether this request may see and manage customers: the operator, never their team or the demo. */
export const managesPeople = async () => (await session())?.role === 'owner' && await isStudio();

/** Every customer, newest first. Null unless the operator is asking. */
export async function people() {
  if (!await managesPeople()) return null;
  return [...await systemDb().execute<Person>(sql`
    select w.id, w.email, w.created_at as invited, w.joined_at as joined, w.ai_budget::float8 as budget, w.storage_limit::float8 as "limit",
      (select count(*)::int from accounts where workspace_id = w.id and disconnected_at is null) as channels,
      (select count(*)::int from posts where workspace_id = w.id and state = 'published' and publish_at > now() - interval '30 days') as posts,
      coalesce((select usd from chat_spend where workspace_id = w.id and month = date_trunc('month', now())), 0)::float8 as spent,
      coalesce((select sum(size) from manual_uploads where workspace_id = w.id), 0)::float8 as stored
    from workspaces w where not studio order by w.created_at desc`)];
}

export type Teammate = { id: string; email: string; role: Role; invited: Date; joined: Date | null; you: boolean };

/** Everyone in this workspace, the owner first. Null in the demo. */
export const team = async (): Promise<Teammate[] | null> => await isDemo() ? null : read(async tx => tx.select({
  id: members.id, email: members.email, role: sql<Role>`${members.role}`, invited: members.invited_at, joined: members.joined_at,
  you: sql<boolean>`${members.id} is not distinct from current_member()`,
}).from(members).orderBy(desc(sql`${members.role} = 'owner'`), members.invited_at, members.email));
