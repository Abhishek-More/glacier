'use client';

import { useSearchParams } from 'next/navigation';
import { Bar, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { COLORS, percentChange, type Account, type Measure, type Report, type Values } from './model';

const METRICS: { key: Measure; label: string; hint?: string }[] = [
  { key: 'views', label: 'Views' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'engagement', label: 'Engagement', hint: 'Engagement rate = (likes + comments) ÷ views, weighted by each channel’s views.' },
  { key: 'followers', label: 'New followers', hint: 'Followers or subscribers gained, as each platform reports them per day.' },
];
const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };

type Row = { date: string; values: (number | null)[]; missing: string[] };

const fmt = (m: Measure, v: number | null | undefined) => (v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : compact(v));
const exact = (m: Measure, v: number | null | undefined) => (v == null ? undefined : m === 'engagement' ? `${v.toFixed(2)}%` : v.toLocaleString('en-US'));
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const sum = (values: (number | null)[]) => values.reduce<number>((n, v) => n + (v ?? 0), 0);
const channel = (a: Account) => `${a.name} · ${platform(a.identifier).name}`;
// Engagement is already a rate, so its change is in percentage points.
const delta = (m: Measure, now: number | null, prior: number | null) =>
  m === 'engagement' ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);

/** Consecutive dates collapse to one span: "Dec 19 – Dec 21, Dec 24". */
function spans(dates: string[]) {
  const runs: [string, string][] = [];
  for (const d of dates) {
    const run = runs.at(-1);
    if (run && Date.parse(d) - Date.parse(run[1]) === 86_400_000) run[1] = d;
    else runs.push([d, d]);
  }
  return runs.map(([a, b]) => (a === b ? day(a) : `${day(a)} – ${day(b)}`)).join(', ');
}

function Delta({ m, days, now, prior }: { m: Measure; days: number; now: number | null; prior: number | null }) {
  const d = delta(m, now, prior);
  if (d == null) return null;
  const r = Math.round(d * 10) / 10;
  const vs = `${m === 'engagement' ? 'percentage points ' : ''}vs previous ${days} days`;
  return <span title={vs} className={cn('rounded-[5px] px-1.5 py-0.5 text-xs leading-[17px] font-[550] whitespace-nowrap',
    r > 0 ? 'bg-success/10 text-success' : r < 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
    {r > 0 && '+'}{r.toFixed(1)}{m === 'engagement' ? ' pp' : '%'}<span className="sr-only"> {vs}</span>
  </span>;
}

export function Trends({ report }: { report: Report }) {
  const params = useSearchParams();
  const { days, accounts, brands, total, previous, postsAvailable } = report;
  const info = METRICS.find(m => m.key === params.get('metric')) ?? METRICS[0];
  const metric = info.key;
  const rate = metric === 'engagement';
  // Whether a day was reported at all; an engagement rate is only as complete as its views.
  const key: keyof Values = rate ? 'views' : metric;
  const label = rate ? 'engagement rate' : info.label.toLowerCase();
  if (!accounts.length) return null;

  const replace = (q: URLSearchParams) => history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
  const pick = (m: Measure) => {
    const q = new URLSearchParams(params);
    if (m === 'views') q.delete('metric'); else q.set('metric', m);
    replace(q);
  };
  const toVideos = new URLSearchParams(params);
  toVideos.delete('tab');

  const split = brands.length === 1 && accounts.length > 1;
  const series = split
    ? accounts.map((a, i) => ({ id: a.id, name: channel(a), color: COLORS[i % COLORS.length], value: a[metric], daily: a.daily.slice(days) }))
    : brands.map(b => ({ id: b.id, name: b.name, color: b.color, value: b[metric], daily: b.daily }));
  const dates = accounts[0].daily.slice(days).map(d => d.date);
  const reporting = accounts.filter(a => a.daily.slice(days).some(d => d[key] != null));
  const silent = accounts.filter(a => !reporting.includes(a));
  const rows: Row[] = dates.map((date, i) => ({
    date,
    values: series.map(s => s.daily[i][metric]),
    missing: accounts.filter(a => a.daily[days + i][key] == null).map(channel),
  }));
  // Sparse accounts: start the chart at the first activity, and say so, rather than drawing empty weeks.
  const start = Math.max(0, rows.findIndex(r => r.values.some(Boolean)));
  const shown = rows.slice(start);
  const active = start > 0 || rows[0]?.values.some(Boolean);
  const partial = reporting
    .map(a => ({ name: channel(a), dates: dates.filter((d, i) => i >= start && a.daily[days + i][key] == null) }))
    .filter(p => p.dates.length);

  // Totals also hold counts that aren't reported by day. Reconcile them per account, never as daily zeros.
  const charted = sum(rows.flatMap(r => r.values));
  const gaps = new Map<string, number>();
  if (!rate) for (const a of accounts) {
    const gap = (a[metric] ?? 0) - sum(a.daily.slice(days).map(d => d[metric]));
    if (gap < 0.5) continue;
    const why = a.pendingViews != null ? `awaiting daily ${platform(a.identifier).name} data` : 'reported only as period totals';
    gaps.set(why, (gaps.get(why) ?? 0) + gap);
  }
  const lifetime = postsAvailable && metric !== 'followers' && (gaps.size > 0 || silent.length > 0);

  const cutoffs = new Map<string, string>();
  for (const a of reporting) {
    const last = a.daily.findLast(d => d[key] != null)!.date;
    const name = platform(a.identifier).name;
    if (!cutoffs.has(name) || last < cutoffs.get(name)!) cutoffs.set(name, last);
  }

  const title = split ? `Daily ${label} for ${brands[0].name}, by channel`
    : series.length > 1 ? `Daily ${label} by brand` : `Daily ${label} for ${series[0].name}`;
  const totals = shown.map(r => sum(r.values));
  const peak = rate ? -1 : totals.indexOf(Math.max(...totals));
  const described = `${title}, ${day(shown[0].date)} to ${day(shown.at(-1)!.date)}.${peak >= 0 ? ` Peak ${day(shown[peak].date)}: ${fmt(metric, totals[peak])}.` : ''} Daily values are in the table below.`;
  const legend = series.length > 1;
  const noDeltas = METRICS.every(m => delta(m.key, total[m.key], previous[m.key]) == null);

  return <section aria-labelledby="trends-title" className="@container overflow-hidden rounded-2xl border bg-card">
    <div role="group" aria-label="Chart metric" className="grid grid-cols-2 border-b @3xl:grid-cols-5">
      {METRICS.map((m, i) => <button key={m.key} type="button" aria-pressed={metric === m.key} onClick={() => pick(m.key)}
        className={cn('group flex min-h-11 min-w-0 cursor-pointer flex-col items-start gap-0.5 px-4 py-3 text-left hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset',
          'aria-pressed:bg-primary/5 aria-pressed:shadow-[inset_0_-2px_0_var(--primary)] @3xl:px-5', i === 0 && 'col-span-2 @3xl:col-span-1')}>
        <span className="text-[13px] font-medium text-muted-foreground group-hover:text-foreground group-aria-pressed:text-primary">{m.label}</span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="text-2xl leading-8 font-semibold tracking-[-0.04em] tabular-nums" title={exact(m.key, total[m.key])}>{fmt(m.key, total[m.key])}</span>
          <Delta m={m.key} days={days} now={total[m.key]} prior={previous[m.key]} />
        </span>
      </button>)}
    </div>

    <div className="flex flex-col gap-3 p-4 @3xl:p-5">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="trends-title" className="text-xl font-semibold tracking-tight">{title}</h2>
          {gaps.size > 0 && <p className="text-sm text-pretty text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground" title={charted.toLocaleString('en-US')}>{compact(charted)}</span> charted
            {[...gaps].map(([why, n]) => <span key={why}> · <span className="font-medium text-foreground">{Math.round(n).toLocaleString('en-US')}</span> {why}</span>)}
          </p>}
        </div>
        {info.hint && <p className="text-[13px] text-muted-foreground">{info.hint}</p>}
      </div>

      <div className={cn('grid gap-4', legend && '@3xl:grid-cols-[minmax(200px,26%)_1fr]')}>
        {legend && <div className="min-w-0">
          <h3 className="text-sm font-medium text-muted-foreground">{split ? 'By channel' : 'By brand'}, {days}-day {rate ? 'rate' : 'total'}</h3>
          <ul className="mt-1 max-h-52 overflow-y-auto">
            {series.map(s => <li key={s.id} className="flex items-center gap-2 border-t py-2 text-sm tabular-nums first:border-t-0">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
              <span className="mr-auto truncate" title={s.name}>{s.name}</span>
              <span className="font-semibold" title={exact(metric, s.value)}>{fmt(metric, s.value)}</span>
              {!rate && <span className="w-12 text-right text-muted-foreground">
                {total[metric] && s.value != null ? `${Math.round(100 * s.value / total[metric])}%` : '–'}
              </span>}
            </li>)}
          </ul>
        </div>}

        <div className="min-w-0">
          {!reporting.length || !active
            ? <p className="grid min-h-32 place-items-center rounded-lg bg-muted/40 p-4 text-center text-sm text-muted-foreground">
              {!reporting.length || !rows.some(r => r.values.some(v => v != null)) ? `Daily ${label} unavailable for ${accounts.length === 1 ? 'this channel' : 'these channels'}.`
                : `No ${label} on reported days${gaps.size || partial.length ? ' so far. Recent days are incomplete' : ''}.`}
            </p>
            : <div role="img" aria-label={described} className="h-44 @3xl:h-52">
              <ResponsiveContainer>
                <ComposedChart data={shown} accessibilityLayer={false} margin={{ top: 6, right: 4, left: 0, bottom: 0 }} barCategoryGap="13%">
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                  <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} tickMargin={8} />
                  <YAxis tickFormatter={v => fmt(metric, v)} allowDecimals={rate} tickLine={false} axisLine={false} width={45} tick={TICK} />
                  <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} content={({ active, payload }) => {
                    const row: Row | undefined = active ? payload?.[0]?.payload : undefined;
                    if (!row) return null;
                    return <div className="max-w-64 rounded-[10px] border bg-card p-2.5 text-xs shadow-sm tabular-nums">
                      <p className="font-medium">{day(row.date)}{row.missing.length > 0 && <span className="text-muted-foreground"> · incomplete</span>}</p>
                      <ul className="mt-1">
                        {series.map((s, i) => <li key={s.id} className="flex items-center gap-2">
                          <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: s.color }} />
                          <span className="mr-auto truncate">{s.name}</span>
                          <span className="font-medium">{row.values[i] == null ? 'Not reported' : fmt(metric, row.values[i])}</span>
                        </li>)}
                      </ul>
                      {!rate && legend && row.values.some(v => v != null) && <p className="mt-1 border-t pt-1 font-medium">Total {fmt(metric, sum(row.values))}</p>}
                      {row.missing.length > 0 && <p className="mt-1 text-muted-foreground">Not reported for this day: {row.missing.join(', ')}</p>}
                    </div>;
                  }} />
                  {series.map((s, i) => rate
                    ? <Line key={s.id} name={s.name} dataKey={`values.${i}`} stroke={s.color} strokeWidth={2} isAnimationActive={false}
                      dot={({ cx, cy, index, payload }) => cx == null || cy == null ? <g key={index} />
                        : <circle key={index} cx={cx} cy={cy} r={3} stroke={s.color} strokeWidth={2} fill={payload.missing.length ? 'var(--card)' : s.color} />} />
                    : <Bar key={s.id} name={s.name} dataKey={`values.${i}`} fill={s.color} stackId="series" radius={3} stroke="var(--card)" maxBarSize={48} isAnimationActive={false}>
                      {shown.map(r => <Cell key={r.date} fillOpacity={r.missing.length ? 0.4 : 1} />)}
                    </Bar>)}
                </ComposedChart>
              </ResponsiveContainer>
            </div>}
        </div>
      </div>

      <ul className="flex flex-col gap-1 text-[13px] text-muted-foreground">
        {start > 0 && <li>
          Chart starts {day(dates[start])}, the first day with recorded {label}.
        </li>}
        {partial.length > 0 && <li>
          {active && (rate ? 'Hollow points mark incomplete days. ' : 'Faded bars mark incomplete days. ')}
          {[...Map.groupBy(partial, p => spans(p.dates))].map(([range, group]) => `${range} missing: ${group.map(p => p.name).join(', ')}`).join('; ')}.
        </li>}
        {reporting.length > 0 && silent.length > 0 && <li>No daily {label} from {silent.map(channel).join(', ')}.</li>}
        {cutoffs.size > 0 && <li>Daily data through {[...cutoffs].map(([name, d]) => `${name} ${day(d)}${name === 'YouTube' || name === 'Facebook' ? ' PT' : ''}`).join(' · ')}.</li>}
        {noDeltas && <li>No comparable previous period yet.</li>}
        {lifetime && <li>
          <a href={`/analytics${toVideos.size ? `?${toVideos}` : ''}`} onClick={e => { e.preventDefault(); replace(toVideos); }} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-2">
            See lifetime {rate ? 'views, likes and comments' : label} by video
          </a>
        </li>}
      </ul>

      {reporting.length > 0 && active && <details className="text-sm">
        <summary className="min-h-11 w-fit cursor-pointer py-3 text-[13px] font-medium text-muted-foreground hover:text-foreground">Daily values table</summary>
        <div className="mt-2 max-h-72 overflow-auto">
          <table className="w-full text-right tabular-nums">
            <caption className="sr-only">{title}</caption>
            <thead className="sticky top-0 bg-card text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="py-1.5 pr-3 text-left font-medium">Date</th>
                {series.map(s => <th key={s.id} scope="col" className="px-3 py-1.5 font-medium whitespace-nowrap">{s.name}</th>)}
                {!rate && legend && <th scope="col" className="px-3 py-1.5 font-medium">Total</th>}
                <th scope="col" className="py-1.5 pl-3 text-left font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => <tr key={r.date} className="border-t">
                <th scope="row" className="py-1.5 pr-3 text-left font-normal whitespace-nowrap">{day(r.date)}</th>
                {r.values.map((v, i) => <td key={series[i].id} className="px-3 py-1.5">{v == null ? <><span aria-hidden>–</span><span className="sr-only">Not reported</span></> : exact(metric, v)}</td>)}
                {!rate && legend && <td className="px-3 py-1.5 font-medium">{r.values.some(v => v != null) ? sum(r.values).toLocaleString('en-US') : 'Not reported'}</td>}
                <td className="py-1.5 pl-3 text-left text-muted-foreground">{r.missing.length ? `Incomplete: ${r.missing.join(', ')}` : 'Complete'}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      </details>}
    </div>
  </section>;
}
