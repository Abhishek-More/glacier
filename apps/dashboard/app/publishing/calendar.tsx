'use client';

import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { Fragment } from 'react';
import { Empty, Unavailable } from '../../components/bits';
import { PostRow, When, type Item } from '../../components/posts';
import { useWorkspaceZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '../../lib/utils';
import { PostActions } from './controls';

const VIEWS = [
  ['DRAFT', 'Drafts', 'No drafts.'],
  ['QUEUE', 'Scheduled', 'Nothing scheduled.'],
  ['PUBLISHED', 'Published', 'Nothing published in the last 30 days.'],
  ['ERROR', 'Failed', 'No failed posts.'],
] as const;

// Shift calendar dates, not local instants: a week can cross a daylight saving change.
const shift = (day: string, offset: number) => new Date(Date.parse(day) + offset * 86_400_000).toISOString().slice(0, 10);
const month = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' });
const dateLabel = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
const trigger = 'flex-none rounded-none px-0 text-muted-foreground after:bg-primary data-active:text-primary @max-[350px]/main:text-xs! @min-[350px]/main:@max-xl/main:text-[13px]!';

/** Keep independent posts for actions, but count and render one entry per video within each view. */
function groupVideos<K>(items: Item[] | null, bucket: (item: Item) => K) {
  const result = new Map<K, Item[][]>();
  for (const [key, rows] of Map.groupBy(items ?? [], bucket)) {
    result.set(key, Array.from(Map.groupBy(rows, row => row.groupKey).values()));
  }
  return result;
}

export function Calendar({ day, first, end, now, items, calendar, writer, filters, view }: {
  day: string | null; first: string; end: string; now: number; items: Item[] | null; calendar: Item[] | null; writer: boolean;
  /** The active filters as a query string, or ''. */
  filters: string;
  /** The tab open at first: 'calendar' or a post state. */
  view: string;
}) {
  const timeZone = useWorkspaceZone();
  const local = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = local.format(now);
  const selected = day ?? today;
  const monday = shift(selected, -(new Date(selected).getUTCDay() + 6) % 7);
  const byDay = groupVideos(calendar, p => local.format(Date.parse(p.date)));
  const groups = groupVideos(items, p => p.state);
  const href = (date?: string) => `/publishing${filters || date ? '?' : ''}${[date && `day=${date}`, filters].filter(Boolean).join('&')}`;
  const none = (text: string) => filters ? 'No posts match the filters.' : text;
  const arrow = (offset: number) => {
    const target = shift(selected, offset);
    const prev = offset < 0;
    const disabled = prev ? monday <= first : shift(monday, 7) >= end;
    const date = target < first ? first : target >= end ? shift(end, -1) : target;
    const label = prev ? 'Previous week' : 'Next week';
    const Icon = prev ? ChevronLeft : ChevronRight;
    if (disabled) return <Button variant="ghost" size="icon-lg" aria-label={label} disabled><Icon /></Button>;
    return <Button variant="ghost" size="icon-lg" aria-label={label} nativeButton={false}
      render={<Link href={href(date)} prefetch={false} scroll={false} />}><Icon /></Button>;
  };

  return <Tabs defaultValue={view} className="-mt-3 min-w-0 gap-0 xl:px-4">
    <div className="overflow-x-auto border-b pb-1">
      <TabsList variant="line" aria-label="Publishing views" className="gap-2 p-0 group-data-horizontal/tabs:h-11 @min-[350px]/main:gap-4 @xl/main:gap-7">
        <TabsTrigger value="calendar" className={trigger}>Calendar</TabsTrigger>
        {VIEWS.map(([state, label]) => {
          const count = groups.get(state)?.length ?? 0;
          const failed = state === 'ERROR' && count > 0;
          return <TabsTrigger key={state} value={state} className={trigger}>{label}
            {items && <span className={cn('rounded-md px-1.5 py-0.5 text-xs font-medium', failed ? 'bg-destructive/10 text-destructive' : 'hidden bg-muted text-muted-foreground @xl/main:inline')}>{count}</span>}
          </TabsTrigger>;
        })}
      </TabsList>
    </div>
    <TabsContent value="calendar">
      <nav aria-label="Calendar week" className="flex items-center gap-2 py-3 @xl/main:gap-5 @xl/main:py-7">
        <h2 className="mr-auto text-lg font-[640] tracking-[-0.04em] @xl/main:mr-0 @xl/main:text-3xl">{month.format(Date.parse(selected))}</h2>
        <div className="flex">{arrow(-7)}{arrow(7)}</div>
        <Button variant="outline" nativeButton={false} render={<Link href={href()} scroll={false} />}>Today</Button>
      </nav>
      {calendar ? <>
        <nav aria-label="Days of the week" className="grid grid-cols-7 gap-0.5 @xl/main:gap-2">
          {Array.from({ length: 7 }, (_, i) => {
            const date = shift(monday, i);
            const name = weekday.format(Date.parse(date));
            const rows = byDay.get(date) ?? [];
            const failed = rows.some(video => video.some(p => p.state === 'ERROR'));
            const count = `${rows.length} ${rows.length === 1 ? 'post' : 'posts'}`;
            const active = date === selected;
            if (date < first || date >= end) return <span key={date} />;
            return <Link key={date} href={href(date)} prefetch={false} scroll={false}
              aria-current={active ? 'date' : undefined} aria-label={`${name}, ${dateLabel.format(Date.parse(date))}, ${count}${failed ? ', includes failed posts' : ''}`}
              className={cn('relative flex h-17 flex-col items-center justify-center rounded-lg border @min-[720px]/main:h-21 @min-[720px]/main:items-start @min-[720px]/main:gap-2 @min-[720px]/main:rounded-xl @min-[720px]/main:px-3 @5xl/main:px-4',
                active ? 'border-primary bg-tint/50 text-primary' : 'border-transparent hover:bg-muted @min-[720px]/main:border-border')}>
              <span className="flex flex-col-reverse items-center @min-[720px]/main:flex-row @min-[720px]/main:gap-2">
                <span className="text-[17px] leading-6 font-semibold tracking-tight @xl/main:text-[22px]">{Number(date.slice(-2))}</span>
                <span className={cn('text-xs font-medium @xl/main:text-sm', !active && 'text-muted-foreground')}>{name.slice(0, 3)}<span className="hidden @min-[1050px]/main:inline">{name.slice(3)}</span></span>
              </span>
              <span className="text-[11px] whitespace-nowrap text-muted-foreground @xl/main:text-sm">
                <span className="@min-[350px]/main:hidden">{rows.length}</span>
                <span className="hidden @min-[350px]/main:inline">{rows.length ? count : 'No posts'}</span>
              </span>
              {failed && <span className="absolute top-1 right-1 size-1.5 rounded-full bg-destructive @xl/main:top-3 @xl/main:right-2" />}
            </Link>;
          })}
        </nav>
        <div className="flex h-14 items-center justify-between border-b @xl/main:h-19">
          <h3 aria-live="polite" className="text-[17px] font-semibold tracking-tight @xl/main:text-xl">
            {selected === today ? 'Today' : weekday.format(Date.parse(selected))}, {dateLabel.format(Date.parse(selected))}
          </h3>
          {writer && <Button variant="outline" className="hidden md:inline-flex" nativeButton={false}
            render={<Link href={selected <= today ? '/publishing/new' : `/publishing/new?day=${selected}`} />}><Plus />Add post</Button>}
        </div>
        <Agenda rows={byDay.get(selected) ?? []} timeOnly now={selected === today ? now : undefined} empty={none('No posts on this day.')} />
      </> : <Unavailable />}
    </TabsContent>
    {VIEWS.map(([state, label, empty]) => <TabsContent key={state} value={state}>
      <h2 className="flex flex-wrap items-baseline gap-3 border-b py-5 text-xl font-semibold tracking-tight">{label}
        <span className="text-xs font-normal tracking-normal text-muted-foreground">30 days back to 30 days ahead</span>
      </h2>
      {items ? <Agenda rows={groups.get(state) ?? []} empty={none(empty)} reverse={state === 'PUBLISHED' || state === 'ERROR'} /> : <Unavailable />}
    </TabsContent>)}
  </Tabs>;
}

function Agenda({ rows, empty, reverse, timeOnly, now }: {
  rows: Item[][]; empty: string; reverse?: boolean; timeOnly?: boolean; now?: number;
}) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  const compare = (a: Item, b: Item) => (reverse ? -1 : 1) * (Date.parse(a.date) - Date.parse(b.date));
  // Drafts someone has to approve come before the rest. A day keeps its order by time.
  const waiting = (group: Item[]) => Number(group.some(p => p.needsApproval));
  const ordered = rows.map(group => group.length > 1 ? group.toSorted(compare) : group).sort((a, b) => (timeOnly ? 0 : waiting(b) - waiting(a)) || compare(a[0], b[0]));
  const next = now === undefined ? -1 : ordered.findIndex(group => Date.parse(group[0].date) > now);
  const marker = now !== undefined && <li className="flex h-6 items-center text-xs font-semibold text-primary">
    <span className="w-16 @xl/main:w-24 @5xl/main:w-28"><span className="sr-only">Now: </span><When value={new Date(now).toISOString()} time /></span>
    <span className="size-1.5 rounded-full bg-primary" /><span className="h-px flex-1 bg-primary/60" />
  </li>;
  return <ul>{ordered.map((group, index) => {
    const first = group[0];
    const shared = group.length > 1 ? {
      account: group.every(p => p.channel.name === first.channel.name),
      status: group.every(p => p.status[0] === first.status[0]),
      date: group.every(p => Math.floor(Date.parse(p.date) / 60_000) === Math.floor(Date.parse(first.date) / 60_000)),
    } : null;
    return <Fragment key={first.groupKey}>
      {index === next && marker}
      <PostRow items={group} time={timeOnly} shared={shared}>
        {group.map(p => <PostActions key={p.id} item={p} shared={shared} time={timeOnly} />)}
      </PostRow>
    </Fragment>;
  })}{next === -1 && marker}</ul>;
}
