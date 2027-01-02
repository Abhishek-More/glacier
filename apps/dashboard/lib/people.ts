import 'server-only';
import { desc, sql } from '@glacier/database';
import type { Plan } from '@glacier/database/plans';
import { members } from '@glacier/database/schema';
import { isRelease, isStudio, read } from './data';
import { systemDb } from './db';
import { isDemo, session, type Role } from './session';

export type Person = {
  id: string; email: string; plan: Plan; invited: Date; joined: Date | null; channels: number; posts: number;
  spent: number; budget: number; stored: number; limit: number;
};

/** Whether this request may see and manage customers: the operator, never their team or the demo. */
export const managesPeople = async () => (await session())?.role === 'owner' && await isStudio();

/** Every customer, newest first. Null unless the operator is asking. */
export async function people() {
  if (!await managesPeople()) return null;
  return [...await systemDb().execute<Person>(sql`
    select w.id, w.email, w.plan, w.created_at as invited, w.joined_at as joined, w.ai_budget::float8 as budget, w.storage_limit::float8 as "limit",
      (select count(*)::int from accounts where workspace_id = w.id and disconnected_at is null) as channels,
      (select count(*)::int from posts where workspace_id = w.id and ${isRelease} and publish_at > now() - interval '30 days') as posts,
      coalesce((select usd from chat_spend where workspace_id = w.id and month = date_trunc('month', now())), 0)::float8 as spent,
      coalesce((select sum(bytes) from storage_usage where workspace_id = w.id), 0)::float8 as stored
    from workspaces w where not studio order by w.created_at desc`)];
}

export type Teammate = { id: string; email: string; role: Role; invited: Date; joined: Date | null; you: boolean };

/** Everyone in this workspace, the owner first. Null in the demo. */
export const team = async (): Promise<Teammate[] | null> => await isDemo() ? null : read(async tx => tx.select({
  id: members.id, email: members.email, role: sql<Role>`${members.role}`, invited: members.invited_at, joined: members.joined_at,
  you: sql<boolean>`${members.id} is not distinct from current_member()`,
}).from(members).orderBy(desc(sql`${members.role} = 'owner'`), members.invited_at, members.email));

/** Only this member and their own workspace. The usage view also counts pending deletions. */
export async function storageSummary() {
  const who = await session();
  if (!who) return null;
  const [row] = await systemDb().execute<{ used: number; cap: number; workspace_used: number; workspace_cap: number }>(sql`
    select coalesce(sum(u.bytes) filter(where u.uploaded_by is not distinct from m.id or
        (u.uploaded_by is null and m.role='owner')),0)::float8 as used,
      coalesce(m.storage_limit,case when w.studio and (m.id is null or m.role='owner') then 3000000000 else 500000000 end)::float8 as cap,
      coalesce(sum(u.bytes),0)::float8 as workspace_used, w.storage_limit::float8 as workspace_cap
    from workspaces w left join members m on m.workspace_id=w.id and m.id=${who.member}
    left join storage_usage u on u.workspace_id=w.id
    where w.id=${who.workspace} and m.id is not distinct from ${who.member}::uuid group by w.id,m.id`);
  return row ?? null;
}

export type Budget = { scope: 'global' | 'workspace' | 'member'; id: string; label: string; cap: number; used: number };

export async function budgets() {
  if (!await managesPeople()) return [];
  return [...await systemDb().execute<Budget>(sql`
    select 'global' as scope, 'all' as id, 'All workspaces' as label, capacity::float8 as cap,
      (unmanaged + coalesce((select sum(bytes) from storage_usage),0))::float8 as used from storage_policy
    union all
    select 'workspace', w.id::text, 'Workspace · ' || coalesce(w.email,w.name), w.storage_limit::float8,
      coalesce(sum(u.bytes),0)::float8 from workspaces w left join storage_usage u on u.workspace_id=w.id group by w.id
    union all
    select 'member', m.id::text, 'Member · ' || m.email,
      coalesce(m.storage_limit,case when w.studio and m.role='owner' then 3000000000 else 500000000 end)::float8,
      coalesce(sum(u.bytes),0)::float8 from members m join workspaces w on w.id=m.workspace_id
      left join storage_usage u on u.workspace_id=w.id and (u.uploaded_by=m.id or (u.uploaded_by is null and m.role='owner'))
      group by m.id,w.id order by label`)];
}

/** The hourly worker spans tenants. Only the operator sees its aggregate result. */
export async function maintenanceHealth() {
  if (!await managesPeople()) return null;
  const [row] = await systemDb().execute<{ checked_at: Date | null; ok: boolean | null; overdue: boolean }>(sql`
    select maintenance_at as checked_at, maintenance_ok as ok,
      coalesce(maintenance_at,installed_at) < now() - interval '2 hours' as overdue
      from storage_policy where singleton`);
  return row ?? null;
}
