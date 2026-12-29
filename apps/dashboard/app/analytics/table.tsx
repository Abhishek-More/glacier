'use client';

import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { Button } from '../../components/ui/button';
import { TableHead } from '../../components/ui/table';
import { cn } from '../../lib/utils';

const PAGE = 10;
const FIRST = 8, STEP = 40;
/** Rows of a table that make it onto paper. */
const PRINTED = 50;
/** True while the page is being printed: every tab shows, and tables show more than one page. */
export const Printing = createContext(false);

// Container breakpoints: the page is ~796px wide at a 1024px viewport.
export const LG = 'hidden @4xl:table-cell';
/** A column of numbers. */
export const NUM = 'text-right tabular-nums @4xl:min-w-32';
/** Rows touch the page's edges, their text doesn't. */
export const ROW = 'relative [&>:first-child]:pl-(--edge) [&>:last-child]:pr-(--edge)';
/** What a row's main link or button looks like. */
export const MAIN = 'truncate rounded-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/50';

export const int = (n: number | null) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
export const pct = (n: number | null) => (n == null ? '–' : `${Math.abs(n) < 0.05 ? '0.0' : n.toFixed(1)}%`);

export function useSort<K extends string>(initial: K) {
  const [[key, dir], set] = useState<[K, number]>([initial, 1]);
  const sort = <T extends Record<K, number | null>>(rows: T[]) => [...rows].sort((a, b) => {
    const x: number | null = a[key], y: number | null = b[key];
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (y - x) * dir;
  });
  const button = (k: K, label: ReactNode) => (
    <button type="button" onClick={() => set([k, k === key ? -dir : 1])}
      className={cn('inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5',
        k === key && 'text-foreground')}>
      {label}{k !== key ? <ChevronsUpDown aria-hidden className="opacity-60" /> : dir > 0 ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />}
    </button>
  );
  const th = (k: K, label: ReactNode, className?: string) => (
    <TableHead key={k} aria-sort={k === key ? (dir > 0 ? 'descending' : 'ascending') : undefined} className={cn('text-right', className)}>
      {button(k, label)}
    </TableHead>
  );
  return { key, dir, set, sort, th };
}

/** The rows of the open page. It resets whenever `sig` (the sort) changes and clamps when rows shrink. `total` counts rows that aren't here yet. */
export function usePage<T>(rows: T[], sig = '', total = rows.length) {
  const printing = useContext(Printing);
  const [at, set] = useState({ sig, page: 0 });
  const size = printing ? PRINTED : PAGE;
  const page = at.sig === sig && !printing ? Math.min(at.page, Math.max(0, Math.ceil(total / size) - 1)) : 0;
  return { page, size, total, shown: rows.slice(page * size, (page + 1) * size), turn: (page: number) => set({ sig, page }) };
}

/** On phones, the list grows instead of turning pages. */
export function useMore<T>(rows: T[], total = rows.length) {
  const [size, set] = useState(FIRST);
  const next = Math.min(total, size + STEP);
  return { size, shown: rows.slice(0, size), total, next, grow: () => set(next) };
}

export function More({ more: { shown, total, next, grow }, noun }: { more: ReturnType<typeof useMore>; noun: string }) {
  if (shown.length === total) return null;
  return <Button variant="ghost" onClick={grow} className="h-12 w-full rounded-none border-t-border print:hidden">
    {next === total ? `Show all ${total} ${noun}` : `Show ${next - shown.length} more ${noun}`}
  </Button>;
}

export function Note({ children }: { children: ReactNode }) {
  return <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t px-(--edge) py-2 text-muted-foreground">{children}</div>;
}

export function Pager({ pages: { page, size, total, turn }, noun }: { pages: ReturnType<typeof usePage>; noun: string }) {
  if (!total) return null;
  const last = Math.ceil(total / size) - 1;
  return (
    <div className="flex items-center gap-3">
      <span className="tabular-nums">{page * size + 1}–{Math.min(total, (page + 1) * size)} of {total.toLocaleString('en-US')} {noun}</span>
      {last > 0 && (
        <div className="flex gap-0.5 print:hidden">
          <Button variant="ghost" size="icon" aria-label="Previous page" disabled={!page} onClick={() => turn(page - 1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Next page" disabled={page >= last} onClick={() => turn(page + 1)}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
