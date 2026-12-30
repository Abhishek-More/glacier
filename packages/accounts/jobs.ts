import { sql, type Db } from '@glacier/database';

type Kind = 'analytics' | 'comments';
type Lease = { account: string; kind: Kind; claim: string };

// Shared by dashboard cron and standalone workers. A killed process holds no open transaction.
// A new first comment or an approved reply can skip the normal poll interval, never an active claim or quota.
export async function claimChannel(db: Db, account: string, kind: Kind, urgent = false): Promise<Lease | null> {
  const [row] = await db.execute<{ claim: string }>(sql`
    insert into channel_jobs as j (account_id, kind, claim, claimed_until)
      select id, ${kind}, gen_random_uuid(), now() + interval '6 minutes' from accounts a
      where a.id = ${account} and not disabled and not reconnect and disconnected_at is null
        and not exists (select from channel_limits where account_id = a.id and limited_until > now())
    on conflict (account_id, kind) do update set claim = excluded.claim, claimed_until = excluded.claimed_until
      where (j.claimed_until is null or j.claimed_until < now()) and (j.next_at <= now() or (${urgent} and j.failures = 0))
    returning claim`);
  return row ? { account, kind, claim: row.claim } : null;
}

export async function finishChannel(db: Db, lease: Lease, failed: boolean, minutes: number) {
  // Schedule from the start of this lease so a long run doesn't skip the next scheduled tick.
  await db.execute(sql`update channel_jobs set claim = null, claimed_until = null, last_run = now(),
      failures = case when ${failed} then failures + 1 else 0 end,
      next_at = claimed_until - interval '6 minutes' + interval '1 minute' *
        case when ${failed} then least(60, 5 * (1 << least(failures, 4))) else ${minutes}::int end
    where account_id = ${lease.account} and kind = ${lease.kind} and claim = ${lease.claim}`);
}

export function retrySeconds(header: string | null, now = Date.now()) {
  const delay = header && /^\d+$/.test(header) ? Number(header) : (Date.parse(header ?? '') - now) / 1000;
  return Number.isFinite(delay) ? Math.min(86400, Math.max(1, Math.ceil(delay))) : 120;
}

export class RateLimit extends Error {
  seconds: number;
  constructor(header: string | null) {
    super('Platform rate limit reached');
    this.seconds = retrySeconds(header);
  }
}

// Concurrent 429 responses may extend a cooldown but never shorten it.
export async function throttle(db: Db, id: string, seconds: number) {
  await db.execute(sql`insert into channel_limits (account_id, limited_from, limited_until)
    values (${id}, now(), now() + ${seconds} * interval '1 second')
    on conflict (account_id) do update set
      limited_from = case when channel_limits.limited_until >= now()
        then channel_limits.limited_from else excluded.limited_from end,
      limited_until = greatest(channel_limits.limited_until, excluded.limited_until)`);
}
