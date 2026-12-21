'use client';

import { ChartLine, Download, Info } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { combine, engagement, percentChange, type Account, type Measure, type Report } from './model';
import { Picker } from './picker';

const METRICS: { key: Measure; label: string; noun: string }[] = [
  { key: 'views', label: 'Total views', noun: 'views' },
  { key: 'engagement', label: 'Engagement rate', noun: 'engagement' },
  { key: 'followers', label: 'New followers', noun: 'new followers' },
  { key: 'likes', label: 'Likes', noun: 'likes' },
  { key: 'comments', label: 'Comments', noun: 'comments' },
];
// One color per compared channel; alternate dashes keep crossing lines apart.
const COLORS = ['var(--primary)', '#B75512', '#087651', '#8B3FB5', '#C2185B', '#5B6B7F'];
const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 };
const ACCENT = COLORS[0];

const count = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 });
const fmt = (m: Measure, v: number | null) => (v == null ? '–' : m === 'engagement' ? `${v.toFixed(1)}%` : count.format(v));
const signed = (n: number, unit: string) => `${n > 0 ? '+' : ''}${n.toFixed(1)}${unit}`;
const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function Delta({ m, now, prior, plain }: { m: Measure; now: number | null; prior: number | null; plain?: boolean }) {
  // Engagement is already a rate, so its change is in percentage points.
  const d = m === 'engagement' ? (now == null || prior == null ? null : now - prior) : percentChange(now, prior);
  if (d == null) return null;
  const r = Math.round(d * 10) / 10;
  return <span className={cn('rounded-[5px] px-1.5 py-0.5 text-xs leading-[17px] font-[550] whitespace-nowrap',
    r > 0 ? 'bg-success/10 text-success' : r < 0 ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground', plain && 'bg-transparent p-0')}>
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
  const rows = [head, ...report.accounts.map(a => row(a, a.name, a)), row(report.total, 'All channels')];
  const url = URL.createObjectURL(new Blob([rows.map(r => r.map(v => cell(v ?? null)).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `glacier-analytics-${report.days}d.csv` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url));
}

type Props = { report: Report; platforms: string[]; selectedPlatform: string };

export function Overview({ report, platforms, selectedPlatform }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [metric, setMetric] = useState<Measure>('views');
  const query = useSearchParams();
  const selected = [...new Set(query.getAll('channel'))].slice(0, COLORS.length);
  const section = useRef<HTMLElement>(null);
  const single = selected.length === 1 ? selected[0] : '';
  useEffect(() => { if (single) section.current?.scrollIntoView({ block: 'nearest' }); }, [single]);

  const { days, accounts, total, previous } = report;
  const info = METRICS.find(m => m.key === metric)!;
  const go = (d: number, p: string) => {
    const q = new URLSearchParams();
    if (d !== 30) q.set('days', String(d));
    if (p) q.set('platform', p);
    if (p === selectedPlatform) for (const id of selected) q.append('channel', id);
    start(() => router.push(`/analytics${q.size ? `?${q}` : ''}`, { scroll: false }));
  };

  // Chart: all channels combined, one channel against its previous period, or several channels side by side.
  const chosen = selected.flatMap(id => accounts.find(a => a.id === id) ?? []);
  const multi = chosen.length > 1;
  const span = multi ? [] : chosen[0]?.daily ?? Array.from({ length: days * 2 }, (_, i) => combine(accounts.map(a => a.daily[i])));
  const dates = (chosen[0] ?? accounts[0])?.daily.slice(days).map(d => d.date) ?? [];
  const data = dates.map((date, i): Record<string, string | number | null> => {
    if (!multi) return { date, current: span[days + i][metric], previous: span[i][metric] };
    const row: Record<string, string | number | null> = { date };
    chosen.forEach((a, j) => { row[`series${j}`] = a.daily[days + i][metric]; });
    return row;
  });
  // Never overlay lifetime post totals with daily channel activity.
  const hasYouTube = (chosen.length ? chosen : accounts).some(a => platform(a.identifier).key === 'youtube');
  const pendingViews = chosen.reduce((sum, a) => sum + (a.pendingViews ?? 0), 0);
  const byPost = !hasYouTube && (multi ? chosen : [chosen[0]]).some((a, j) => {
    const key = multi ? `series${j}` : 'current';
    return !data.some(d => d[key] != null) && report.videos.some(v =>
      (!a || v.channelId === a.id) && (metric === 'engagement' ? engagement(v) : v[metric]) != null);
  });
  if (byPost) {
    const groups = chosen.length ? chosen : [null];
    groups.forEach((account, j) => {
      const videos = account ? report.videos.filter(v => v.channelId === account.id) : report.videos;
      const totals = Map.groupBy(videos, v => new Date(v.date).toISOString().slice(0, 10));
      for (const row of data) {
        const group = totals.get(String(row.date));
        delete row.previous;
        row[multi ? `series${j}` : 'current'] = group
          ? combine(group.map(v => ({ ...v, engagement: engagement(v) })))[metric] : null;
      }
    });
  }
  const series: { key: string; name: string; color: string; dash?: string; identifier?: string }[] = multi
    ? chosen.map((a, i) => ({ key: `series${i}`, name: a.name, identifier: a.identifier, color: COLORS[i], dash: i % 2 ? '5 5' : undefined }))
    : [{ key: 'current', name: byPost ? 'Post totals' : `Last ${days} days`, color: ACCENT }, { key: 'previous', name: `Previous ${days} days`, color: 'var(--muted-foreground)', dash: '4 5' }];
  const lines = series.map(s => ({ ...s, points: data.filter(r => r[s.key] != null).length })).filter(s => multi || s.points);
  const empty = !lines.some(s => s.key !== 'previous' && s.points);

  return <div className="flex min-w-0 flex-col gap-5">
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h1 className="text-[28px] leading-10 font-[620] tracking-[-0.045em] md:text-3xl md:leading-[42px]">Analytics</h1>
      <div className="flex min-w-0 items-center gap-2 max-sm:w-full sm:gap-2.5">
        <NativeSelect aria-label="Platform" value={selectedPlatform} onChange={e => go(days, e.target.value)} className="min-w-0 flex-1 sm:flex-none">
          <NativeSelectOption value="">All platforms</NativeSelectOption>
          {platforms.map(k => <NativeSelectOption key={k} value={k}>{platform(k).name}</NativeSelectOption>)}
        </NativeSelect>
        <NativeSelect aria-label="Date range" value={String(days)} onChange={e => go(Number(e.target.value), selectedPlatform)} className="min-w-0 flex-1 sm:flex-none">
          {[7, 14, 30].map(d => <NativeSelectOption key={d} value={d}>Last {d} days</NativeSelectOption>)}
        </NativeSelect>
        <Button variant="outline" disabled={!accounts.length} onClick={() => csv(report)} aria-label="Export channels as CSV">
          <Download /><span className="max-sm:hidden">Export</span>
        </Button>
      </div>
    </header>

    <div aria-busy={pending} className={cn('flex min-w-0 flex-col gap-5 transition-opacity', pending && 'opacity-60')}>
      <div role="group" aria-label="Metric" className="grid grid-cols-5 divide-x overflow-hidden rounded-xl border bg-card max-md:hidden">
        {METRICS.map(m => {
          const on = m.key === metric;
          return <button key={m.key} type="button" aria-pressed={on} onClick={() => setMetric(m.key)}
            className={cn('flex h-[88px] min-w-0 cursor-pointer flex-col justify-center gap-1 border-b-[3px] border-b-transparent px-4 pt-[3px] text-left hover:bg-muted/60 xl:px-5', on && 'border-b-primary bg-primary/5 hover:bg-primary/5')}>
            <span className={cn('flex items-center gap-1.5 text-[13px] text-muted-foreground', on && 'font-semibold text-primary')}>
              <span className="truncate">{m.label}</span><ChartLine size={14} className="hidden shrink-0 xl:block" />
            </span>
            <span className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              <span className="text-2xl leading-8 font-semibold tracking-[-0.04em] xl:text-[28px] xl:leading-[34px]">{fmt(m.key, total[m.key])}</span>
              <Delta m={m.key} now={total[m.key]} prior={previous[m.key]} />
            </span>
          </button>;
        })}
      </div>
      {report.coverage && <p className="-mt-2 flex gap-2 text-[13px] text-muted-foreground"><Info size={15} className="mt-0.5 shrink-0" />{report.coverage}</p>}

      <section ref={section} aria-labelledby="analytics-chart" className="min-w-0 scroll-mt-6 md:rounded-xl md:border md:bg-card md:px-5 md:py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
          <div className="min-w-0 md:hidden">
            <NativeSelect aria-label="Metric" size="sm" value={metric} onChange={e => setMetric(e.target.value as Measure)}>
              {METRICS.map(m => <NativeSelectOption key={m.key} value={m.key}>{m.label}</NativeSelectOption>)}
            </NativeSelect>
            <div className="flex flex-wrap items-center gap-x-2">
              <span className="text-[32px] leading-10 font-semibold tracking-[-0.04em]">{fmt(metric, total[metric])}</span>
              <Delta m={metric} now={total[metric]} prior={previous[metric]} plain />
            </div>
          </div>
          <h2 id="analytics-chart" className="text-lg leading-8 font-semibold tracking-[-0.02em] max-md:sr-only">{byPost ? info.label : `Daily ${info.noun}`}</h2>
          <ul aria-label="Chart legend" className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground max-md:order-last max-md:w-full md:ml-auto md:flex-1 md:justify-end">
            {lines.map(s => <li key={s.key} className="flex min-w-0 items-center gap-1.5">
              <svg width="20" height="10" aria-hidden className="shrink-0"><path d="M1 5H19" stroke={s.color} strokeWidth="2.2" strokeLinecap="round" strokeDasharray={s.dash} /></svg>
              {s.identifier && <PlatformIcon identifier={s.identifier} size={16} />}
              <span className="max-w-[160px] truncate" title={s.name}>{s.name}{!s.points && ' (no data)'}</span>
            </li>)}
          </ul>
          <div className="max-md:ml-auto"><Picker accounts={accounts} value={chosen.map(a => a.id)} max={COLORS.length} onApply={ids => {
            const url = new URL(location.href);
            url.searchParams.delete('channel');
            for (const id of ids) url.searchParams.append('channel', id);
            window.history.pushState(null, '', url);
          }} /></div>
        </div>
        {metric === 'views' && pendingViews > 0 && <p className="mt-2 text-xs text-muted-foreground">
          {pendingViews.toLocaleString('en-US')} views on newer posts await a daily breakdown from YouTube.
        </p>}
        {byPost && <p className="mt-2 text-xs text-muted-foreground">Lifetime post metrics by publish date, not daily activity.</p>}
        {empty
          ? <p className="mt-2 flex h-[140px] items-center justify-center rounded-lg bg-muted/50 px-6 text-center text-muted-foreground md:h-[164px]">
            {accounts.length ? `No daily ${info.noun} recorded in the last ${days} days.` : 'No channel analytics for this filter yet.'}
          </p>
          : <div role="img" aria-label={byPost ? `${info.label} by publish date` : `Daily ${info.noun} chart`} className="mt-2 h-[140px] md:h-[164px]">
            <ResponsiveContainer>
              <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <defs><linearGradient id="analytics-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={ACCENT} stopOpacity={0.18} /><stop offset="100%" stopColor={ACCENT} stopOpacity={0.015} /></linearGradient></defs>
                <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="3 4" />
                <XAxis dataKey="date" tickFormatter={day} tickLine={false} axisLine={false} minTickGap={24} tick={TICK} />
                <YAxis tickFormatter={v => fmt(metric, v)} allowDecimals={metric === 'engagement'} tickLine={false} axisLine={false} width={44} tick={TICK} />
                <Tooltip labelFormatter={l => day(String(l))} formatter={v => fmt(metric, typeof v === 'number' ? v : null)} />
                {/* Reverse so the first series paints on top; sparse series get dots so lone points stay visible. */}
                {lines.filter(s => s.points).reverse().map(s => {
                  const name = s.identifier ? `${s.name} · ${platform(s.identifier).name}` : s.name;
                  if (byPost) return <Bar key={s.key} name={name} dataKey={s.key} fill={s.color} maxBarSize={32} radius={[3, 3, 0, 0]} isAnimationActive={false} />;
                  const shared = { dataKey: s.key, name, stroke: s.color, strokeDasharray: s.dash, type: 'linear' as const, isAnimationActive: false, dot: s.points <= 3 && { r: 3, fill: s.color } };
                  return s.key === 'current'
                    ? <Area key={s.key} {...shared} strokeWidth={2.3} fill="url(#analytics-fill)" />
                    : <Line key={s.key} {...shared} strokeWidth={s.key === 'previous' ? 1.7 : 2.3} />;
                })}
              </ComposedChart>
            </ResponsiveContainer>
          </div>}
        <div role="group" aria-label="Other metrics" className="mt-5 flex divide-x overflow-x-auto md:hidden">
          {METRICS.filter(m => m.key !== metric).map(m => <button key={m.key} type="button" onClick={() => setMetric(m.key)}
            className="flex w-1/3 min-w-28 shrink-0 cursor-pointer flex-col gap-px px-2.5 text-left first:pl-0">
            <span className="truncate text-[13px] text-muted-foreground">{m.label === 'Engagement rate' ? 'Engagement' : m.label}</span>
            <span className="text-xl leading-[26px] font-semibold tracking-[-0.04em]">{fmt(m.key, total[m.key])}</span>
            <Delta m={m.key} now={total[m.key]} prior={previous[m.key]} plain />
          </button>)}
        </div>
      </section>
    </div>
  </div>;
}
