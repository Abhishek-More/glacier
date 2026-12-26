'use client';

import { ArrowRight, ChartLine, Heart, MessageCircle, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { clock, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { ExportMenu, Filters } from './filters';
import { filterText, kept, percentChange, type Metric, type Report, type Summary } from './model';
import { address, span } from './range';
import { RangePicker } from './range-picker';
import { TICK, TOOLTIP } from './retention';

const CARDS = [
  { key: 'engagement', label: 'Engagement', icon: ChartLine, style: 'bg-[#F2EDFF] text-[#59369C] dark:bg-[#2B2344] dark:text-[#B79BF5]' },
  { key: 'followers', label: 'New followers', icon: UserPlus, style: 'bg-[#E3F7F3] text-[#006D61] dark:bg-[#123532] dark:text-[#5FD3C6]' },
  { key: 'likes', label: 'Likes', icon: Heart, style: 'bg-[#FDECF3] text-[#9C2857] dark:bg-[#3B1E2C] dark:text-[#F58AB8]' },
  { key: 'comments', label: 'Comments', icon: MessageCircle, style: 'bg-[#FFF0E8] text-[#A34122] dark:bg-[#3C241B] dark:text-[#FF9F7A]' },
] as const;
const METRICS: Record<Metric, { pill: string; total: string; split: string; chart: string }> = {
  views: { pill: 'Views', total: 'Total views', split: 'View share', chart: 'views' },
  followers: { pill: 'Followers', total: 'Followers', split: 'Followers', chart: 'followers in total' },
  posts: { pill: 'Posts', total: 'Posts published', split: 'Posts', chart: 'posts published' },
  engagement: { pill: 'Engagement', total: 'Engagement', split: 'Engagement', chart: 'engagement' },
};

const count = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const fmt = (m: string, v: number | null) => (v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : count.format(v));
const plus = (n: number, text: string) => `${n > 0 ? '+' : ''}${text}`;
const hours = (minutes: number | null) => minutes == null ? '–' : minutes < 600 ? `${Math.round(minutes)} min` : `${count.format(minutes / 60)} h`;
const axis = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const axisYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function Chip({ value, text, title }: { value: number; text: string; title: string }) {
  return <span title={title} className={cn('rounded-[5px] px-1.5 py-0.5 text-xs leading-[17px] font-[550] whitespace-nowrap',
    value > 0 ? 'bg-success/10 text-success' : value < 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
    {plus(value, text)}<span className="sr-only"> {title}</span>
  </span>;
}

function Delta({ rate, now, prior, against }: { rate?: boolean; now: number | null; prior: number | null; against: string }) {
  // Engagement is already a rate, so its change is in percentage points.
  const d = rate ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);
  if (d == null) return null;
  const r = Math.round(d * 10) / 10;
  return <Chip value={r} text={`${r.toFixed(1)}${rate ? ' pp' : '%'}`} title={`vs ${against}`} />;
}

/** The dates, filters and chosen channel, shared with the See more page. `children` go next to the dates. */
export function Head({ report, today, children }: { report: Report; today: string; children?: ReactNode }) {
  const { range, gaps, accounts, filter } = report;
  const against = range.compare ? span(range.compare) : '';
  const channel = filter.channel ? accounts[0] : undefined;
  const filters = filterText(report);
  return <>
    <div className="hidden print:block">
      <h1 className="text-2xl font-semibold tracking-tight">Social media report</h1>
      <p className="mt-1">{span(range)}{against && `, compared with ${against}`}</p>
      {filters && <p className="text-muted-foreground">Only {filters}</p>}
    </div>
    <header className="flex flex-wrap items-center gap-2">
      <div className="mr-auto min-w-0 @max-md:w-full print:hidden">
        <p className="text-sm font-medium text-muted-foreground">{span(range)}{against && <span className="font-normal"> compared with {against}</span>}</p>
      </div>
      <div className="flex gap-2 print:hidden">
        <RangePicker range={range} today={today} />
        {children}
      </div>
      <Filters report={report} />
      {gaps.length > 0 && <p className="w-full text-[13px] text-muted-foreground">{gaps.join(' ')}</p>}
    </header>
    {channel && <div className="flex min-w-0 items-center gap-3">
      <PlatformIcon identifier={channel.identifier} size={32} />
      <div className="min-w-0">
        <h2 className="truncate text-lg leading-6 font-semibold tracking-tight">{channel.name}</h2>
        <p className="truncate text-[13px] text-muted-foreground">
          {[platform(channel.identifier).name, channel.profile && `@${channel.profile.replace(/^@/, '')}`, channel.brand].filter(Boolean).join(' · ')}
        </p>
      </div>
    </div>}
  </>;
}

export function Overview({ report, today }: { report: Report; today: string }) {
  const { range, period, accounts, total, previous, youtube, chart, filter } = report;
  const params = useSearchParams();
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
  const unit = chart.weekly ? 'Weekly' : 'Daily';
  const title = bars === 'views' && chart.byPost ? 'Post views by publish date'
    : bars ? `${unit} ${words.chart} by ${chart.by}` : metric === 'followers' ? 'Followers over time' : `${unit} engagement`;
  const pendingViews = accounts.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const drawn = data.some(row => (row.stacks ?? [row.value]).some(v => v != null && v !== 0));
  const value = (s: Summary) => metric === 'followers' ? s.total : s[metric];
  const tag = report.options.tags.find(t => t.id === filter.tag);

  return <div className="@container flex min-w-0 flex-col gap-4">
    <Head report={report} today={today}><ExportMenu disabled={!accounts.length} /></Head>
    <section aria-labelledby="analytics-chart" className="grid overflow-hidden rounded-2xl border bg-card @3xl:grid-cols-[minmax(288px,28%)_1fr]">
      <div className="min-w-0 border-b bg-sidebar p-5 @3xl:border-r @3xl:border-b-0 @5xl:p-6">
        <p className="text-base font-medium text-muted-foreground">{words.total}</p>
        <p className="flex flex-wrap items-center gap-x-3">
          <span className="text-[44px] leading-[1.15] font-semibold tracking-[-0.055em] @5xl:text-[56px]" title={value(total)?.toLocaleString('en-US')}>{fmt(metric, value(total))}</span>
          {metric === 'followers' ? total.net != null && <Chip value={total.net} text={total.net.toLocaleString('en-US')} title={`net change ${period}`} />
            : <Delta rate={metric === 'engagement'} now={total[metric]} prior={previous[metric]} against={against} />}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {metric === 'followers' && previous.net != null ? `Net change, against ${plus(previous.net, previous.net.toLocaleString('en-US'))} in ${against}` : <>
            Across {accounts.length} {accounts.length === 1 ? 'channel' : 'channels'}
            {total.posts != null && ` and ${total.posts} ${total.posts === 1 ? 'post' : 'posts'}`}{tag && ` tagged ${tag.name}`}
          </>}
        </p>
        <h3 className="mt-5 mb-2 text-base font-semibold tracking-tight">{words.split}</h3>
        <ul aria-label="Chart legend" className="max-h-44 overflow-y-auto print:max-h-none">
          {chart.stacks.map(s => <li key={s.id} className="flex items-center gap-2 border-t py-2.5 tabular-nums">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
            <span className="mr-auto truncate font-medium" title={s.name}>{s.name}</span>
            <span className="font-semibold" title={value(s)?.toLocaleString('en-US')}>{fmt(metric, value(s))}</span>
            {metric !== 'engagement' && <span className="w-14 text-right text-muted-foreground">
              {value(total) && value(s) != null ? `${(100 * value(s)! / value(total)!).toFixed(1)}%` : '–'}
            </span>}
          </li>)}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col p-4 @3xl:p-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 id="analytics-chart" className="text-[19px] font-semibold tracking-tight">{title}</h2>
          <RadioGroup variant="pills" aria-label="Chart" value={metric} onValueChange={next => setMetric(next as Metric)} className="w-auto max-w-full print:hidden">
            {Object.entries(METRICS).map(([key, { pill }]) => <RadioGroupPill key={key} value={key} className="min-h-7 px-2.5 text-[13px]">{pill}</RadioGroupPill>)}
          </RadioGroup>
        </div>
        {bars === 'views' && chart.byPost && <p className="text-xs text-muted-foreground">Lifetime post metrics, not daily activity.</p>}
        {!drawn
          ? <p className="grid min-h-40 flex-1 place-items-center text-center text-muted-foreground">
            {metric === 'views' && pendingViews > 0
              ? `YouTube hasn’t reported the daily breakdown for ${pendingViews.toLocaleString('en-US')} views on newer posts yet.`
              : metric === 'followers' ? `No follower totals recorded for all of these channels ${period}.`
              : metric === 'posts' ? `No posts published ${period}.` : `No ${chart.byPost ? 'post' : 'daily'} ${words.chart} recorded ${period}.`}
          </p>
          : <div role="img" aria-label={title} className="mt-4 h-48 flex-auto @3xl:h-58">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 6, right: bars ? 0 : 8, left: 0, bottom: 0 }} barCategoryGap="13%">
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                <XAxis dataKey="at" tickFormatter={at => (report.days > 366 ? axisYear : axis).format(Date.parse(at))} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} tickMargin={10} />
                {/* Follower totals move little against their size, so their axis doesn't start at zero. */}
                <YAxis tickFormatter={v => fmt(metric, v)} allowDecimals={metric === 'engagement'} domain={metric === 'followers' ? ['auto', 'auto'] : undefined}
                  tickLine={false} axisLine={false} width={50} tick={TICK} />
                <Tooltip labelFormatter={at => span(chart.points.find(p => p.from === at) ?? { from: String(at), to: String(at) })} formatter={v => fmt(metric, typeof v === 'number' ? v : null)}
                  cursor={{ fill: 'var(--muted)', opacity: 0.5 }} contentStyle={TOOLTIP} />
                {bars ? chart.stacks.map((s, i) => <Bar key={s.id} name={s.name} dataKey={`stacks.${i}`} fill={s.color}
                  stackId="stacks" radius={3} stroke="var(--card)" maxBarSize={48} isAnimationActive={false} />)
                  : <Line name={words.total} dataKey="value" stroke="var(--chart-1)" strokeWidth={2} dot={data.length < 15} isAnimationActive={false} />}
                {before && <Line name={against} dataKey="before" stroke="var(--muted-foreground)" strokeWidth={1.7} strokeDasharray="4 4" dot={false} isAnimationActive={false} />}
              </ComposedChart>
            </ResponsiveContainer>
          </div>}
        {chart.before && drawn && <div className="mt-2 flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground print:hidden">
          <Label className="text-[13px] font-normal"><Checkbox checked={overlay} onCheckedChange={setOverlay} />Show {against}</Label>
          {before?.every(v => v == null) && <span>Not every channel has numbers for those days.</span>}
        </div>}
      </div>
    </section>

    <div className="grid grid-cols-2 gap-y-3 border-b pb-5 @3xl:grid-cols-4 @3xl:divide-x @3xl:pt-1">
      {CARDS.map(({ key, label, icon: Icon, style }) => <div key={key} className="flex min-w-0 items-center gap-2 @3xl:px-3 @5xl:gap-4 @5xl:px-6">
        <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl @sm:flex @3xl:hidden @4xl:flex', style)}><Icon size={21} /></span>
        <Stat label={label} text={fmt(key, total[key])}><Delta rate={key === 'engagement'} now={total[key]} prior={previous[key]} against={against} /></Stat>
      </div>)}
    </div>
    {accounts.length > 0 && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 print:hidden">
      <p className="text-[13px] text-muted-foreground">{youtube ? 'YouTube watch time and shares, takeaways and best times to post' : 'Takeaways and best times to post'}</p>
      <Button variant="outline" nativeButton={false} render={<Link href={address(params, {}, '/analytics/more')} />}>See more<ArrowRight /></Button>
    </div>}
  </div>;
}

/** Daily numbers the other platforms don't have. */
export function YouTube({ report: { youtube, range } }: { report: Report }) {
  if (!youtube) return null;
  const against = range.compare ? span(range.compare) : '';
  return <div className="@container min-w-0">
    <section aria-labelledby="youtube-only" className="break-inside-avoid border-b pb-5">
      <h2 id="youtube-only" className="mb-2 flex items-center gap-2 text-[13px] text-muted-foreground"><PlatformIcon identifier="youtube" size={18} />Only YouTube reports these per day</h2>
      <div className="grid grid-cols-2 gap-y-3 @3xl:grid-cols-4 @3xl:divide-x">
        {[
          { label: 'Shares', text: fmt('shares', youtube.now.shares), delta: <Delta now={youtube.now.shares} prior={youtube.previous.shares} against={against} /> },
          { label: 'Watch time', text: hours(youtube.now.minutes), delta: <Delta now={youtube.now.minutes} prior={youtube.previous.minutes} against={against} /> },
          { label: 'Average view', text: youtube.now.seconds == null ? '–' : clock(youtube.now.seconds), delta: <Delta now={youtube.now.seconds} prior={youtube.previous.seconds} against={against} /> },
          { label: 'Net new subscribers', text: kept(youtube.now) == null ? '–' : plus(kept(youtube.now)!, fmt('followers', kept(youtube.now))),
            delta: youtube.now.lost != null && <span className="text-xs text-muted-foreground">after {fmt('lost', youtube.now.lost)} left</span> },
        ].map(({ label, text, delta }) => <div key={label} className="min-w-0 @3xl:px-3 @3xl:first:pl-0 @5xl:px-6"><Stat label={label} text={text}>{delta}</Stat></div>)}
      </div>
    </section>
  </div>;
}

function Stat({ label, text, children }: { label: string; text: string; children: ReactNode }) {
  return <span className="flex min-w-0 flex-col gap-1">
    <span className="text-[13px] text-muted-foreground">{label}</span>
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
      <span className="text-2xl leading-8 font-semibold tracking-[-0.04em] @5xl:text-[28px]">{text}</span>
      {children}
    </span>
  </span>;
}
