'use client';

import { ChartLine, Download, Heart, MessageCircle, UserPlus } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Button } from '../../components/ui/button';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { combine, percentChange, type Account, type Measure, type Report } from './model';
import { span } from './range';
import { RangePicker } from './range-picker';

const METRICS = [
  { key: 'engagement', label: 'Engagement', icon: ChartLine, style: 'bg-[#F2EDFF] text-[#59369C] dark:bg-[#2B2344] dark:text-[#B79BF5]' },
  { key: 'followers', label: 'New followers', icon: UserPlus, style: 'bg-[#E3F7F3] text-[#006D61] dark:bg-[#123532] dark:text-[#5FD3C6]' },
  { key: 'likes', label: 'Likes', icon: Heart, style: 'bg-[#FDECF3] text-[#9C2857] dark:bg-[#3B1E2C] dark:text-[#F58AB8]' },
  { key: 'comments', label: 'Comments', icon: MessageCircle, style: 'bg-[#FFF0E8] text-[#A34122] dark:bg-[#3C241B] dark:text-[#FF9F7A]' },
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
  const link = Object.assign(document.createElement('a'), { href: url, download: `glacier-analytics-${report.range.from}-to-${report.range.to}.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

export function Overview({ report, today }: { report: Report; today: string }) {
  const { range, period, gaps, days, accounts, brands, total, previous } = report;
  const dates = accounts[0]?.daily.slice(days).map(d => d.date) ?? [];
  const hasDaily = brands.some(b => b.daily.some(d => d.views != null));
  // A post's lifetime total isn't daily activity. Only switch the whole chart, never a single stack.
  const byPost = !hasDaily && !accounts.some(a => platform(a.identifier).key === 'youtube') &&
    report.videos.some(v => v.views != null);
  const data = dates.map(date => ({ date, values: [] as (number | null)[] }));
  for (const b of brands) {
    if (!byPost) {
      data.forEach((row, i) => row.values.push(b.daily[i].views));
      continue;
    }
    const posts = Map.groupBy(report.videos.filter(v => b.channelIds.includes(v.channelId)), v => new Date(v.date).toISOString().slice(0, 10));
    for (const row of data) {
      const group = posts.get(row.date);
      row.values.push(group ? combine(group.map(v => ({ ...v, engagement: null }))).views : null);
    }
  }
  const title = byPost ? 'Post views by publish date' : 'Daily views by brand';
  const pendingViews = accounts.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const hasBars = data.some(row => row.values.some(v => v != null && v !== 0));

  return <div className="@container flex min-w-0 flex-col gap-4">
    <header className="flex flex-wrap items-center gap-2">
      <span className="mr-auto text-sm font-medium text-muted-foreground @max-md:w-full">{span(range)}</span>
      <RangePicker range={range} today={today} />
      <Button variant="outline" disabled={!accounts.length} onClick={() => csv(report)} aria-label="Export channels as CSV">
        <Download />Export
      </Button>
      {gaps.length > 0 && <p className="w-full text-[13px] text-muted-foreground">{gaps.join(' ')}</p>}
    </header>

    <section aria-labelledby="analytics-chart" className="grid overflow-hidden rounded-2xl border bg-card @3xl:grid-cols-[minmax(288px,28%)_1fr]">
      <div className="min-w-0 border-b bg-sidebar p-5 @3xl:border-r @3xl:border-b-0 @5xl:p-6">
        <p className="text-base font-medium text-muted-foreground">Total views</p>
        <p className="flex flex-wrap items-center gap-x-3">
          <span className="text-[44px] leading-[1.15] font-semibold tracking-[-0.055em] @5xl:text-[56px]" title={total.views?.toLocaleString('en-US')}>{fmt('views', total.views)}</span>
          <Delta m="views" now={total.views} prior={previous.views} />
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          Across {accounts.length} {accounts.length === 1 ? 'channel' : 'channels'}
          {total.posts != null && ` and ${total.posts} ${total.posts === 1 ? 'post' : 'posts'}`}
        </p>
        <h3 className="mt-5 mb-2 text-base font-semibold tracking-tight">View share</h3>
        <ul aria-label="Chart legend" className="max-h-44 overflow-y-auto">
          {brands.map(b => <li key={b.id} className="flex items-center gap-2 border-t py-2.5 tabular-nums">
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: b.color }} />
            <span className="mr-auto truncate font-medium" title={b.name}>{b.name}</span>
            <span className="font-semibold" title={b.views?.toLocaleString('en-US')}>{fmt('views', b.views)}</span>
            <span className="w-14 text-right text-muted-foreground">
              {total.views && b.views != null ? `${(100 * b.views / total.views).toFixed(1)}%` : '–'}
            </span>
          </li>)}
        </ul>
      </div>
      <div className="flex min-w-0 flex-col p-4 @3xl:p-6">
        <h2 id="analytics-chart" className="text-[19px] font-semibold tracking-tight">{title}</h2>
        {byPost && <p className="text-xs text-muted-foreground">Lifetime post metrics, not daily activity.</p>}
        {!hasBars
          ? <p className="grid min-h-40 flex-1 place-items-center text-center text-muted-foreground">
            {pendingViews > 0
              ? `YouTube hasn’t reported the daily breakdown for ${pendingViews.toLocaleString('en-US')} views on newer posts yet.`
              : `No ${byPost ? 'post' : 'daily'} views recorded ${period}.`}
          </p>
          : <div role="img" aria-label={title} className="mt-4 h-48 flex-auto @3xl:h-58">
            <ResponsiveContainer>
              <BarChart data={data} margin={{ top: 6, right: 0, left: 0, bottom: 0 }} barCategoryGap="13%">
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} tickMargin={10} />
                <YAxis tickFormatter={v => fmt('views', v)} allowDecimals={false} tickLine={false} axisLine={false} width={45} tick={TICK} />
                <Tooltip labelFormatter={l => day(String(l))} formatter={v => fmt('views', typeof v === 'number' ? v : null)}
                  cursor={{ fill: 'var(--muted)', opacity: 0.5 }} contentStyle={{ borderRadius: 10, borderColor: 'var(--border)', background: 'var(--popover)' }} />
                {brands.map((b, i) => <Bar key={b.id} name={b.name} dataKey={`values.${i}`} fill={b.color}
                  stackId="brands" radius={3} stroke="var(--card)" maxBarSize={48} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>}
      </div>
    </section>

    <div className="grid grid-cols-2 gap-y-3 border-b pb-5 @3xl:grid-cols-4 @3xl:divide-x @3xl:pt-1">
      {METRICS.map(({ key, label, icon: Icon, style }) => <div key={key} className="flex min-w-0 items-center gap-2 @3xl:px-3 @5xl:gap-4 @5xl:px-6">
        <span className={cn('hidden size-10 shrink-0 items-center justify-center rounded-xl @sm:flex @3xl:hidden @4xl:flex', style)}><Icon size={21} /></span>
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-[13px] text-muted-foreground">{label}</span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-2xl leading-8 font-semibold tracking-[-0.04em] @5xl:text-[28px]">{fmt(key, total[key])}</span>
            <Delta m={key} now={total[key]} prior={previous[key]} />
          </span>
        </span>
      </div>)}
    </div>
  </div>;
}
