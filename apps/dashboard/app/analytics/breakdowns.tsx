'use client';

import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Clapperboard, Search, TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Empty } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../components/ui/collapsible';
import { Input } from '../../components/ui/input';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Account, Brand, Report, VideoRow } from './model';

import type { YouTubeDay } from '../../lib/native-analytics';

export function Daily({ name, history }: { name: string; history: YouTubeDay[] }) {
  // The panel unmounts while closed, so the table only renders once opened.
  return <Collapsible className="border-t">
    <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2 px-5 py-4 text-left font-medium hover:bg-muted/50">
      <ChevronRight size={16} className="shrink-0 transition-transform group-data-panel-open:rotate-90" aria-hidden />
      <span>{name} · YouTube Analytics <span className="text-muted-foreground">· {history.length} reported days</span></span>
    </CollapsibleTrigger>
    <CollapsibleContent className="max-h-96 overflow-auto">
      <Table>
        <TableHeader><TableRow>
          <TableHead className="pl-5">Day (PT)</TableHead>
          {['Views', 'Engaged (Shorts)', 'Watch min', 'Avg sec', 'Likes', 'Comments', 'Shares', 'Subs gained', 'Subs lost'].map(label =>
            <TableHead key={label} className="text-right last:pr-5">{label}</TableHead>)}
        </TableRow></TableHeader>
        <TableBody>{history.toReversed().map(d => <TableRow key={d.date}>
          <TableCell className="pl-5">{d.date}</TableCell>
          {[d.views, d.shorts, d.minutes, d.seconds, d.likes, d.comments, d.shares, d.followers, d.lost].map((n, i) =>
            <TableCell key={i} className="text-right tabular-nums last:pr-5">{n.toLocaleString('en-US')}</TableCell>)}
        </TableRow>)}</TableBody>
      </Table>
    </CollapsibleContent>
  </Collapsible>;
}

const TABS = ['Channels', 'Brands', 'Breakouts', 'Platforms', 'Posts', 'Best time to publish'];
const PAGE = 5;
const LIFTS = [2, 3, 5, 10];
const MIX: Record<string, string> = { youtube: '#2856D9', instagram: '#C9477E', facebook: '#749BDB' };
const MOMENTUM = { Accelerating: 'text-success', Stagnant: 'text-muted-foreground', Declining: 'text-destructive' };
const SORTS = {
  views: 'Views', posts: 'Posts', change: 'Change',
  engagement: 'Engagement', followers: 'New followers',
};
type Key = keyof typeof SORTS;

// Container breakpoints: the card is ~724px wide at a 1024px viewport.
const LG = 'hidden @4xl:table-cell', XL = 'hidden @5xl:table-cell';
const NUM = 'text-right tabular-nums';
const HEAD = 'bg-sidebar hover:bg-sidebar [&_th]:h-9 [&_th]:text-xs [&_th]:font-[490] [&_th]:text-muted-foreground [&_th:first-child]:pl-5 [&_th:last-child]:pr-5';
const ROW = 'relative [&_td]:py-2.5 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5';

const mix = (identifier: string) => MIX[platform(identifier).key] ?? platform(identifier).color;
const int = (n: number | null) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
const pct = (n: number | null) => (n == null ? '–' : `${Math.abs(n) < 0.05 ? '0.0' : n.toFixed(1)}%`);
const fixed = (n: number | null) => (n == null ? '–' : n.toFixed(1));
const signed = (n: number | null, text: string) => (n != null && n >= 0.05 ? `+${text}` : text);
const tone = (n: number | null) => (n != null && Math.abs(n) >= 0.05 ? (n > 0 ? 'text-success' : 'text-destructive') : '');
const day = (date: string) => new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const share = (n: number | null, total: number | null) =>
  n == null || !total ? '–' : `${n > 0 && n < total / 100 ? '<1' : Math.round((100 * n) / total)}% share`;

function useSort<K extends string>(initial: K) {
  const [[key, dir], set] = useState<[K, number]>([initial, 1]);
  const sort = <T extends Record<K, number | null>>(rows: T[]) => [...rows].sort((a, b) => {
    const x: number | null = a[key], y: number | null = b[key];
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (y - x) * dir;
  });
  const button = (k: K, label: ReactNode) => (
    <button type="button" onClick={() => set([k, k === key ? -dir : 1])}
      className={cn('inline-flex cursor-pointer items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 [&_svg]:size-3.5',
        k === key && 'text-primary hover:text-primary')}>
      {label}{k === key && (dir > 0 ? <ArrowDown aria-hidden /> : <ArrowUp aria-hidden />)}
    </button>
  );
  const th = (k: K, label: ReactNode, className?: string) => (
    <TableHead aria-sort={k === key ? (dir > 0 ? 'descending' : 'ascending') : undefined} className={cn('text-right', className)}>
      {button(k, label)}
    </TableHead>
  );
  return { key, dir, set, sort, button, th };
}

type Sort = ReturnType<typeof useSort<Key>>;

/** Page index that resets whenever `sig` (search, sort) changes and clamps when rows shrink. */
function usePage(total: number, sig = '') {
  const [at, set] = useState({ sig, page: 0 });
  const page = at.sig === sig ? Math.min(at.page, Math.max(0, Math.ceil(total / PAGE) - 1)) : 0;
  return [page, (page: number) => set({ sig, page })] as const;
}

export function Breakdowns({ report, platformsPanel, timingPanel }: { report: Report; platformsPanel: ReactNode; timingPanel: ReactNode }) {
  const params = useSearchParams();
  const [tab, setTab] = useState(0);
  const [lift, setLift] = useState(3);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const sort = useSort<Key>('views');

  const focus = (channel: string) => {
    const next = new URLSearchParams(params);
    next.set('channel', channel);
    return `?${next}`;
  };
  const needle = q.trim().toLowerCase();
  const rows = sort.sort(needle
    ? report.accounts.filter(a => [a.name, a.profile, a.brand ?? '', platform(a.identifier).name].some(s => s.toLowerCase().includes(needle)))
    : report.accounts);
  const breakouts = report.videos.filter(v => v.lift != null && v.lift >= lift);
  const accounts = new Map(report.accounts.map(a => [a.id, a]));
  const nets = [...new Map(report.brands.flatMap(b => b.parts).map(p => [platform(p.identifier).key, p.identifier])).values()];
  const counts = [report.accounts.length, null, breakouts.length];

  const search = (className: string) => (
    <div className={cn('relative', className)}>
      <Search size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" aria-label="Search channels" value={q} onChange={e => setQ(e.target.value)} placeholder="Search channels" className="pl-8" />
    </div>
  );

  const tools = [
    <>
      {search('hidden w-52 @2xl:block')}
      {!all && <NativeSelect aria-label="Sort channels" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="@2xl:hidden">
        {Object.entries(SORTS).map(([k, label]) => <NativeSelectOption key={k} value={k}>{label}</NativeSelectOption>)}
      </NativeSelect>}
    </>,
    <Legend key="legend" ids={nets} className="hidden @2xl:flex" />,
    <NativeSelect key="lift" aria-label="Breakout threshold" value={lift} onChange={e => setLift(+e.target.value)} className="hidden @2xl:block">
      {LIFTS.map(n => <NativeSelectOption key={n} value={n}>{n}× channel average</NativeSelectOption>)}
    </NativeSelect>,
  ];
  const panels = [
    <Channels key="channels" rows={rows} count={report.accounts.length} total={report.total.views} days={report.days} sort={sort}
      search={search('w-full')} query={needle} all={all} setAll={setAll} focus={focus} />,
    <Brands key="brands" brands={report.brands} total={report.total.views} nets={nets} />,
    <Breakouts key="breakouts" videos={breakouts} accounts={accounts} lift={lift} setLift={setLift} days={report.days} />,
    platformsPanel,
    <Posts key="posts" videos={report.videos} accounts={accounts} days={report.days} />,
    timingPanel,
  ];

  return (
    <Tabs value={tab} onValueChange={setTab} aria-label="Performance breakdown" render={<section />}
      className="@container min-w-0 gap-0 overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
      <div className="flex items-center justify-between gap-3 border-b pr-4 @2xl:pr-5">
        {/* Full-height tabs so the active underline sits on the divider, as in the Paper design. */}
        <TabsList variant="line" aria-label="Breakdown" className="h-[51px] min-w-0 justify-start gap-4 overflow-x-auto px-4 py-0 [scrollbar-width:none] @2xl:h-[54px] @2xl:gap-6 @2xl:px-5">
          {TABS.map((t, i) => (
            <TabsTrigger key={t} value={i}
              className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 pt-0.5 pb-0 font-[490] tracking-[-0.01em] text-muted-foreground after:hidden hover:text-foreground data-active:hover:text-primary focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 focus-visible:outline-none data-active:border-primary data-active:focus-visible:border-primary data-active:font-[610] data-active:text-primary">
              {t}
              {counts[i] != null && (
                <span className={cn('rounded-[5px] px-[5px] text-xs leading-[19px] font-semibold tabular-nums',
                  i === tab ? 'bg-primary/10 text-primary' : i === 2 ? 'bg-warning/10 text-warning' : 'bg-muted text-muted-foreground')}>
                  {counts[i]}
                </span>
              )}
            </TabsTrigger>
          ))}
        </TabsList>
        {tools[tab] && <div className="flex shrink-0 items-center gap-2 py-2">{tools[tab]}</div>}
      </div>
      {panels.map((panel, i) => <TabsContent key={TABS[i]} value={i}>{panel}</TabsContent>)}
    </Tabs>
  );
}

function Channels({ rows, count, total, days, sort, search, query, all, setAll, focus }: {
  rows: Account[]; count: number; total: number | null; days: number; sort: Sort; search: ReactNode; query: string;
  all: boolean; setAll: (all: boolean) => void; focus: (id: string) => string;
}) {
  const [page, setPage] = usePage(rows.length, `${query}|${sort.key}|${sort.dir}`);
  const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
  const empty = <Empty>{query ? 'No channels match your search.' : `No channel analytics for the last ${days} days.`}</Empty>;
  const identity = (a: Account, sub?: ReactNode) => (
    <Identity name={a.name} identifier={a.identifier} href={focus(a.id)} sub={sub} className="flex-1" />
  );
  const view = (next: boolean) => { setAll(next); sort.set(['views', 1]); };

  return (
    <>
      <div className="hidden @2xl:block">
        {rows.length ? (
          <Table>
            <TableHeader>
              <TableRow className={HEAD}>
                <TableHead className="w-8">#</TableHead>
                <TableHead>Channel</TableHead>
                {sort.th('posts', 'Posts', XL)}
                {sort.th('views', 'Views')}
                <TableHead className="text-right">Momentum</TableHead>
                {sort.th('change', 'Change')}
                {sort.th('engagement', 'Engagement', LG)}
                {sort.th('followers', 'New followers', XL)}
                <TableHead className="w-6"><span className="sr-only">Show in chart</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((a, i) => (
                <TableRow key={a.id} className={ROW}>
                  <TableCell className="text-[13px] text-muted-foreground tabular-nums">{page * PAGE + i + 1}</TableCell>
                  <TableCell className="w-full max-w-0">{identity(a)}</TableCell>
                  <TableCell className={cn(NUM, XL)}>{int(a.posts)}</TableCell>
                  <TableCell className={NUM}>
                    <div className="font-[610]">{int(a.views)}</div>
                    <div className="text-xs text-muted-foreground">{share(a.views, total)}</div>
                  </TableCell>
                  <TableCell><Spark account={a} className="ml-auto" /></TableCell>
                  <TableCell className={cn(NUM, 'font-medium', tone(a.change))}>{signed(a.change, pct(a.change))}</TableCell>
                  <TableCell className={cn(NUM, LG)}>{pct(a.engagement)}</TableCell>
                  <TableCell className={cn(NUM, XL)}>{signed(a.followers, int(a.followers))}</TableCell>
                  <TableCell><ChevronRight size={16} className="text-muted-foreground" aria-hidden /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : empty}
        <Note>
          <p>Momentum: daily views over 14 days · Change: previous {days} days</p>
          <Pager page={page} total={rows.length} noun="channels" onPage={setPage} />
        </Note>
      </div>

      <div className="@2xl:hidden">
        {all ? (
          <>
            <Button variant="link" size="sm" onClick={() => view(false)} className="mx-2 mt-3">
              <ArrowLeft aria-hidden />Top channels
            </Button>
            <div className="px-4 pt-3">{search}</div>
            {rows.length ? (
              <>
                <div className="mt-3 flex items-center gap-1 border-b px-2 pb-2 text-xs font-[490] text-muted-foreground @xs:gap-3 @xs:px-4">
                  <span className="flex-1">Channel</span>
                  <span className="w-20 text-right">{sort.button('views', 'Views')}</span>
                </div>
                <ul className="divide-y px-2 @xs:px-4">
                  {rows.map(a => (
                    <li key={a.id} className="relative flex items-center gap-1 py-3 @xs:gap-3">
                      {identity(a, <Spark account={a} />)}
                      <span className="w-20 text-right font-semibold tabular-nums">{int(a.views)}</span>
                    </li>
                  ))}
                </ul>
              </>
            ) : empty}
            <p className="border-t px-4 py-3 text-xs text-muted-foreground">
              Graphs show daily views over 14 days.
            </p>
          </>
        ) : rows.length ? (
          <>
            <ul className="divide-y px-4">
              {rows.slice(0, 4).map((a, i) => (
                <li key={a.id} className="relative flex items-center gap-3 py-3">
                  <span className="w-3 text-[13px] text-muted-foreground tabular-nums">{i + 1}</span>
                  {identity(a)}
                  <Spark account={a} />
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold">{sort.key === 'engagement' || sort.key === 'change' ? pct(a[sort.key]) : compact(a[sort.key])}</div>
                    {sort.key === 'views'
                      ? a.change != null && <div className={cn('text-xs font-medium', tone(a.change))}>{signed(a.change, pct(a.change))}</div>
                      : <div className="text-xs text-muted-foreground">{SORTS[sort.key]}</div>}
                  </div>
                  <ChevronRight size={16} className="shrink-0 text-muted-foreground" aria-hidden />
                </li>
              ))}
            </ul>
            <Button variant="ghost" onClick={() => view(true)} className="h-11 w-full rounded-none border-t border-t-border text-primary">
              View all {count} channels<ArrowRight aria-hidden />
            </Button>
          </>
        ) : empty}
      </div>
    </>
  );
}

function Brands({ brands, total, nets }: { brands: Brand[]; total: number | null; nets: string[] }) {
  const sort = useSort<Key>('views');
  if (!brands.length) return <Empty>No brands have channels on the selected platforms.</Empty>;
  const rows = sort.sort(brands);
  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead>Brand</TableHead>
              <TableHead>Views by platform</TableHead>
              {sort.th('posts', 'Posts', XL)}
              {sort.th('views', 'Views')}
              {sort.th('engagement', 'Engagement', XL)}
              {sort.th('followers', 'New followers', LG)}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(b => (
              <TableRow key={b.id} className={cn(ROW, '[&_td]:py-4')}>
                <TableCell className="max-w-48 min-w-28">
                  <p className="truncate font-semibold" title={b.name}>{b.name}</p>
                  <p className="text-xs text-muted-foreground">{b.channels} {b.channels === 1 ? 'channel' : 'channels'}</p>
                </TableCell>
                <TableCell className="w-full min-w-44">
                  <Mix parts={b.parts} />
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-muted-foreground tabular-nums">
                    {b.parts.map(p => (
                      <span key={p.identifier} className="flex items-center gap-1">
                        <PlatformIcon identifier={p.identifier} size={13} />{compact(p.views)}
                      </span>
                    ))}
                  </div>
                </TableCell>
                <TableCell className={cn(NUM, XL)}>{int(b.posts)}</TableCell>
                <TableCell className={NUM}>
                  <div className="font-[610]">{compact(b.views)}</div>
                  <div className="text-xs text-muted-foreground">{share(b.views, total)}</div>
                </TableCell>
                <TableCell className={cn(NUM, XL)}>{pct(b.engagement)}</TableCell>
                <TableCell className={cn(NUM, LG)}>{signed(b.followers, int(b.followers))}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Note><p>Each brand combines its channels across the selected platforms. Engagement is weighted by views.</p></Note>
      </div>
      <div className="@2xl:hidden">
        <ul className="divide-y px-4">
          {rows.map(b => (
            <li key={b.id} className="py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 truncate font-semibold">{b.name}</span>
                <span className="shrink-0 font-semibold tabular-nums">{compact(b.views)} views</span>
              </div>
              <Mix parts={b.parts} className="mt-2" />
            </li>
          ))}
        </ul>
        <Legend ids={nets} className="border-t px-4 py-3" />
      </div>
    </>
  );
}

function Breakouts({ videos, accounts, lift, setLift, days }: {
  videos: VideoRow[]; accounts: Map<string, Account>; lift: number; setLift: (n: number) => void; days: number;
}) {
  const sort = useSort<'views' | 'lift' | 'followers'>('lift');
  const rows = sort.sort(videos);
  const note = (
    <Note>
      <p className="hidden @2xl:block">Breakouts have at least {lift}× the channel average during the selected period.</p>
      <div className="flex items-center gap-1.5 @2xl:hidden">
        At least
        <NativeSelect size="sm" aria-label="Breakout threshold" value={lift} onChange={e => setLift(+e.target.value)}>
          {LIFTS.map(n => <NativeSelectOption key={n} value={n}>{n}×</NativeSelectOption>)}
        </NativeSelect>
        the channel average
      </div>
    </Note>
  );
  if (!rows.length) return <><Empty>No posts reached {lift}× their channel average in the last {days} days.</Empty>{note}</>;
  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead>Video</TableHead>
              <TableHead className={XL}>Channel</TableHead>
              <TableHead className={cn(XL, 'text-right')}>Published</TableHead>
              {sort.th('views', 'Views')}
              {sort.th('lift', 'Lift')}
              {sort.th('followers', 'New followers', LG)}
              <TableHead className="w-6"><span className="sr-only">Open</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(v => {
              const a = accounts.get(v.channelId);
              return (
                <TableRow key={v.id} className={ROW}>
                  <TableCell className="w-full max-w-0">
                    <div className="flex min-w-0 items-center gap-3">
                      <Thumb preview={v.preview} />
                      <div className="min-w-0">
                        <Title video={v} />
                        <p className="truncate text-xs text-muted-foreground @5xl:hidden">{a?.name ?? 'Unknown channel'} · {day(v.date)}</p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className={cn(XL, 'max-w-44')}>{a ? <Identity name={a.name} identifier={a.identifier} /> : '–'}</TableCell>
                  <TableCell className={cn(NUM, XL)}>{day(v.date)}</TableCell>
                  <TableCell className={cn(NUM, 'font-semibold')}>{int(v.views)}</TableCell>
                  <TableCell className="text-right"><Lift n={v.lift} /></TableCell>
                  <TableCell className={cn(NUM, LG)}>{signed(v.followers, int(v.followers))}</TableCell>
                  <TableCell>{v.href && <ChevronRight size={16} className="text-muted-foreground" aria-hidden />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <ul className="divide-y px-4 @2xl:hidden">
        {rows.map(v => {
          const a = accounts.get(v.channelId);
          return (
            <li key={v.id} className="relative flex items-center gap-3 py-3">
              <Thumb preview={v.preview} />
              <div className="min-w-0 flex-1">
                <Title video={v} />
                <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                  {a && <PlatformIcon identifier={a.identifier} size={14} />}
                  <span className="truncate">{a?.name ?? 'Unknown channel'} · {int(v.views)} views</span>
                </p>
              </div>
              <Lift n={v.lift} />
            </li>
          );
        })}
      </ul>
      {note}
    </>
  );
}

function Posts({ videos, accounts, days }: { videos: VideoRow[]; accounts: Map<string, Account>; days: number }) {
  const [page, setPage] = usePage(videos.length);
  const shown = videos.slice(page * PAGE, (page + 1) * PAGE);
  const sub = (v: VideoRow) => `${accounts.get(v.channelId)?.name ?? 'Unknown channel'} · ${day(v.date)}`;
  return (
    <>
      {!videos.length ? <Empty>No posts published in the last {days} days.</Empty> : (
        <>
          <div className="hidden @2xl:block">
            <Table>
              <TableHeader>
                <TableRow className={HEAD}>
                  <TableHead>Post</TableHead>
                  <TableHead className={LG}>Channel</TableHead>
                  <TableHead className={cn(LG, 'text-right')}>Published</TableHead>
                  <TableHead className="text-right">Views</TableHead>
                  <TableHead className="text-right">Likes</TableHead>
                  <TableHead className="text-right">Comments</TableHead>
                  <TableHead className={cn(XL, 'text-right')}>New followers</TableHead>
                  <TableHead className="w-6"><span className="sr-only">Open</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map(v => {
                  const a = accounts.get(v.channelId);
                  return (
                    <TableRow key={v.id} className={ROW}>
                      <TableCell className="w-full max-w-0">
                        <div className="flex min-w-0 items-center gap-3">
                          <Thumb preview={v.preview} />
                          <div className="min-w-0">
                            <Title video={v} />
                            <p className="truncate text-xs text-muted-foreground @4xl:hidden">{sub(v)}</p>
                            {v.checked && a && <p className="text-xs text-muted-foreground">{platform(a.identifier).name} · checked {v.checked}</p>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className={cn(LG, 'max-w-44')}>{a ? <Identity name={a.name} identifier={a.identifier} /> : '–'}</TableCell>
                      <TableCell className={cn(NUM, LG)}>{day(v.date)}</TableCell>
                      <TableCell className={cn(NUM, 'font-semibold')}>{int(v.views)}</TableCell>
                      <TableCell className={NUM}>{int(v.likes)}</TableCell>
                      <TableCell className={NUM}>{int(v.comments)}</TableCell>
                      <TableCell className={cn(NUM, XL)}>{signed(v.followers, int(v.followers))}</TableCell>
                      <TableCell>{v.href && <ChevronRight size={16} className="text-muted-foreground" aria-hidden />}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          <ul className="divide-y px-4 @2xl:hidden">
            {shown.map(v => (
              <li key={v.id} className="relative flex items-center gap-3 py-3">
                <Thumb preview={v.preview} />
                <div className="min-w-0 flex-1">
                  <Title video={v} />
                  <p className="truncate text-xs text-muted-foreground">{sub(v)}{v.checked && ` · checked ${v.checked}`}</p>
                  <p className="truncate text-xs text-muted-foreground tabular-nums">
                    {compact(v.views)} views · {compact(v.likes)} likes · {compact(v.comments)} comments
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <Note>
        <p>Posts published in the last {days} days, newest first.</p>
        <Pager page={page} total={videos.length} noun="posts" onPage={setPage} />
      </Note>
    </>
  );
}

function Identity({ name, identifier, href, sub, className }: { name: string; identifier: string; href?: string; sub?: ReactNode; className?: string }) {
  const net = platform(identifier).name;
  return (
    <div className={cn('flex min-w-0 items-center gap-2.5', className)}>
      <PlatformIcon identifier={identifier} size={20} />
      <div className="min-w-0">
        {href
          ? <Link href={href} aria-label={`${name} (${net}), show in chart`} title={name} className="block truncate font-medium after:absolute after:inset-0">{name}</Link>
          : <p className="truncate font-medium" title={name}>{name}</p>}
        <p className="truncate text-xs text-muted-foreground">{sub ?? net}</p>
      </div>
    </div>
  );
}

function Title({ video }: { video: VideoRow }) {
  const title = video.title || 'Untitled post';
  if (!video.href) return <p className="truncate font-medium" title={title}>{title}</p>;
  const external = video.href.startsWith('https:');
  return (
    <Link href={video.href} title={title} target={external ? '_blank' : undefined} rel={external ? 'noreferrer' : undefined}
      className="block truncate font-medium after:absolute after:inset-0">
      {title}
    </Link>
  );
}

function Thumb({ preview }: { preview: string | null }) {
  return <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground @2xl:h-12 @2xl:w-19">
    {preview ? <video src={`${preview}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
      : <Clapperboard size={18} aria-hidden />}
  </span>;
}

const Lift = ({ n }: { n: number | null }) => (
  <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-warning/10 px-2 text-[13px] font-semibold text-warning tabular-nums">
    <TrendingUp size={14} aria-hidden />{fixed(n)}×
  </span>
);

/** Last 14 days of views, matching the momentum window; gaps break the line. */
function Spark({ account, className }: { account: Account; className?: string }) {
  const values = account.daily.slice(-14).map(d => d.views);
  const nums = values.filter(v => v != null);
  if (nums.length < 2) return <span className={cn('inline-block w-13 text-center text-muted-foreground', className)} aria-hidden>–</span>;
  const min = Math.min(...nums), max = Math.max(...nums);
  let d = '', pen = 'M';
  values.forEach((v, i) => {
    if (v == null) { pen = 'M'; return; }
    d += `${pen}${(1 + (50 * i) / (values.length - 1)).toFixed(1)} ${(max === min ? 11 : 19 - (16 * (v - min)) / (max - min)).toFixed(1)}`;
    pen = 'L';
  });
  return (
    <svg width="52" height="22" viewBox="0 0 52 22" role="img"
      aria-label={`Daily views, last 14 days: ${values.map(v => v ?? 'unreported').join(', ')}`}
      className={cn('shrink-0', account.momentum ? MOMENTUM[account.momentum] : 'text-primary', className)}>
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Mix({ parts, className }: { parts: Brand['parts']; className?: string }) {
  return (
    <div role="img" aria-label={parts.map(p => `${platform(p.identifier).name} ${compact(p.views)} views`).join(', ')}
      className={cn('flex h-2 gap-0.5 overflow-hidden rounded-full bg-muted', className)}>
      {parts.map(p => !!p.views && p.views > 0 && <span key={p.identifier} style={{ flexGrow: p.views, background: mix(p.identifier) }} />)}
    </div>
  );
}

function Legend({ ids, className }: { ids: string[]; className?: string }) {
  return (
    <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-muted-foreground', className)}>
      {ids.map(id => (
        <li key={id} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: mix(id) }} aria-hidden />{platform(id).name}
        </li>
      ))}
    </ul>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="border-t px-4 py-3 text-[13px] text-muted-foreground @2xl:px-5">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">{children}</div>
    </div>
  );
}

function Pager({ page, total, noun, onPage }: { page: number; total: number; noun: string; onPage: (page: number) => void }) {
  if (!total) return null;
  const last = Math.ceil(total / PAGE) - 1;
  return (
    <div className="flex items-center gap-3">
      <span className="tabular-nums">{page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total} {noun}</span>
      {last > 0 && (
        <div className="flex gap-1.5">
          <Button variant="outline" size="icon" aria-label="Previous page" disabled={!page} onClick={() => onPage(page - 1)}>
            <ChevronLeft aria-hidden />
          </Button>
          <Button variant="outline" size="icon" aria-label="Next page" disabled={page >= last} onClick={() => onPage(page + 1)}>
            <ChevronRight aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
