'use client';

import { ChartLine, Download, Heart, Info, MessageCircle, UserPlus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { combine, engagement, percentChange, type Account, type Measure, type Report } from './model';
import { Picker } from './picker';

const METRICS = [
  { key: 'engagement', label: 'Engagement', icon: ChartLine, style: 'bg-[#F2EDFF] text-[#59369C]' },
  { key: 'followers', label: 'New followers', icon: UserPlus, style: 'bg-[#E3F7F3] text-[#006D61]' },
  { key: 'likes', label: 'Likes', icon: Heart, style: 'bg-[#FDECF3] text-[#9C2857]' },
  { key: 'comments', label: 'Comments', icon: MessageCircle, style: 'bg-[#FFF0E8] text-[#A34122]' },
] as const;
const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };

const count = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const fmt = (m: Measure, v: number | null) => (v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : count.format(v));
const signed = (n: number, unit: string) => `${n > 0 ? '+' : ''}${n.toFixed(1)}${unit}`;
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function Delta({ m, now, prior }: { m: Measure; now: number | null; prior: number | null }) {
  // Engagement is already a rate, so its change is in percentage points.
  const d = m === 'engagement' ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);
  if (d == null) return null;
  const r = Math.round(d * 10) / 10;
  return <span className={cn('rounded-[5px] px-1.5 py-0.5 text-xs leading-[17px] font-[550] whitespace-nowrap',
    r > 0 ? 'bg-success/10 text-success' : r < 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground')}>
    {signed(r, m === 'engagement' ? ' pp' : '%')}<span className="sr-only"> vs previous period</span>
  </span>;
}

function csv(report: Report) {
  // Text cells are quoted; a leading formula character is neutralised so spreadsheets never evaluate channel names.
  const cell = (v: string | number | null) => (v == null ? '' : typeof v === 'number' ? String(Math.round(v * 100) / 100)
    : `"${v.replace(/^\s*[=+\-@\t\r\n]/, "'$&").replace(/"/g, '""')}"`);
  const head = ['Channel', 'Platform', 'Handle', 'Brand', 'Posts', 'Views', 'Of which pending YouTube views', 'Views change %', 'Engagement %', 'New followers', 'Likes', 'Comments', 'Momentum'];
  const row = (s: Report['total'], name: string, a?: Account) => [name, a && platform(a.identifier).name, a?.profile, a?.brand, s.posts, s.views,
    a ? a.pendingViews : report.accounts.reduce((sum, channel) => sum + (channel.pendingViews ?? 0), 0),
    s.change, s.engagement, s.followers, s.likes, s.comments, a?.momentum];
  const rows = [head, ...report.accounts.map(a => row(a, a.name, a)), row(report.total, 'Total')];
  const url = URL.createObjectURL(new Blob([rows.map(r => r.map(v => cell(v ?? null)).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `glacier-analytics-${report.days}d.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

type Props = {
  report: Report; platforms: string[]; selectedPlatform: string;
  options: Pick<Account, 'id' | 'name' | 'identifier' | 'profile'>[]; selected: string[];
};

export function Overview({ report, platforms, selectedPlatform, options, selected }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [metric, setMetric] = useState<Measure>('views');
  const { days, accounts, brands, total, previous } = report;
  const go = (range: number, network: string, ids: string[]) => {
    const q = new URLSearchParams();
    if (range !== 30) q.set('days', String(range));
    if (network) q.set('platform', network);
    for (const id of ids) q.append('channel', id);
    start(() => router.push(`/analytics${q.size ? `?${q}` : ''}`, { scroll: false }));
  };

  const dates = accounts[0]?.daily.slice(days).map(d => d.date) ?? [];
  const metricName = METRICS.find(m => m.key === metric)?.label;
  const label = metricName?.toLowerCase() ?? 'views';
  const hasDaily = brands.some(b => b.daily.some(d => d[metric] != null));
  // A post's lifetime total isn't daily activity. Only switch the whole chart, never a single stack.
  const byPost = !hasDaily && !accounts.some(a => platform(a.identifier).key === 'youtube') &&
    report.videos.some(v => (metric === 'engagement' ? engagement(v) : v[metric]) != null);
  const data = dates.map(date => ({ date, values: [] as (number | null)[] }));
  for (const b of brands) {
    if (!byPost) {
      data.forEach((row, i) => row.values.push(b.daily[i][metric]));
      continue;
    }
    const posts = Map.groupBy(report.videos.filter(v => b.channelIds.includes(v.channelId)), v => new Date(v.date).toISOString().slice(0, 10));
    for (const row of data) {
      const group = posts.get(row.date);
      row.values.push(group ? combine(group.map(v => ({ ...v, engagement: engagement(v) })))[metric] : null);
    }
  }
  const title = byPost ? `Post ${label} by publish date` : `Daily ${label} by brand`;
  const pendingViews = accounts.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const hasBars = data.some(row => row.values.some(v => v != null && v !== 0));

  return <div className="@container flex min-w-0 flex-col gap-4" aria-busy={pending}>
    <header className="flex flex-wrap items-center justify-between gap-2">
      <span className="hidden text-sm font-medium text-muted-foreground @3xl:block">
        {dates.length > 0 && `${day(dates[0])} – ${day(dates[days - 1])}`}
      </span>
      <fieldset disabled={pending} aria-label="Analytics filters"
        className="grid w-full min-w-0 grid-cols-2 gap-2 @xl:ml-auto @xl:flex @xl:w-auto @xl:gap-2.5">
        <NativeSelect aria-label="Platform" value={selectedPlatform} onChange={e => go(days, e.target.value, [])} className="min-w-0 w-full @xl:w-fit">
          <NativeSelectOption value="">All platforms</NativeSelectOption>
          {platforms.map(k => <NativeSelectOption key={k} value={k}>{platform(k).name}</NativeSelectOption>)}
        </NativeSelect>
        <Picker accounts={options} value={selected} onApply={ids => go(days, selectedPlatform, ids)} />
        <NativeSelect aria-label="Date range" value={String(days)} onChange={e => go(Number(e.target.value), selectedPlatform, selected)} className="min-w-0 w-full @xl:w-fit">
          {[7, 14, 30].map(d => <NativeSelectOption key={d} value={d}>Last {d} days</NativeSelectOption>)}
        </NativeSelect>
        <Button variant="outline" disabled={!accounts.length} onClick={() => csv(report)} aria-label="Export channels as CSV">
          <Download />Export
        </Button>
      </fieldset>
    </header>

    <section aria-labelledby="analytics-chart" className="grid overflow-hidden rounded-2xl border bg-card @3xl:grid-cols-[minmax(288px,28%)_1fr]">
      <div className="min-w-0 border-b bg-[#F8F9FD] p-5 @3xl:border-r @3xl:border-b-0 @5xl:p-6">
        <button type="button" onClick={() => setMetric('views')} aria-pressed={metric === 'views'}
          className="group flex cursor-pointer flex-col items-start rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring">
          <span className="text-base font-medium text-muted-foreground group-hover:text-primary">Total views</span>
          <span className="flex flex-wrap items-center gap-x-3">
            <span className="text-[44px] leading-[1.15] font-semibold tracking-[-0.055em] @5xl:text-[56px]" title={total.views?.toLocaleString('en-US')}>{fmt('views', total.views)}</span>
            <Delta m="views" now={total.views} prior={previous.views} />
          </span>
        </button>
        <p className="mt-1 text-sm text-muted-foreground">
          Across {accounts.length} {accounts.length === 1 ? 'channel' : 'channels'}
          {total.posts != null && ` and ${total.posts} ${total.posts === 1 ? 'post' : 'posts'}`}
        </p>
        <h3 className="mt-5 mb-2 text-base font-semibold tracking-tight">{metricName ?? 'View share'}</h3>
        <ul aria-label="Chart legend" className="max-h-44 overflow-y-auto">
          {brands.map(b => <li key={b.id} className="flex items-center gap-2 border-t py-2.5 tabular-nums">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} />
            <span className="mr-auto truncate font-medium" title={b.name}>{b.name}</span>
            <span className="font-semibold" title={b[metric]?.toLocaleString('en-US')}>{fmt(metric, b[metric])}</span>
            {metric === 'views' && <span className="w-14 text-right text-muted-foreground">
              {total.views && b.views != null ? `${(100 * b.views / total.views).toFixed(1)}%` : '–'}
            </span>}
          </li>)}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col p-4 @3xl:p-6">
        <h2 id="analytics-chart" className="text-[19px] font-semibold tracking-tight">{title}</h2>
        {byPost && <p className="text-xs text-muted-foreground">Lifetime post metrics, not daily activity.</p>}
        {!hasBars
          ? <p className="grid min-h-40 flex-1 place-items-center text-center text-muted-foreground">
            {metric === 'views' && pendingViews > 0
              ? `YouTube hasn’t reported the daily breakdown for ${pendingViews.toLocaleString('en-US')} views on newer posts yet.`
              : `No ${byPost ? 'post' : 'daily'} ${label} recorded in the last ${days} days.`}
          </p>
          : <div role="img" aria-label={title} className="mt-4 h-48 flex-auto @3xl:h-58">
            <ResponsiveContainer>
              <BarChart data={data} margin={{ top: 6, right: 0, left: 0, bottom: 0 }} barCategoryGap="13%">
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} tickMargin={10} />
                <YAxis tickFormatter={v => fmt(metric, v)} allowDecimals={metric === 'engagement'} tickLine={false} axisLine={false} width={45} tick={TICK} />
                <Tooltip labelFormatter={l => day(String(l))} formatter={v => fmt(metric, typeof v === 'number' ? v : null)}
                  cursor={{ fill: 'var(--muted)', opacity: 0.5 }} contentStyle={{ borderRadius: 10, borderColor: 'var(--border)' }} />
                {brands.map((b, i) => <Bar key={b.id} name={b.name} dataKey={`values.${i}`} fill={b.color}
                  stackId={metric === 'engagement' ? undefined : 'brands'} radius={3} stroke="var(--card)" maxBarSize={48} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>}
      </div>
    </section>

    <div role="group" aria-label="Chart metrics" className="grid grid-cols-2 gap-y-3 border-b pb-5 @3xl:grid-cols-4 @3xl:divide-x @3xl:pt-1">
      {METRICS.map(({ key, label, icon: Icon, style }) => <button key={key} type="button" aria-pressed={metric === key}
        onClick={() => setMetric(metric === key ? 'views' : key)}
        className="group flex min-w-0 cursor-pointer items-center gap-2 rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring @3xl:px-3 @5xl:gap-4 @5xl:px-6">
        <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl @sm:flex @3xl:hidden @4xl:flex', style)}><Icon size={21} /></span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground group-hover:text-primary group-aria-pressed:font-semibold group-aria-pressed:text-primary">
            {label}<ChartLine size={14} />
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-2xl leading-8 font-semibold tracking-[-0.04em] @5xl:text-[28px]">{fmt(key, total[key])}</span>
            <Delta m={key} now={total[key]} prior={previous[key]} />
          </span>
        </span>
      </button>)}
    </div>
    {report.coverage && <details className="text-[13px] text-muted-foreground">
      <summary className="w-fit cursor-pointer hover:text-foreground">
        <Info className="mr-1 inline" size={14} />
        {pendingViews && hasBars && metric === 'views'
          ? `Totals include ${pendingViews.toLocaleString('en-US')} views not yet in the daily chart`
          : 'Data coverage and reporting delays'}
      </summary>
      <p className="mt-1">{report.coverage}</p>
    </details>}
  </div>;
}
