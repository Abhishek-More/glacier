import { ChevronDown } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty } from '../../components/bits';
import { Jump } from '../../components/client';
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
const GRID = 'flex items-center @4xl/main:grid @4xl/main:grid-cols-(--columns) @4xl/main:items-stretch';
const CELL = 'hidden items-center justify-end pr-4 tabular-nums @4xl/main:flex';

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = (usd: number | null | undefined) => usd == null ? '–' : usd > 0 && usd < 0.005 ? '<$0.01' : dollars.format(usd);
const count = (n: number | null | undefined) => n == null ? '–' : n.toLocaleString('en-US');
const minus = (a: number | null | undefined, b: number | null | undefined) => a == null || b == null ? null : a - b;
const monthName = (key: string, month: 'short' | 'long' = 'short', year?: 'numeric') =>
  new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-US', { month, year, timeZone: 'UTC' });
const find = (month: Month | undefined, provider: string) => month?.rows.find(r => r.provider === provider);

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<ShellLoading section="/costs" />}>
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
    <Jump label="Month" value={period.key} options={keys.toReversed().map(key => ({ value: key, label: monthName(key, 'long', 'numeric'), href: href(key) }))} />
  </>;

  return <Shell section="/costs" header={header}>
    <div style={{ '--columns': `minmax(13rem,1fr) repeat(${columns.length},minmax(0,6.75rem)) ${live ? 'minmax(0,7.5rem) ' : ''}minmax(0,6.5rem) 2rem` } as React.CSSProperties}>
      <div className="flex flex-wrap items-end border-b border-foreground/20 [--bar:7.5rem] @4xl/main:grid @4xl/main:grid-cols-(--columns) @4xl/main:items-stretch @4xl/main:[--bar:12.5rem]">
        <div className="flex w-full flex-col justify-between pb-4 @4xl/main:w-auto @4xl/main:pt-3 @4xl/main:pb-2.5">
          <div>
            <p className="font-medium text-muted-foreground">{spent(period.key, live)}</p>
            <p className="text-[52px]/15 font-[620] tracking-[-0.055em] tabular-nums">{money(period.spend)}</p>
          </div>
          <span className="hidden font-medium text-muted-foreground @4xl/main:block">Provider</span>
        </div>
        {columns.map(c => <Link key={c.key} href={href(c.key)} aria-current={c.key === period.key ? 'page' : undefined}
          className={cn('group flex min-w-0 grow basis-1 flex-col items-center justify-end rounded-t-lg pt-4 @4xl/main:items-end @4xl/main:pt-7 @4xl/main:pr-4',
            c.key === period.key ? 'bg-primary/7' : 'hover:bg-muted/60')}>
          <Bar usd={c.spend} max={max} segments={c.rows.map(r => ({ provider: r.provider, usd: r.usd }))} strong={c.key === period.key} />
          <span className="flex h-9 items-center font-medium text-muted-foreground group-aria-[current=page]:font-semibold group-aria-[current=page]:text-primary">{monthName(c.key)}</span>
        </Link>)}
        {live && <div className="flex min-w-0 grow basis-1 flex-col items-center justify-end pt-4 @4xl/main:items-end @4xl/main:pr-4">
          <Bar usd={period.forecast} max={max} segments={period.rows.map(r => ({ provider: r.provider, usd: expected(r) }))} projected />
          <span className="flex h-9 items-center font-medium text-muted-foreground"><span className="@4xl/main:hidden">Est.</span><span className="hidden @4xl/main:inline">Forecast</span></span>
        </div>}
        <span className={cn(CELL, 'h-9 self-end font-medium text-muted-foreground')}>{versus}</span>
      </div>

      {rows.length === 0 && <Empty>No priced sources for this month.</Empty>}
      {rows.map(row => {
        const before = find(previous, row.provider);
        const parts = services(row), earlier = services(before);
        const pace = live && row.usd && row.forecast != null ? row.forecast / row.usd : 1;
        const warning = problem(row, live);
        // The first day of a month has no forecast yet, so there is nothing fair to compare.
        const change = live && row.forecast == null && row.usd ? null : minus(expected(row), before?.usd);
        return <Collapsible key={row.provider} className="border-b">
          <div className={cn(GRID, 'relative h-17 hover:bg-muted/30')}>
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <ProviderLogo provider={row.provider} label={row.label} />
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[15px] font-semibold">
                  <span className="truncate">{row.label}</span>
                  <span aria-hidden className="size-2.25 shrink-0 rounded-[2px]" style={{ background: COLORS[row.provider] }} />
                </p>
                <p className={cn('truncate text-[13px]', warning ? 'font-medium text-warning' : 'text-muted-foreground')}>{warning ?? KINDS[row.kind]}</p>
              </div>
            </div>
            <Values {...shared} values={columns.map(c => money(find(c, row.provider)?.usd))} forecast={money(expected(row))}
              change={change} versus={versus} />
            <CollapsibleTrigger aria-label={`${row.label} details`}
              className="group flex w-8 items-center justify-end after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">
              <ChevronDown aria-hidden className="size-4 text-muted-foreground transition-transform group-data-panel-open:rotate-180" />
            </CollapsibleTrigger>
          </div>
          <CollapsibleContent className="border-t bg-muted/30 text-[13px]">
            {[...parts].map(([name, usd]) => <div key={name} className={cn(GRID, 'h-13 border-b border-border/60 last:border-b-0 @4xl/main:h-10.5')}>
              <span className="min-w-0 flex-1 self-center truncate pl-12.5">{name}</span>
              <Values {...shared} values={columns.map(c => money(services(find(c, row.provider)).get(name)))} forecast={money(usd * pace)}
                change={earlier.size ? usd * pace - (earlier.get(name) ?? 0) : null} versus={versus} />
              <span className="w-8" />
            </div>)}
            {parts.size === 0 && <p className="py-3 pr-4 pl-12.5 text-muted-foreground">{row.detail}</p>}
          </CollapsibleContent>
        </Collapsible>;
      })}

      <div className={cn(GRID, 'h-14 border-b text-[15px] font-semibold')}>
        <span className="flex-1 self-center">Cost per video</span>
        <Values {...shared} values={columns.map(c => money(c.perVideo))} change={minus(period.perVideo, previous?.perVideo)} versus={versus} />
        <span className="w-8" />
      </div>
      <div className={cn(GRID, 'h-12 border-b')}>
        <span className="flex-1 self-center text-[15px] font-semibold">Videos rendered</span>
        <Values {...shared} values={columns.map(c => count(c.rendered))} change={minus(period.rendered, previous?.rendered)} versus={versus} format={count} />
        <span className="w-8" />
      </div>

      <div className="flex flex-wrap justify-between gap-x-6 gap-y-2 py-3.5 text-muted-foreground">
        {free.length > 0 && <p><span className="font-medium text-foreground">Free tier, $0.00</span> {free.map(r => r.label).join(', ')}</p>}
        {missing.length > 0 && <p><span className="font-medium text-warning">Not counted, no bill found</span> {missing.map(r => r.failed ? `${r.label} (sync failed)` : r.label).join(', ')}</p>}
        {receiptsFailed && <p className="font-medium text-warning">Receipt sync failed. Earlier receipts are kept.</p>}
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

function Bar({ usd, max, segments, strong, projected }: {
  usd: number | null; max: number; segments: { provider: string; usd: number | null }[]; strong?: boolean; projected?: boolean;
}) {
  const parts = Object.keys(COLORS).flatMap(provider => segments.filter(s => s.provider === provider && s.usd)).reverse();
  return <>
    <span className={cn('pb-1.5 text-[13px] font-medium tabular-nums @4xl/main:text-[15px]', strong && 'font-semibold')}>
      <span className="@4xl/main:hidden">{usd == null ? '–' : whole.format(usd)}</span>
      <span className="hidden @4xl/main:inline">{money(usd)}</span>
    </span>
    <span aria-hidden className="flex w-9 max-w-full flex-col gap-0.5 @4xl/main:w-14.5">
      {parts.map(s => <span key={s.provider} className={cn('first:rounded-t-[5px]', projected && 'border-[1.5px]')} style={{
        height: `max(3px, calc(var(--bar) * ${s.usd! / max}))`,
        ...projected ? { borderColor: COLORS[s.provider], background: `color-mix(in srgb, ${COLORS[s.provider]} 10%, transparent)` } : { background: COLORS[s.provider] },
      }} />)}
    </span>
  </>;
}

/** Month, forecast and change cells on wide screens; the selected month and its change on narrow ones. */
function Values({ columns, selected, live, values, forecast, change, versus, format = money }: {
  columns: Month[]; selected: string; live: boolean; values: string[]; forecast?: string; change?: number | null; versus?: string; format?: (n: number) => string;
}) {
  const amount = change == null ? null : Math.round(change * 100) / 100;
  const tone = !amount || format === count ? 'text-muted-foreground' : amount > 0 ? 'font-semibold text-warning' : 'font-semibold text-success';
  const text = amount == null ? '–' : `${amount > 0 ? '+' : amount < 0 ? '−' : ''}${format(Math.abs(amount))}`;
  return <>
    {columns.map((c, i) => <span key={c.key} className={cn(CELL, c.key === selected && 'bg-primary/7 font-semibold')}>
      <span className="sr-only">{monthName(c.key)} </span>{values[i]}
    </span>)}
    {live && <span className={CELL}>{forecast && <><span className="sr-only">Forecast </span>{forecast}</>}</span>}
    <span className={cn(CELL, tone)}>{change !== undefined && versus && <><span className="sr-only">{versus} </span>{text}</>}</span>
    <span className="flex flex-col items-end tabular-nums @4xl/main:hidden">
      <span className="font-semibold">{values[columns.findIndex(c => c.key === selected)]}</span>
      {amount != null && versus && <span className={cn('text-[13px]', tone)}>{amount ? `${text} ${versus}` : 'No change'}</span>}
    </span>
  </>;
}
