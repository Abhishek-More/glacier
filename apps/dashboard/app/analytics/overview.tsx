'use client';

import { useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Checkbox } from '../../components/ui/checkbox';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { compact } from '../../lib/format';
import { cn } from '../../lib/utils';
import { filterText, percentChange, type Metric, type PageReport, type Summary } from './model';
import { span } from './range';
import { TICK, TOOLTIP } from './retention';

const METRICS: Record<Metric, { pill: string; chart: string }> = {
  views: { pill: 'Views', chart: 'views' }, followers: { pill: 'Followers', chart: 'followers' },
  posts: { pill: 'Posts', chart: 'posts published' }, engagement: { pill: 'Engagement', chart: 'engagement' },
};

const large = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const fmt = (m: Metric, v: number | null) => v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : compact(v);
const plus = (n: number, text: string) => `${n > 0 ? '+' : ''}${text}`;
const axis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const axisYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function Delta({ rate, now, prior, against }: { rate: boolean; now: number | null; prior: number | null; against: string }) {
  // Engagement is already a rate, so its change is in percentage points.
  const change = rate ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);
  if (change == null) return null;
  const value = Math.round(change * 10) / 10;
  return <span className={cn('rounded-[5px] px-1.5 py-0.5 text-xs leading-[17px] font-[550] whitespace-nowrap',
    value > 0 ? 'bg-success/10 text-success' : value < 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
    {plus(value, `${value.toFixed(1)}${rate ? ' pp' : '%'}`)}<span className="sr-only"> vs {against}</span>
  </span>;
}

/** The change in words, under the big number. */
function difference({ total, previous, period, range, accounts }: PageReport, metric: Metric) {
  const against = range.compare && span(range.compare);
  const whole = `Across ${accounts.length} ${accounts.length === 1 ? 'channel' : 'channels'}`;
  if (metric === 'followers') {
    if (total.net == null) return whole;
    const before = against && previous.net != null ? `, against ${plus(previous.net, previous.net.toLocaleString('en-US'))} in ${against}` : '';
    return `${plus(total.net, total.net.toLocaleString('en-US'))} ${period}${before}`;
  }
  const [now, prior] = [total[metric], previous[metric]];
  if (!against || now == null || prior == null) return whole;
  if (metric === 'engagement') return `It was ${fmt(metric, prior)} in ${against}`;
  return now === prior ? `The same as ${against}` : `${compact(Math.abs(now - prior))} ${now > prior ? 'more' : 'fewer'} than ${against}`;
}

export function Overview({ report }: { report: PageReport }) {
  const { range, period, accounts, total, previous, chart, gaps } = report;
  const [metric, setMetric] = useState<Metric>('views');
  const [overlay, setOverlay] = useState(false);
  const against = range.compare ? span(range.compare) : '';
  const words = METRICS[metric];
  const bars = metric === 'views' || metric === 'posts' ? metric : null;
  const before = overlay ? chart.before?.[metric] : undefined;
  const data = chart.points.map((point, i) => ({
    at: point.from, before: before?.[i] ?? null,
    value: metric === 'followers' || metric === 'engagement' ? chart.lines[metric][i] : null,
    stacks: bars && chart.stacks.map(s => s.bars[bars][i]),
  }));
  const byPost = bars === 'views' && chart.byPost;
  const title = byPost ? 'Post views by publish date' : `${chart.weekly ? 'Weekly' : 'Daily'} ${words.chart}${bars ? ` by ${chart.by}` : ''}`;
  const pendingViews = accounts.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const drawn = data.some(row => (row.stacks ?? [row.value]).some(v => v != null && v !== 0));
  const value = (s: Summary) => metric === 'followers' ? s.total : s[metric];
  const all = value(total);
  const filters = filterText(report);

  return <div className="@container min-w-0">
    <div className="mb-4 hidden print:block">
      <h1 className="text-2xl font-semibold tracking-tight">Social media report</h1>
      <p className="mt-1">{span(range)}{against && `, compared with ${against}`}</p>
      {filters && <p className="text-muted-foreground">Only {filters}</p>}
    </div>
    {gaps.length > 0 && <p className="mb-3 text-[13px] text-muted-foreground">{gaps.join(' ')}</p>}
    <section aria-labelledby="analytics-chart" className="rounded-2xl border bg-card p-4 @3xl:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3.5">
        <div className="min-w-0">
          {/* Follower totals are as of the last day, not a sum over the period. */}
          <h2 id="analytics-chart" className="text-base font-medium text-muted-foreground">{words.pill}{metric !== 'followers' && ` ${period}`}</h2>
          <p className="flex flex-wrap items-center gap-x-3">
            <span className="text-[52px] leading-[1.15] font-semibold tracking-[-0.045em] @3xl:text-[56px]" title={all?.toLocaleString('en-US')}>
              {all == null || metric === 'engagement' ? fmt(metric, all) : large.format(all)}
            </span>
            {metric !== 'followers' && <Delta rate={metric === 'engagement'} now={total[metric]} prior={previous[metric]} against={against} />}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">{difference(report, metric)}</p>
        </div>
        <RadioGroup variant="pills" aria-label="Chart" value={metric} onValueChange={next => setMetric(next as Metric)} className="w-full @2xl:w-auto print:hidden">
          {Object.entries(METRICS).map(([key, { pill }]) => <RadioGroupPill key={key} value={key} className="min-h-7 px-2.5 text-[13px]">{pill}</RadioGroupPill>)}
        </RadioGroup>
      </div>
      {!drawn
        ? <p className="grid h-56 place-items-center text-center text-muted-foreground">
          {metric === 'views' && pendingViews > 0
            ? `YouTube hasn’t reported the daily breakdown for ${pendingViews.toLocaleString('en-US')} views on newer posts yet.`
            : metric === 'followers' ? `No follower totals recorded for all of these channels ${period}.`
            : metric === 'posts' ? `No posts published ${period}.` : `No ${chart.byPost ? 'post' : 'daily'} ${words.chart} recorded ${period}.`}
        </p>
        : <div role="img" aria-label={title} className="mt-4 h-56 @3xl:h-74">
          <ResponsiveContainer>
            <ComposedChart data={data} margin={{ top: 6, right: bars ? 0 : 8, left: 0, bottom: 0 }} barCategoryGap="13%">
              <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
              <XAxis dataKey="at" tickFormatter={at => (report.days > 366 ? axisYear : axis).format(Date.parse(at))} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} tickMargin={10} />
              {/* Follower totals move little against their size, so their axis doesn't start at zero. */}
              <YAxis tickFormatter={v => fmt(metric, v)} allowDecimals={metric === 'engagement'} domain={metric === 'followers' ? ['auto', 'auto'] : undefined}
                tickLine={false} axisLine={false} width={46} tick={TICK} />
              <Tooltip labelFormatter={at => span(chart.points.find(p => p.from === at) ?? { from: String(at), to: String(at) })} formatter={v => fmt(metric, typeof v === 'number' ? v : null)}
                cursor={{ fill: 'var(--muted)', opacity: 0.5 }} contentStyle={TOOLTIP} />
              {bars ? chart.stacks.map((s, i) => <Bar key={s.id} name={s.name} dataKey={`stacks.${i}`} fill={s.color}
                stackId="stacks" radius={3} stroke="var(--card)" maxBarSize={48} isAnimationActive={false} />)
                : <Line name={words.pill} dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={data.length < 15} isAnimationActive={false} />}
              {before && <Line name={against} dataKey="before" stroke="var(--muted-foreground)" strokeWidth={1.7} strokeDasharray="4 4" dot={false} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>}
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 text-[13px] text-muted-foreground">
        <ul aria-label="Chart legend" className="grid min-w-0 grid-cols-2 gap-x-5 gap-y-2 max-@2xl:w-full @2xl:flex @2xl:flex-wrap">
          {chart.stacks.map(s => <li key={s.id} className="flex min-w-0 items-center gap-1.5 tabular-nums">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="truncate" title={s.name}>{s.name}</span>
            <span className="font-semibold text-foreground" title={value(s)?.toLocaleString('en-US')}>{fmt(metric, value(s))}</span>
          </li>)}
        </ul>
        {chart.before && drawn && <Label className="text-[13px] leading-5 font-normal print:hidden"><Checkbox checked={overlay} onCheckedChange={setOverlay} />Show {against}</Label>}
      </div>
      {drawn && (byPost || chart.weekly || before?.every(v => v == null)) && <p className="mt-2 text-[13px] text-muted-foreground">
        {[byPost && 'These are all-time views, on the day each post went out.', chart.weekly && `Each ${bars ? 'bar' : 'point'} is a week.`,
          before?.every(v => v == null) && `Not every channel has numbers for ${against}.`].filter(Boolean).join(' ')}
      </p>}
    </section>
  </div>;
}
