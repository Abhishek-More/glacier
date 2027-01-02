'use client';

import { useState, type Key } from 'react';
import { Bar, BarStack, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Dot } from '../../components/bits';
import { Checkbox } from '../../components/ui/checkbox';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { compact } from '../../lib/format';
import { cn } from '../../lib/utils';
import { filterText, ownNumber, percentChange, sources, type Metric, type PageReport, type Series, type Summary } from './model';
import { span } from './range';
import { TICK } from './retention';

const METRICS: Record<Metric, { pill: string; chart: string }> = {
  views: { pill: 'Views', chart: 'views' }, followers: { pill: 'Followers', chart: 'followers' },
  posts: { pill: 'Posts', chart: 'posts published' }, engagement: { pill: 'Engagement', chart: 'engagement' },
};

const large = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 });
const fmt = (m: Metric, v: number | null) => v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : compact(v);
const plus = (n: number, text: string) => `${n > 0 ? '+' : ''}${text}`;
const axis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const axisYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Round numbers from zero, two to five of them. The highest point may pass the last. */
function ticksTo(max: number, whole: boolean) {
  const unit = 10 ** Math.floor(Math.log10(max / 4));
  const step = unit * [1, 2, 2.5, 5, 10].find(n => n * unit >= max / 4)!;
  const by = whole ? Math.ceil(step) : step;
  return Array.from({ length: Math.floor(max / by) + 1 }, (_, i) => i * by);
}

/** Marks where a line ends, and days with a gap on both sides, which have no line. */
const dots = (series: Series, color: string, opacity = 1) => ({ key, cx, cy, index: i }: { key?: Key | null; cx?: number; cy?: number; index: number }) =>
  series[i] != null && (i === series.findLastIndex(v => v != null) || (series[i - 1] == null && series[i + 1] == null))
    ? <circle key={key} cx={cx} cy={cy} r={4} fill={color} opacity={opacity} /> : <g key={key} />;

function Delta({ rate, now, prior, against }: { rate: boolean; now: number | null; prior: number | null; against: string }) {
  // Engagement is already a rate, so its change is in percentage points.
  const change = rate ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);
  if (change == null) return null;
  const value = Math.round(change * 10) / 10;
  return <span className={cn('font-medium whitespace-nowrap', value > 0 ? 'text-success' : value < 0 ? 'text-destructive' : 'text-muted-foreground')}>
    {plus(value, `${value.toFixed(1)}${rate ? ' pp' : '%'}`)}<span className="sr-only"> vs {against}</span>
  </span>;
}

/** The change in words, next to the big number. */
function difference({ total, compared, previous, period, range, brands }: PageReport, metric: Metric) {
  const against = range.compare && span(range.compare);
  const whole = `Across ${brands.length} ${brands.length === 1 ? 'brand' : 'brands'}`;
  if (metric === 'followers') {
    if (total.net == null) return whole;
    const before = against && previous.net != null ? `, against ${plus(previous.net, previous.net.toLocaleString('en-US'))} in ${against}` : '';
    return `${plus(total.net, total.net.toLocaleString('en-US'))} ${period}${before}`;
  }
  const [now, prior] = [compared[metric], previous[metric]];
  if (!against || now == null || prior == null) return whole;
  if (metric === 'engagement') return `It was ${fmt(metric, prior)} in ${against}`;
  return now === prior ? `The same as ${against}` : `${compact(Math.abs(now - prior))} ${now > prior ? 'more' : 'fewer'} than ${against}`;
}

export function Overview({ report }: { report: PageReport }) {
  const { range, period, accounts, total, compared, previous, chart, gaps } = report;
  const [metric, setMetric] = useState<Metric>('views');
  const [overlay, setOverlay] = useState(false);
  /** The brand or platform whose number is under the pointer. */
  const [focus, setFocus] = useState<string | null>(null);
  const against = range.compare ? span(range.compare) : '';
  const words = METRICS[metric];
  const byPost = metric === 'views' && chart.byPost;
  // Posts come and go by the day, so a line between them would mean nothing.
  const bars = metric === 'posts' || byPost;
  const before = overlay ? chart.before?.[metric] : undefined;
  const every = chart.points.map((point, i) => {
    const values = chart.stacks.map(s => s.series[metric][i]);
    return { at: point.from, point, values, before: before?.[i] ?? null, whole: chart.lines[metric][i] };
  });
  const first = every.findIndex(row => row.before || row.values.some(Boolean));
  // Starts the day before the first number, but never shows less than a week.
  const data = every.slice(Math.max(0, Math.min(first - 1, every.length - 7)));
  const [start, end] = [data[0]?.at, data.at(-1)?.at];
  const title = byPost ? 'Post views by publish date' : `${chart.weekly ? 'Weekly' : 'Daily'} ${words.chart} by ${chart.by}`;
  const pendingViews = accounts.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const drawn = every.some(row => row.values.some(Boolean));
  /** The comparison is one line for everything, so everything now gets one too. */
  const summed = !!before && !bars && chart.stacks.length > 1;
  const max = drawn && metric !== 'followers'
    ? Math.max(...data.flatMap(row => [...bars ? [] : row.values, bars || summed ? row.whole : 0, row.before]).map(v => v ?? 0)) : 0;
  const faded = (id: string) => focus ? focus !== id : summed;
  const value = (s: Summary) => metric === 'followers' ? s.total : s[metric];
  const all = value(total);
  const filters = filterText(report);

  function reading(at: unknown) {
    const day = data.find(row => row.at === at);
    if (!day) return null;
    const row = (name: string, v: number | null, color?: string, id?: string) => <div key={id} className="flex items-center gap-1.5">
      {color && <Dot color={color} className="rounded-xs" />}
      <dt className="max-w-48 truncate text-muted-foreground">{name}</dt>
      <dd className="ml-auto pl-4 font-medium">{fmt(metric, v)}</dd>
    </div>;
    return <div className="rounded-lg border border-input bg-popover px-3 py-2 text-popover-foreground tabular-nums shadow-md">
      <p className="mb-1.5 font-medium">{span(day.point)}</p>
      <dl className="flex flex-col gap-1">
        {chart.stacks.map((s, i) => row(s.name, day.values[i], s.color, s.id))}
        {chart.stacks.length > 1 && row(metric === 'engagement' ? 'Overall' : 'Total', day.whole)}
        {before && row(against, day.before)}
      </dl>
    </div>;
  }

  return <div className="@container min-w-0 px-(--edge) pt-4 pb-4 md:pt-6 print:pt-0">
    <div className="mb-4 hidden print:block">
      <h1 className="text-xl font-semibold tracking-tight">Social media report</h1>
      <p className="mt-1">{span(range)}{against && `, compared with ${against}`}</p>
      {filters && <p className="text-muted-foreground">Only {filters}</p>}
    </div>
    {gaps.length > 0 && <p className="mb-3 text-muted-foreground">{gaps.join(' ')}</p>}
    <section aria-labelledby="analytics-chart">
      <div className="flex flex-col gap-x-4 gap-y-3 @2xl:flex-row @2xl:items-start @2xl:justify-between">
        <div className="min-w-0">
          {/* Follower totals are as of the last day, not a sum over the period. */}
          <h2 id="analytics-chart" className="text-muted-foreground">{words.pill}{metric !== 'followers' && ` ${period}`}</h2>
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <span className="text-3xl font-semibold tracking-tight" title={all?.toLocaleString('en-US')}>
              {all == null || metric === 'engagement' ? fmt(metric, all) : large.format(all)}
            </span>
            {metric !== 'followers' && <Delta rate={metric === 'engagement'} now={compared[metric]} prior={previous[metric]} against={against} />}
            <p className="text-muted-foreground">{difference(report, metric)}</p>
          </div>
        </div>
        <RadioGroup variant="pills" aria-label="Chart" value={metric} onValueChange={next => setMetric(next as Metric)} className="shrink-0 @2xl:w-auto print:hidden">
          {Object.entries(METRICS).map(([key, { pill }]) => <RadioGroupPill key={key} value={key}>{pill}</RadioGroupPill>)}
        </RadioGroup>
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <ul aria-label="Chart legend" className="flex min-w-0 flex-wrap gap-x-10 gap-y-3">
          {chart.stacks.map(s => <li key={s.id} onPointerEnter={() => setFocus(s.id)} onPointerLeave={() => setFocus(null)} className="min-w-0">
            <p className="truncate text-muted-foreground" title={s.name}>{s.name}</p>
            {/* Mixed with the text color, or some of these are too light to read. */}
            <p className="text-xl font-medium tabular-nums" title={value(s)?.toLocaleString('en-US')} style={{ color: `color-mix(in oklab, ${s.color} 80%, var(--foreground))` }}>{fmt(metric, value(s))}</p>
          </li>)}
        </ul>
        {chart.before && drawn && <Label className="font-normal text-muted-foreground print:hidden"><Checkbox checked={overlay} onCheckedChange={setOverlay} />Compare with {against}</Label>}
      </div>
      {!drawn
        ? <p className="grid h-56 place-items-center text-center text-muted-foreground">
          {metric === 'views' && pendingViews > 0
            ? `YouTube hasn’t reported the daily breakdown for ${pendingViews.toLocaleString('en-US')} views on newer posts yet.`
            : metric === 'followers' ? `No follower totals recorded for all of these channels ${period}.`
            : metric === 'posts' ? `No posts published ${period}.` : `No ${chart.byPost ? 'post' : 'full days of'} ${words.chart} recorded ${period}.`}
        </p>
        // The bar being read keeps its color while the others fade.
        : <div role="img" aria-label={title} className="mt-4 h-56 @3xl:h-74 [&_.recharts-bar-rectangle]:transition-opacity [&:has(.recharts-active-bar)_.recharts-bar-rectangle:not(:has(.recharts-active-bar))]:opacity-40">
          <ResponsiveContainer>
            <ComposedChart data={data} margin={{ top: 6, right: 0, left: 1, bottom: 0 }} barCategoryGap="24%">
              <CartesianGrid horizontal={false} vertical={!bars} syncWithTicks stroke="var(--border)" />
              {/* A line every few days back from the last, and one at the start. Only the ends are named. */}
              <XAxis dataKey="at" interval={0} ticks={data.filter((_, i) => i === 0 || (data.length - 1 - i) % Math.ceil(data.length / 7) === 0).map(row => row.at)} tickLine={false} axisLine={false}
                tick={({ x, y, payload }) => payload.value === start || payload.value === end
                  ? <text x={x} y={y} dy={14} {...TICK} textAnchor={payload.value === start ? 'start' : 'end'}>{(report.days > 366 ? axisYear : axis).format(Date.parse(payload.value))}</text> : <g />} />
              {/* Follower totals move little against their size, so their axis doesn't start at zero. */}
              <YAxis orientation="right" tickFormatter={v => fmt(metric, v)} allowDecimals={false} domain={max ? [0, max] : ['auto', 'auto']} ticks={max ? ticksTo(max, metric !== 'engagement') : undefined}
                tickLine={false} axisLine={false} width={44} tick={TICK} />
              <Tooltip content={({ active, label }) => active ? reading(label) : null} cursor={bars ? false : { stroke: 'var(--muted-foreground)' }} />
              {before && <Line name={against} dataKey="before" type="monotone" stroke="var(--muted-foreground)" strokeWidth={1.5} strokeOpacity={0.6} dot={false} activeDot={false} isAnimationActive={false} />}
              {bars ? <BarStack radius={[4, 4, 0, 0]}>
                {chart.stacks.map((s, i) => <Bar key={s.id} name={s.name} dataKey={`values.${i}`} fill={s.color}
                  fillOpacity={faded(s.id) ? 0.25 : 1} stroke="var(--background)" maxBarSize={32} activeBar isAnimationActive={false} />)}
              </BarStack>
                : chart.stacks.map((s, i) => <Line key={s.id} name={s.name} dataKey={`values.${i}`} type="monotone" stroke={s.color} strokeWidth={2} opacity={faded(s.id) ? 0.25 : 1}
                  dot={dots(data.map(row => row.values[i]), s.color, faded(s.id) ? 0.25 : 1)} activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />)}
              {summed && <Line name="Total" dataKey="whole" type="monotone" stroke="var(--foreground)" strokeWidth={2} dot={dots(data.map(row => row.whole), 'var(--foreground)')}
                activeDot={{ r: 4, strokeWidth: 0 }} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>}
      {drawn && (byPost || chart.weekly || before?.every(v => v == null)) && <p className="mt-2 text-muted-foreground">
        {[byPost && 'These are all-time views, on the day each post went out.', chart.weekly && `Each ${bars ? 'bar' : 'point'} is a week.`,
          before?.every(v => v == null) && `Not every channel has numbers for ${against}.`].filter(Boolean).join(' ')}
      </p>}
      {accounts.length > 0 && metric === 'engagement' && <p className="mt-2 text-muted-foreground">{ownNumber(report)}</p>}
      {metric === 'followers' && sources(report).includes('YouTube') && <p className="mt-2 text-muted-foreground">
        YouTube only gives today’s total. Glacier estimates the earlier ones from the subscribers won and lost each day.
      </p>}
    </section>
  </div>;
}
