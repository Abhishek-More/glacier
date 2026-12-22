'use client';

import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ChevronLeft, ChevronRight, Clapperboard, Info, Search,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Empty } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Account, Brand, Report, VideoRow } from './model';

const TABS = ['Channels', 'Brands', 'Posts'];
const PAGE = 5;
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

const int = (n: number | null) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
const pct = (n: number | null) => (n == null ? '–' : `${Math.abs(n) < 0.05 ? '0.0' : n.toFixed(1)}%`);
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

export function Breakdowns({ report }: { report: Report }) {
  const params = useSearchParams();
  const [tab, setTab] = useState(1);
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const sort = useSort<Key>('views');

  const focus = (channels: string[]) => {
    const next = new URLSearchParams(params);
    next.delete('channel');
    for (const id of channels) next.append('channel', id);
    return `?${next}`;
  };
  const needle = q.trim().toLowerCase();
  const rows = sort.sort(needle
    ? report.accounts.filter(a => [a.name, a.profile, a.brand ?? '', platform(a.identifier).name].some(s => s.toLowerCase().includes(needle)))
    : report.accounts);
  const accounts = new Map(report.accounts.map(a => [a.id, a]));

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
    <span key="period" className="hidden items-center gap-1.5 text-[13px] text-muted-foreground @2xl:flex">
      <Info size={15} />Growth vs. previous {report.days} days
    </span>,
  ];
  const panels = [
    <Channels key="channels" rows={rows} count={report.accounts.length} total={report.total.views} days={report.days} sort={sort}
      search={search('w-full')} query={needle} all={all} setAll={setAll} focus={id => focus([id])} />,
    <Brands key="brands" brands={report.brands} focus={focus} />,
    <Posts key="posts" videos={report.videos} accounts={accounts} days={report.days} />,
  ];

  return (
    <Tabs value={tab} onValueChange={setTab} aria-label="Performance breakdown" render={<section />}
      className="@container min-w-0 gap-0 overflow-hidden border-b">
      <div className="flex items-center justify-between gap-3 border-b pr-4 @2xl:pr-5">
        {/* Full-height tabs so the active underline sits on the divider, as in the Paper design. */}
        <TabsList variant="line" aria-label="Breakdown" className="h-[51px] min-w-0 justify-start gap-4 overflow-x-auto p-0 [scrollbar-width:none] @2xl:h-[54px] @2xl:gap-6">
          {TABS.map((t, i) => (
            <TabsTrigger key={t} value={i}
              className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-0 pt-0.5 pb-0 font-[490] tracking-[-0.01em] text-muted-foreground after:hidden hover:text-foreground data-active:hover:text-primary focus-visible:border-transparent focus-visible:bg-muted focus-visible:ring-0 focus-visible:outline-none data-active:border-primary data-active:focus-visible:border-primary data-active:font-[610] data-active:text-primary">
              {t}
              {i === 0 && (
                <span className={cn('rounded-[5px] px-[5px] text-xs leading-[19px] font-semibold tabular-nums',
                  i === tab ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground')}>
                  {report.accounts.length}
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
                <TableHead className="w-6"><span className="sr-only">Filter by channel</span></TableHead>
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

function Brands({ brands, focus }: { brands: Brand[]; focus: (ids: string[]) => string }) {
  const sort = useSort<Key>('views');
  if (!brands.length) return <Empty>No channels in this report.</Empty>;
  return <Table>
    <TableHeader>
      <TableRow className={HEAD}>
        <TableHead>Brand</TableHead>
        {sort.th('posts', 'Posts', LG)}
        {sort.th('views', 'Views')}
        {sort.th('change', 'Change', 'hidden @lg:table-cell')}
        {sort.th('engagement', 'Engagement', LG)}
        {sort.th('followers', 'New followers', XL)}
        <TableHead className={cn(NUM, XL)}>Views / post</TableHead>
        <TableHead className="hidden text-right @2xl:table-cell">Daily views</TableHead>
        <TableHead className="w-6"><span className="sr-only">Filter by brand</span></TableHead>
      </TableRow>
    </TableHeader>
    <TableBody>
      {sort.sort(brands).map(b => (
        <TableRow key={b.id} className={cn(ROW, '[&_td]:py-4')}>
          <TableCell className="w-full max-w-0">
            <div className="flex items-center gap-3">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl font-semibold text-white @2xl:size-10"
                style={{ background: b.color }}>{b.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span>
              <div className="min-w-0">
                <Link href={focus(b.channelIds)} title={b.name} aria-label={`Filter by ${b.name}`}
                  className="block truncate font-semibold after:absolute after:inset-0 @2xl:text-base">{b.name}</Link>
                <p className="text-[13px] text-muted-foreground">{b.channelIds.length} {b.channelIds.length === 1 ? 'channel' : 'channels'}</p>
              </div>
            </div>
          </TableCell>
          <TableCell className={cn(NUM, LG)}>{int(b.posts)}</TableCell>
          <TableCell className={cn(NUM, 'font-semibold @2xl:text-lg')} title={int(b.views)}>
            {compact(b.views)}
            {b.change != null && <div className={cn('text-xs font-medium @lg:hidden', tone(b.change))}>{signed(b.change, pct(b.change))}</div>}
          </TableCell>
          <TableCell className={cn(NUM, 'hidden font-medium @lg:table-cell', tone(b.change))}>{signed(b.change, pct(b.change))}</TableCell>
          <TableCell className={cn(NUM, LG)}>{pct(b.engagement)}</TableCell>
          <TableCell className={cn(NUM, XL)}>{signed(b.followers, int(b.followers))}</TableCell>
          <TableCell className={cn(NUM, XL)}>{int(b.posts && b.views != null ? b.views / b.posts : null)}</TableCell>
          <TableCell className="hidden @2xl:table-cell"><Spark account={b} className="ml-auto" /></TableCell>
          <TableCell><ChevronRight size={16} className="text-muted-foreground" aria-hidden /></TableCell>
        </TableRow>
      ))}
    </TableBody>
  </Table>;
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
          ? <Link href={href} aria-label={`Filter by ${name} (${net})`} title={name} className="block truncate font-medium after:absolute after:inset-0">{name}</Link>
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

function Spark({ account, className }: { account: Account | Brand; className?: string }) {
  const brand = 'color' in account;
  const values = (brand ? account.daily : account.daily.slice(-14)).map(d => d.views);
  const nums = values.filter(v => v != null);
  if (!nums.length) return <span className={cn('block text-right text-muted-foreground', className)}>–</span>;
  const width = brand ? 132 : 52, height = brand ? 38 : 22;
  const min = Math.min(...nums), max = Math.max(...nums);
  const color = brand ? account.color : 'currentColor';
  let path = '';
  values.forEach((v, i) => {
    if (v == null) return;
    const x = 1 + (width - 2) * i / (values.length - 1);
    const y = min === max ? height / 2 : height - 3 - (height - 6) * (v - min) / (max - min);
    path += `${values[i - 1] == null ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    if (values[i - 1] == null && values[i + 1] == null) path += 'h0.1';
  });
  return <svg width={width} height={height} role="img"
    aria-label={`Daily views, last ${values.length} days: ${values.map(v => v ?? 'unreported').join(', ')}`}
    className={cn('shrink-0', !brand && (account.momentum ? MOMENTUM[account.momentum] : 'text-primary'), className)}>
    <path d={path} fill="none" stroke={color} strokeWidth={brand ? 2 : 1.7} strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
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
