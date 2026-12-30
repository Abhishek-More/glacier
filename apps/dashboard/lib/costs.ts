import 'server-only';
import { count, isNotNull, sql } from '@glacier/database';
import { cost_receipts, cost_reports, videos } from '@glacier/database/schema';
import { read } from './data';

export type Line = {
  label: string; kind: 'actual' | 'estimated' | 'included' | 'unavailable'; usd: number | null;
  detail: string; forecast?: number | null; percent?: number;
};
const sources: Record<string, string> = { railway: 'Railway', elevenlabs: 'ElevenLabs', openai: 'OpenAI API',
  r2: 'Cloudflare R2', vercel: 'Vercel', neon: 'Neon', x: 'X API', domains: 'Domains' };
const COLUMNS = 6;

function total(values: (number | null | undefined)[]) {
  const numbers = values.filter(v => v != null);
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null;
}

function next(month: string) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number)).toISOString().slice(0, 7);
}

export function costs(selected?: string) {
  const now = new Date(), current = now.toISOString().slice(0, 7);
  return read(async tx => {
    const [reports, receipts, counts] = await Promise.all([
      tx.select({ month: sql<string>`to_char(${cost_reports.month}, 'YYYY-MM')`, provider: cost_reports.provider, lines: sql<Line[]>`${cost_reports.lines}`,
        synced_at: cost_reports.synced_at, failed_at: cost_reports.failed_at }).from(cost_reports),
      tx.select({ month: sql<string>`to_char(${cost_receipts.received_at} at time zone 'UTC', 'YYYY-MM')`, provider: cost_receipts.provider,
        usd: sql<number>`sum(${cost_receipts.usd})::float8` }).from(cost_receipts).groupBy(sql`1`, sql`2`),
      tx.select({ month: sql<string>`to_char(${videos.rendered_at} at time zone 'UTC', 'YYYY-MM')`, rendered: count() }).from(videos)
        .where(isNotNull(videos.rendered_at)).groupBy(sql`1`),
    ]);
    const first = [current, ...reports.map(r => r.month), ...receipts.map(r => r.month), ...counts.map(c => c.month)].sort()[0];
    const keys = [first];
    while (keys.at(-1)! < current) keys.push(next(keys.at(-1)!));

    const months = keys.map(key => {
      const rows = Object.entries(sources).flatMap(([provider, label]) => {
        const report = reports.find(r => r.month === key && r.provider === provider);
        // Glacier used to run there, so only some past months have it and nothing reads it any more.
        if (provider === 'railway' && !report) return [];
        const bill = receipts.find(r => r.month === key && r.provider === provider);
        const line: Line = report?.lines[0] ?? { label, kind: 'unavailable', usd: null,
          detail: provider === 'domains' ? 'No verified domain receipt' : 'No reading for this month' };
        // Replace the renewal estimate, never add an invoice on top of it.
        const cost: Line = bill ? { ...line, kind: 'actual', usd: bill.usd, forecast: bill.usd,
          detail: `Paid receipt${report?.lines.length ? ` · ${line.detail}` : ''}` } : line;
        return { ...cost, label, provider, synced: report?.synced_at, failed: !!report?.failed_at,
          stale: key === current && provider !== 'railway' && !!report?.synced_at && +now - +report.synced_at > 3 * 3600_000 };
      });
      const rendered = counts.find(c => c.month === key)?.rendered ?? 0;
      const spend = total(rows.map(r => r.usd));
      return { key, rows, spend, rendered, perVideo: rendered && spend != null ? spend / rendered : null,
        forecast: total(rows.map(r => r.forecast ?? r.usd)) };
    });

    const asked = months.findIndex(m => m.key === selected);
    const index = asked < 0 ? months.length - 1 : asked;
    // The latest months, unless the selected one is older than all of them.
    const end = months.length - index <= COLUMNS ? months.length : index + 1;
    const inbox = reports.find(r => r.month === months[index].key && r.provider === 'receipts');
    return { keys, current, period: months[index], previous: months[index - 1], columns: months.slice(Math.max(0, end - COLUMNS), end),
      receiptsFailed: !!inbox?.failed_at };
  });
}
export type Month = Awaited<ReturnType<typeof costs>>['period'];
export type Row = Month['rows'][number];

/** Railway's cost per service, read back from the detail text, the only place past months have it. */
export function services(row: Row | undefined): Map<string, number> {
  if (row?.provider !== 'railway') return new Map();
  return new Map(row.detail.split(' · ').flatMap(part => {
    const match = part.match(/^(.+) (?:<\$0\.01|\$(\d+\.\d\d))$/);
    return match ? [[match[1], Number(match[2] ?? 0.001)] as const] : [];
  }));
}
