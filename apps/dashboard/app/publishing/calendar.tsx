'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PostRow, When, useZone, type Item } from '../../components/posts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '../../lib/utils';
import { PostActions } from './controls';

const TONE = {
  neutral: 'bg-muted text-foreground',
  accent: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-destructive/10 text-destructive',
};
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHOWN = 3;

/** Month grid in the viewer's timezone; on phones only days with posts show, as an agenda. */
export function Calendar({ month, items, open, prev, next, current }: {
  month: string; // YYYY-MM
  items: Item[];
  open: boolean;
  prev: string | null;
  next: string | null;
  current: string;
}) {
  const timeZone = useZone();
  const [day, setDay] = useState<string | null>(null);
  const key = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const byDay = Map.groupBy(items.toSorted((a, b) => Date.parse(a.date) - Date.parse(b.date)), i => key.format(new Date(i.date)));
  const first = new Date(`${month}-01T00:00:00Z`);
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const today = key.format(new Date());
  const title = first.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const label = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  const empty = ![...byDay.keys()].some(k => k.startsWith(month));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
        <h3 className="font-[610]" aria-live="polite">{title}</h3>
        <nav aria-label="Calendar months" className="flex items-center gap-2">
          {month !== current && <Button variant="outline" nativeButton={false} render={<Link href="/publishing" />}>This month</Button>}
          <NavLink href={prev} label="Previous month"><ChevronLeft size={16} aria-hidden /></NavLink>
          <NavLink href={next} label="Next month"><ChevronRight size={16} aria-hidden /></NavLink>
        </nav>
      </div>
      <p className="border-b px-5 py-2 text-xs text-muted-foreground">Times in {timeZone}</p>
      {empty && <p className="px-5 py-6 text-center text-muted-foreground sm:hidden">No posts this month.</p>}
      <div className="grid sm:grid-cols-7">
        {WEEKDAYS.map(d => <div key={d} aria-hidden className="hidden border-b px-2 py-1.5 text-xs font-medium text-muted-foreground sm:block">{d}</div>)}
        {Array.from({ length: first.getUTCDay() }, (_, i) => <div key={`blank-${i}`} aria-hidden className="hidden border-r border-b bg-muted/40 sm:block" />)}
        {Array.from({ length: days }, (_, i) => {
          const date = `${month}-${String(i + 1).padStart(2, '0')}`;
          const posts = byDay.get(date) ?? [];
          return (
            <section key={date} aria-label={label(date)}
              className={cn('flex min-w-0 flex-col gap-1 border-b px-5 py-3 sm:min-h-28 sm:border-r sm:px-1.5 sm:py-1.5 sm:nth-[7n]:border-r-0', !posts.length && 'max-sm:hidden')}>
              <span className={cn('w-fit text-xs font-medium sm:px-1', date === today && 'rounded-full bg-primary px-1.5 text-white sm:px-1.5')}>
                <span className="sm:hidden">{label(date)}</span><span className="max-sm:hidden">{i + 1}</span>
              </span>
              {posts.map((item, n) => (
                <button key={item.id} type="button" onClick={() => setDay(date)} aria-haspopup="dialog"
                  aria-label={`${item.status[0]} on ${item.channel.name}: ${item.video?.title ?? (item.text || 'No caption')}`}
                  className={cn('flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs hover:opacity-80', TONE[item.status[1]], n >= SHOWN && 'sm:hidden')}>
                  <span className="shrink-0 font-medium"><When value={item.date} time /></span>
                  <span className="truncate">{item.channel.name} · {item.video?.title ?? (item.text || 'No caption')}</span>
                </button>
              ))}
              {posts.length > SHOWN && (
                <Button variant="link" size="xs" onClick={() => setDay(date)} aria-haspopup="dialog" className="hidden justify-start sm:inline-flex">
                  +{posts.length - SHOWN} more
                </Button>
              )}
            </section>
          );
        })}
      </div>
      {day && <Day label={label(day)} items={byDay.get(day) ?? []} open={open} onClose={() => setDay(null)} />}
    </div>
  );
}

function NavLink({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  return href
    ? <Button variant="outline" size="icon" nativeButton={false} aria-label={label} render={<Link href={href} />}>{children}</Button>
    : <Button variant="outline" size="icon" disabled aria-label={`${label} unavailable`} title="Outside the navigable range">{children}</Button>;
}

function Day({ label, items, open, onClose }: { label: string; items: Item[]; open: boolean; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="gap-0 p-0 sm:max-w-[960px]">
        <DialogHeader className="border-b px-5 py-3 pr-12">
          <DialogTitle className="text-[17px] font-[610] tracking-[-0.026em]">{label}</DialogTitle>
        </DialogHeader>
        {items.length
          ? <ul className="max-h-[80dvh] overflow-y-auto">{items.map(item => <PostRow key={item.id} item={item}>{open && <PostActions item={item} />}</PostRow>)}</ul>
          : <p className="px-5 py-10 text-center text-muted-foreground">No posts left on this day.</p>}
      </DialogContent>
    </Dialog>
  );
}
