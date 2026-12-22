import 'server-only';
import { read } from './data';

export type Line = {
  label: string; kind: 'actual' | 'estimated' | 'included' | 'unavailable'; usd: number | null;
  detail: string; forecast?: number | null; percent?: number;
};
type Report = { month: string; provider: string; lines: Line[]; synced_at: Date | null; failed_at: Date | null };
type Receipt = { month: string; provider: string; usd: number };
type Usage = { provider: string; model: string | null; calls: number; tokens: number | null; credits: number | null;
  seconds: number | null; equivalent: number | null; priced: number };
type Run = { id: string; title: string; brand: string; status: string; equivalent: number | null; credits: number | null; seconds: number | null };
const sources: Record<string, string> = { railway: 'Railway', elevenlabs: 'ElevenLabs', openai: 'OpenAI API',
  r2: 'Cloudflare R2', vercel: 'Vercel', neon: 'Neon', x: 'X API', domains: 'Domains' };

function total(values: (number | null | undefined)[]) {
  const numbers = values.filter(v => v != null);
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) : null;
}

export function costs(selected?: string) {
  const now = new Date(), current = now.toISOString().slice(0, 7);
  const month = selected && /^20\d\d-(0[1-9]|1[012])$/.test(selected) && selected <= current ? selected : current;
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1));
  return read(async tx => {
    const [reports, receipts, usage, runs, counts] = await Promise.all([
      tx<Report[]>`select to_char(month,'YYYY-MM') as month, provider, lines, synced_at, failed_at from cost_reports`,
      tx<Receipt[]>`select to_char(received_at at time zone 'UTC','YYYY-MM') as month, provider, sum(usd)::float8 as usd
        from cost_receipts group by 1,2`,
      tx<Usage[]>`select provider, model, count(*)::int as calls, sum(input_tokens + output_tokens)::float8 as tokens,
          sum(credits)::float8 as credits, sum(seconds)::float8 as seconds, sum(equivalent_usd)::float8 as equivalent,
          count(equivalent_usd)::int as priced from generation_usage where recorded_at >= ${start} and recorded_at < ${end}
        group by provider, model order by provider, model`,
      tx<Run[]>`select v.id, coalesce(v.script->>'title',v.narration->>'title',t.mistake) as title, n.name as brand, v.status,
          sum(g.equivalent_usd)::float8 as equivalent, sum(g.credits)::float8 as credits,
          sum(g.seconds) filter (where g.provider='render')::float8 as seconds
        from generation_usage g left join script_requests r on r.id=g.script_request_id
        join videos v on v.id=coalesce(g.video_id,r.video_id) join tips t on t.id=v.tip_id join niches n on n.id=t.niche_id
        where g.recorded_at >= ${start} and g.recorded_at < ${end} group by v.id,t.mistake,n.name order by max(g.recorded_at) desc limit 30`,
      tx<{ month: string; rendered: number; failed: number }[]>`select to_char(coalesce(rendered_at,created_at) at time zone 'UTC','YYYY-MM') as month,
          count(rendered_at)::int as rendered, count(*) filter (where status='failed')::int as failed from videos group by 1`,
    ]);
    const months = [...new Set([current, month, ...reports.map(r => r.month), ...receipts.map(r => r.month), ...counts.map(c => c.month)])].sort().reverse();
    const history = months.map(key => {
      const bills = receipts.filter(r => r.month === key);
      const rows = Object.entries(sources).map(([provider, label]) => {
        const report = reports.find(r => r.month === key && r.provider === provider);
        const bill = bills.find(r => r.provider === provider);
        const line: Line = report?.lines[0] ?? { label, kind: 'unavailable', usd: null,
          detail: provider === 'domains' ? 'No verified domain receipt' : 'No reading for this month' };
        // Replace the renewal estimate, never add an invoice on top of it.
        const cost: Line = bill ? { label, kind: 'actual', usd: bill.usd, forecast: bill.usd,
          detail: `Paid receipt${report?.lines.length ? ` · ${line.detail}` : ''}` } : line;
        return { ...cost, provider, synced: report?.synced_at, failed: !!report?.failed_at,
          stale: key === current && !!report?.synced_at && +now - +report.synced_at > 3 * 3600_000 };
      });
      const volume = counts.find(c => c.month === key);
      const rendered = volume?.rendered ?? 0;
      const spend = total(rows.map(r => r.usd));
      return { key, rows, spend, rendered, failed: volume?.failed ?? 0, perVideo: rendered && spend != null ? spend / rendered : null,
        actual: total(rows.filter(r => r.kind === 'actual').map(r => r.usd)),
        estimated: total(rows.filter(r => r.kind === 'estimated').map(r => r.usd)),
        forecast: total(rows.map(r => r.forecast ?? r.usd)) };
    });
    const period = history.find(h => h.key === month)!;
    const llms = usage.filter(u => u.provider === 'claude' || u.provider === 'codex' || u.provider === 'openai');
    const alerts: string[] = [];
    for (const row of period.rows) {
      if (row.failed || row.stale) alerts.push(`${row.label}: ${row.failed ? 'sync failed' : 'reading is stale'}. ${row.synced ? 'Showing the last successful reading.' : ''}`);
      if (month === current && row.percent != null && row.percent >= 50) alerts.push(`${row.label}: ${row.percent}% of credits used${row.percent >= 100 ? '. Limit reached.' : row.percent >= 80 ? '. Running low.' : '.'}`);
    }
    const previous = history.find(h => h.key === new Date(+start - 1).toISOString().slice(0,7));
    if (month === current && previous?.spend && period.forecast && period.forecast > previous.spend * 1.2) {
      alerts.push('Projected costs are more than 20% above last month. Check for new sources or increased usage.');
    }
    const inbox = reports.find(r => r.month === month && r.provider === 'receipts');
    if (inbox?.failed_at) alerts.push('Receipt sync failed. Previously imported receipts are preserved.');
    const seconds = total(usage.filter(u => u.provider === 'render' && u.model !== 'Railway').map(u => u.seconds));
    // Illustrative full-load M4 Mac mini (Apple HT103253), not a power meter or the user's tariff.
    const electricity = seconds == null ? null : seconds / 3600 * 0.065 * 0.17;
    return { period, current, history, alerts, runs, usage, electricity, inbox: inbox?.lines[0]?.detail,
      allTime: total(history.map(h => h.spend)), equivalent: total(llms.map(u => u.equivalent)),
      subscriptions: receipts.filter(r => r.month === month && ['claude','codex'].includes(r.provider)) };
  });
}
