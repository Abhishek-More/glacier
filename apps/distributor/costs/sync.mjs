import { sql } from '@glacier/database';
import { cost_reports } from '@glacier/database/schema';
import { incoming } from '../history.mjs';
import { cloud } from './cloud.mjs';
import { elevenlabs } from './elevenlabs.mjs';
import { receipts } from './receipts.mjs';

/** Saves what each provider has cost this month. False if any of them failed; those keep their last reading. */
export async function syncCosts(db, now) {
  const providers = { elevenlabs, ...cloud, receipts: (start, end) => receipts(db, start, end) };
  const month = offset => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset));
  // Re-read the previous month daily for late charges. Live balances are never backdated.
  const reconcile = now.getUTCHours() === 0;
  let failed = false;
  await Promise.all(Object.entries(providers).map(async ([provider, collect]) => {
    const historical = reconcile && !['elevenlabs', 'x'].includes(provider);
    for (const offset of historical ? [0, -1] : [0]) {
      const start = month(offset), end = offset ? month(0) : now;
      const period = start.toISOString().slice(0, 10);
      try {
        const lines = await collect(start, end);
        if (!lines.length) continue;
        for (const line of lines) {
          if ((line.kind !== 'unavailable' && !Number.isFinite(line.usd)) ||
              (line.forecast != null && !Number.isFinite(line.forecast))) throw new Error('Invalid cost');
        }
        await db.insert(cost_reports).values({ month: period, provider, lines, synced_at: now }).onConflictDoUpdate({
          target: [cost_reports.month, cost_reports.provider], set: { ...incoming('lines', 'synced_at'), failed_at: null },
          setWhere: sql`cost_reports.synced_at is null or cost_reports.synced_at < excluded.synced_at`,
        });
        console.log(`${provider} ${period} synced`);
      } catch {
        // Provider errors can contain credentials. Keep the last good reading, not a zero or the raw error.
        failed = true;
        console.error(`${provider} ${period} sync failed`);
        await db.insert(cost_reports).values({ month: period, provider, failed_at: now }).onConflictDoUpdate({
          target: [cost_reports.month, cost_reports.provider], set: incoming('failed_at'),
          setWhere: sql`cost_reports.synced_at is null or cost_reports.synced_at < excluded.failed_at`,
        });
      }
    }
  }));
  return !failed;
}
