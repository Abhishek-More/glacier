import { CalendarDays, ChevronDown, CircleAlert } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty } from '../../components/bits';
import { LinkMenu } from '../../components/filter-menu';
import { Shell, ShellLoading } from '../../components/shell';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { costs, services, type Month, type Row } from '../../lib/costs';
import { studioPage } from '../../lib/data';
import { ago } from '../../lib/format';
import { studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { ProviderLogo } from './logo';

type Search = PageProps<'/costs'>['searchParams'];

// Chart stack, bottom to top.
const COLORS: Record<string, string> = { elevenlabs: 'light-dark(#14235a, #6272c9)', railway: 'light-dark(#2455e6, #2f62ff)', openai: '#9db6fa', r2: '#0f8b8d',
  vercel: '#8d96a5', neon: '#2fb98a', x: '#606772', domains: '#e0a33a' };
const KINDS: Record<Row['kind'], string> = { actual: 'Billed', estimated: 'Estimated', included: 'Free tier', unavailable: 'No bill found' };
// Wide screens share one column grid between the chart and every row. Narrow ones keep the chart, then name and amount.
const GRID = 'flex items-center px-4 md:px-5 @4xl/main:grid @4xl/main:grid-cols-(--columns) @4xl/main:items-stretch';
const ROW = 'min-h-14 @4xl/main:min-h-11';
const CELL = 'hidden items-center justify-end text-muted-foreground tabular-nums @4xl/main:flex';

/** A month in the chart. Its right edge is the right edge of the numbers under it. */
const COLUMN = 'flex min-w-0 grow basis-1 flex-col items-center justify-end pt-4 text-muted-foreground @4xl/main:items-end @4xl/main:pt-10';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = (usd: number | null | undefined) => usd == null ? '–' : usd > 0 && usd < 0.005 ? '<$0.01' : dollars.format(usd);
const count = (n: number | null | undefined) => n == null ? '–' : n.toLocaleString('en-US');
const minus = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null ? null : a - b;
const monthName = (key: string, month: 'short' | 'long' = 'short', year?: 'numeric') =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', { month, year, timeZone: 'UTC' });
const find = (month: Month | undefined, provider: string) => month?.rows.find(r => r.provider === provider);

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<ShellLoading section="/costs" flush />}>
    <Costs searchParams={searchParams} />
  </Suspense>;
}

async function Costs({ searchParams }: { searchParams: Search }) {
  'use cache: private';
  cacheLife('page');
  await studioPage();
  if (await studioAccess() !== 'open') return <Shell section="/costs"><Access /><Empty>Sign in to see billing and usage.</Empty></Shell>;
  const { month } = await searchParams;
  const { keys, current, period, previous, columns, receiptsFailed } = await costs(typeof month === 'string' ? month : undefined);
  const live = period.key === current;
  const synced = Math.max(0, ...period.rows.map(r => r.synced ? +r.synced : 0));
  const href = (key: string) => key === current ? '/costs' : `/costs?month=${key}`;

  const expected = (row: Row) => live ? row.forecast ?? row.usd : row.usd;
  const paid = new Set(columns.flatMap(c => c.rows.filter(r => r.usd).map(r => r.provider)));
  const rows = period.rows.filter(r => paid.has(r.provider)).sort((a, b) => (expected(b) ?? 0) - (expected(a) ?? 0));
  const free = period.rows.filter(r => !paid.has(r.provider) && r.usd != null);
  const missing = period.rows.filter(r => !paid.has(r.provider) && r.usd == null);
  const max = Math.max(...columns.map(c => c.spend ?? 0), live ? period.forecast ?? 0 : 0) || 1;
  const versus = previous && `vs. ${monthName(previous.key)}`;
  const shared = { columns, selected: period.key, live };

  const header = <>
    {synced > 0 && <span className="hidden text-muted-foreground sm:block">Updated {ago(synced)}</span>}
    <LinkMenu label="Month" icon={<CalendarDays />} variant="outline" value={period.key} options={keys.toReversed().map(key => ({ value: key, label: monthName(key, 'long', 'numeric'), href: href(key) }))} />
  </>;

  return <Shell section="/costs" flush header={header}>
    <div style={{ '--columns': `minmax(16rem,1fr) repeat(${columns.length + (live ? 2 : 1)},minmax(0,7.5rem)) 2rem` } as React.CSSProperties}>
      <div className={cn(GRID, 'flex-wrap items-end border-b [--bar:7.5rem] @4xl/main:[--bar:8.75rem]')}>
        <div className="flex w-full flex-col justify-between pt-5 pb-2 @4xl/main:w-auto @4xl/main:pt-6 @4xl/main:pb-0">
          <div>
            <p className="text-muted-foreground">{spent(period.key, live)}</p>
            <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{money(period.spend)}</p>
          </div>
          <span className="hidden h-9 items-center text-xs text-muted-foreground @4xl/main:flex">Provider</span>
        </div>
        {columns.map(c => <Link key={c.key} href={href(c.key)} aria-current={c.key === period.key ? 'page' : undefined}
          className={cn(COLUMN, 'group rounded-md outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50', c.key === period.key && 'font-medium text-foreground')}>
          <Bar usd={c.spend} max={max} segments={c.rows.map(r => ({ provider: r.provider, usd: r.usd }))}
            className={c.key === period.key ? undefined : 'opacity-65 transition-opacity group-hover:opacity-85'} />
          <span className="flex h-9 items-center text-xs">{monthName(c.key)}</span>
        </Link>)}
        {live && <div className={COLUMN}>
          <Bar usd={period.forecast} max={max} segments={period.rows.map(r => ({ provider: r.provider, usd: expected(r) }))} className="opacity-35" />
          <span className="flex h-9 items-center text-xs"><span className="@4xl/main:hidden">Est.</span><span className="hidden @4xl/main:inline">Forecast</span></span>
        </div>}
        <span className={cn(CELL, 'h-9 self-end text-xs')}>{versus}</span>
      </div>

      {rows.length === 0 && <div className="border-b"><Empty>No priced sources for this month.</Empty></div>}
      {rows.map(row => {
        const before = find(previous, row.provider);
        const parts = services(row), earlier = services(before);
        const pace = live && row.usd && row.forecast != null ? row.forecast / row.usd : 1;
        const warning = problem(row, live);
        // The first day of a month has no forecast yet, so there is nothing fair to compare.
        const change = live && row.forecast == null && row.usd ? null : minus(expected(row), before?.usd);
        return <Collapsible key={row.provider} className="border-b">
          <div className={cn(GRID, ROW, 'relative hover:bg-muted/50')}>
            <div className="flex min-w-0 flex-1 items-center gap-2.5 pr-3">
              <ProviderLogo provider={row.provider} label={row.label} />
              <div className="min-w-0 @4xl/main:flex @4xl/main:items-center @4xl/main:gap-2.5">
                <p className="flex items-center gap-2.5 font-medium @4xl/main:shrink-0">
                  <span className="truncate">{row.label}</span>
                  <span aria-hidden className="size-2 shrink-0 rounded-xs" style={{ background: COLORS[row.provider] }} />
                </p>
                <div className="text-xs text-muted-foreground @4xl/main:text-sm">{warning ? <Problem>{warning}</Problem> : KINDS[row.kind]}</div>
              </div>
            </div>
            <Values {...shared} values={columns.map(c => money(find(c, row.provider)?.usd))} forecast={money(expected(row))}
              change={change} versus={versus} />
            <CollapsibleTrigger data-nav-row aria-label={`${row.label} details`}
              className="group flex w-8 items-center justify-end outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">
              <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-data-panel-open:rotate-180" />
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="border-t bg-muted/30">
            {[...parts].map(([name, usd]) => <div key={name} className={cn(GRID, 'min-h-14 border-b border-border/60 last:border-b-0 @4xl/main:min-h-9')}>
              <span className="min-w-0 flex-1 self-center truncate pr-3 pl-6.5">{name}</span>
              <Values {...shared} values={columns.map(c => money(services(find(c, row.provider)).get(name)))} forecast={money(usd * pace)}
                change={earlier.size ? usd * pace - (earlier.get(name) ?? 0) : null} versus={versus} />
              <span className="w-8" />
            </div>)}
            {parts.size === 0 && <p className="py-2.5 pr-4 pl-10.5 text-muted-foreground md:pr-5 md:pl-11.5">{row.detail}</p>}
          </CollapsibleContent>
        </Collapsible>;
      })}

      <div className={cn(GRID, ROW, 'border-b')}>
        <span className="flex-1 self-center text-muted-foreground">Cost per video</span>
        <Values {...shared} values={columns.map(c => money(c.perVideo))} change={minus(period.perVideo, previous?.perVideo)} versus={versus} />
        <span className="w-8" />
      </div>
      <div className={cn(GRID, ROW, 'border-b')}>
        <span className="flex-1 self-center text-muted-foreground">Videos rendered</span>
        <Values {...shared} values={columns.map(c => count(c.rendered))} change={minus(period.rendered, previous?.rendered)} versus={versus} format={count} />
        <span className="w-8" />
      </div>

      <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 px-4 py-4 md:px-5">
        {free.length > 0 && <p className="text-muted-foreground">Free tier: {free.map(r => r.label).join(', ')}</p>}
        {missing.length > 0 && <Problem>No bill found for {missing.map(r => r.failed ? `${r.label} (sync failed)` : r.label).join(', ')}</Problem>}
        {receiptsFailed && <Problem>Receipt sync failed. Earlier receipts are kept.</Problem>}
      </div>
    </div>
  </Shell>;
}

function spent(key: string, live: boolean) {
  if (!live) return `Spent in ${monthName(key, 'long')}`;
  const day = new Date().getUTCDate();
  return `Spent ${monthName(key)} 1${day > 1 ? ` to ${day}` : ''}`;
}

function problem(row: Row, live: boolean) {
  if (row.failed) return row.synced ? `Sync failed, from ${ago(row.synced)}` : 'Sync failed';
  if (row.stale) return `Last synced ${ago(row.synced!)}`;
  if (live && row.percent != null && row.percent >= 80) return `${row.percent}% of credits used`;
}

/** Like `Status`, but it wraps: these can be longer than a phone or a narrow name column is wide. */
const Problem = ({ children }: { children: React.ReactNode }) => <p className="flex items-center gap-1.5 font-medium text-warning">
  <CircleAlert aria-hidden className="size-3.5 shrink-0" /><span>{children}</span>
</p>;

function Bar({ usd, max, segments, className }: { usd: number | null; max: number; segments: { provider: string; usd: number | null }[]; className?: string }) {
  const parts = Object.keys(COLORS).flatMap(provider => segments.filter(s => s.provider === provider && s.usd)).reverse();
  return <>
    <span className="pb-1.5 text-xs tabular-nums @4xl/main:text-sm">
      <span className="@4xl/main:hidden">{usd == null ? '–' : whole.format(usd)}</span>
      <span className="hidden @4xl/main:inline">{money(usd)}</span>
    </span>
    <span aria-hidden className={cn('flex w-9 max-w-full flex-col gap-0.5 @4xl/main:w-11', className)}>
      {parts.map(s => <span key={s.provider} className="rounded-sm" style={{ height: `max(3px, calc(var(--bar) * ${s.usd! / max}))`, background: COLORS[s.provider] }} />)}
    </span>
  </>;
}

/** Month, forecast and change cells on wide screens; the selected month and its change on narrow ones. */
function Values({ columns, selected, live, values, forecast, change, versus, format = money }: {
  columns: Month[]; selected: string; live: boolean; values: string[]; forecast?: string; change?: number | null; versus?: string; format?: (n: number) => string;
}) {
  const amount = change == null ? null : Math.round(change * 100) / 100;
  const text = amount == null ? '–' : `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${format(Math.abs(amount))}`;
  return <>
    {columns.map((c, i) => <span key={c.key} className={cn(CELL, c.key === selected && 'font-medium text-foreground')}>
      <span className="sr-only">{monthName(c.key)} </span>{values[i]}
    </span>)}
    {live && <span className={CELL}>{forecast && <><span className="sr-only">Forecast </span>{forecast}</>}</span>}
    <span className={cn(CELL, 'text-foreground/80')}>{change !== undefined && versus && <><span className="sr-only">{versus} </span>{text}</>}</span>
    <span className="flex flex-col items-end tabular-nums @4xl/main:hidden">
      <span className="font-medium">{values[columns.findIndex(c => c.key === selected)]}</span>
      {amount != null && versus && <span className="text-xs text-muted-foreground">{amount ? `${text} ${versus}` : 'No change'}</span>}
    </span>
  </>;
}
