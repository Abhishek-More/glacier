'use client';

import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, ChevronRight, Filter } from 'lucide-react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Fragment, useState } from 'react';
import { Empty } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs';
import { compact, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { combine, engagement, type Account, type Brand, type Measure, type Report, type VideoRow } from './model';

const Trends = dynamic(() => import('./trends').then(m => m.Trends), {
  loading: () => <p role="status" className="min-h-44 text-muted-foreground">Loading daily trends…</p>,
});

const TABS = { videos: 'Videos', channels: 'Channels', brands: 'Brands' };
const LABELS = { views: 'Views', likes: 'Likes', comments: 'Comments', engagement: 'Engagement', followers: 'New followers',
  posts: 'Posts', change: 'View change', published: 'Published' };
type Key = keyof typeof LABELS;
const PAGE = 15;
const HEAD = 'bg-sidebar hover:bg-sidebar [&_th]:text-xs [&_th]:text-muted-foreground [&_th:first-child]:pl-4';
const NUM = 'text-right tabular-nums';
const int = (n: number) => n.toLocaleString('en-US');
function value(key: Key, n: number | null) {
  if (n == null) return <span className="text-muted-foreground" aria-label="Unavailable">–</span>;
  if (key === 'engagement' || key === 'change') return `${key === 'change' && n > 0 ? '+' : ''}${n.toFixed(1)}%`;
  return int(n);
}

function useRanking<K extends Key, T extends Record<K, number | null>>(rows: T[], keys: K[], name: string) {
  const params = useSearchParams();
  const key = keys.find(k => k === params.get(name)) ?? keys[0];
  const asc = params.get(name) === key && params.get(`${name}Dir`) === 'asc';
  const change = (k: K) => {
    const q = new URLSearchParams(params);
    q.set(name, k);
    if (k === key && !asc) q.set(`${name}Dir`, 'asc'); else q.delete(`${name}Dir`);
    window.history.replaceState(null, '', `?${q}`);
  };
  const sorted = rows.toSorted((a, b) => {
    const x = a[key], y = b[key];
    if (x == null) return y == null ? 0 : 1;
    if (y == null) return -1;
    return asc ? x - y : y - x;
  });
  const arrow = asc ? <ArrowUp size={15} aria-hidden /> : <ArrowDown size={15} aria-hidden />;
  const header = (k: K, className?: string) => <TableHead key={k} className={cn(NUM, className)}
    aria-sort={k === key ? (asc ? 'ascending' : 'descending') : undefined}>
    <button type="button" onClick={() => change(k)} className={cn('inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-sm hover:text-primary focus-visible:ring-2 focus-visible:ring-ring', k === key && 'font-semibold text-primary')}>
      {LABELS[k]}{k === key && arrow}
    </button>
  </TableHead>;
  const controls = <div className="flex min-w-0 items-center gap-1 @4xl:hidden">
    <NativeSelect aria-label={`Sort ${name}`} value={key} onChange={e => change(e.target.value as K)} className="min-w-0 flex-1 [&_select]:h-11">
      {keys.map(k => <NativeSelectOption key={k} value={k}>{LABELS[k]}</NativeSelectOption>)}
    </NativeSelect>
    <Button variant="outline" className="size-11" onClick={() => change(key)} aria-label={`Sort ${LABELS[key]} ${asc ? 'descending' : 'ascending'}`}>{arrow}</Button>
  </div>;
  return { key, sorted, header, controls };
}

export function Breakdowns({ report }: { report: Report }) {
  const params = useSearchParams();
  const tab = params.get('tab');
  const active = tab === 'channels' || tab === 'brands' ? tab : 'videos';
  if (!report.accounts.length) return null;
  return <Tabs value={active} onValueChange={next => {
    const q = new URLSearchParams(params);
    if (next === 'videos') q.delete('tab'); else q.set('tab', String(next));
    window.history.replaceState(null, '', q.size ? `?${q}` : location.pathname);
  }} aria-label="Performance breakdown" render={<section />} className="@container min-w-0 gap-5">
    <TabsList variant="line" aria-label="Breakdown" className="w-full justify-start gap-5 border-b p-0 group-data-horizontal/tabs:h-12">
      {Object.entries(TABS).map(([key, label]) => <TabsTrigger key={key} value={key}
        className="h-full flex-none rounded-none border-0 border-b-2 border-transparent px-1 text-muted-foreground after:hidden data-active:border-primary data-active:font-semibold data-active:text-primary">
        {label}
      </TabsTrigger>)}
    </TabsList>
    <TabsContent value="videos"><Videos report={report} /></TabsContent>
    {(['channels', 'brands'] as const).map(t => <TabsContent key={t} value={t} className="flex min-w-0 flex-col gap-6">
      {active === t && <><Trends report={report} /><Comparison report={report} tab={t} /></>}
    </TabsContent>)}
  </Tabs>;
}

const VIDEO_METRICS: Measure[] = ['views', 'likes', 'comments', 'engagement', 'followers'];
function rankVideos(posts: VideoRow[]) {
  // A title is not an identity. An unlinked post always stands alone.
  return Array.from(Map.groupBy(posts, p => p.videoId ?? `post:${p.id}`), ([id, releases]) => {
    const metrics = releases.map(p => ({ ...p, engagement: engagement(p) }));
    const totals = combine(metrics);
    const partial = VIDEO_METRICS.filter(k => totals[k] != null && metrics.some(p => p[k] == null));
    return { id, releases, partial, ...totals, published: Date.parse(releases[0].date), poster: releases.find(p => p.poster)?.poster };
  });
}

function Videos({ report }: { report: Report }) {
  const { videos, accounts, timeZone } = report;
  const groups = rankVideos(videos);
  const columns = VIDEO_METRICS.filter(k => k !== 'followers' || groups.some(g => g.followers != null));
  const { sorted, key, header, controls } = useRanking(groups, [...columns, 'published'] as const, 'videos');
  const [expanded, setExpanded] = useState<string | null>();
  const [limit, setLimit] = useState(PAGE);
  if (!report.postsAvailable) return <Empty>Post history is unavailable. <Link href="/system" className="underline">Check system health</Link></Empty>;
  if (!videos.length) return <Empty>No posts published in the last {report.days} days for these channels.</Empty>;
  const channels = new Map(accounts.map(a => [a.id, a]));
  const date = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric' });
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const max = key === 'published' ? 0 : Math.max(...groups.map(g => g[key] ?? 0));
  const unlinked = groups.filter(g => !g.releases[0].videoId).length;
  const linked = groups.length - unlinked;
  const open = expanded === undefined ? sorted[0].id : expanded;
  const total = combine(groups);
  const partial = groups.some(g => g.partial.length);
  const counted = videos.filter(v => v.views != null).length;
  return <section aria-labelledby="video-ranking">
    <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
      <div>
        <h2 id="video-ranking" className="text-xl font-semibold tracking-tight">Video performance</h2>
        <p className="mt-1 text-sm text-muted-foreground">{linked} {linked === 1 ? 'video' : 'videos'}{unlinked > 0 && ` + ${unlinked} unlinked ${unlinked === 1 ? 'post' : 'posts'}`} · {videos.length} channel {videos.length === 1 ? 'post' : 'posts'}</p>
      </div>
      <dl className="flex w-full justify-between gap-4 tabular-nums @2xl:w-auto @2xl:gap-8">
        {(['views', 'likes', 'comments'] as const).map(k => <div key={k}>
          <dt className="text-xs text-muted-foreground">{LABELS[k]}</dt>
          <dd className="text-2xl font-semibold tracking-tight" title={total[k] == null ? 'Unavailable' : int(total[k])}>
            {compact(total[k])}{total[k] != null && videos.some(p => p[k] == null) && '*'}
          </dd>
        </div>)}
        {counted > 0 && <div className="hidden @3xl:block">
          <dt className="text-xs text-muted-foreground">Views / post</dt>
          <dd className="text-2xl font-semibold tracking-tight">{compact(total.views! / counted)}{counted < videos.length && '*'}</dd>
        </div>}
      </dl>
    </div>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <p className="text-[13px] text-muted-foreground">Lifetime counts for releases in this period.{(partial || videos.some(p => p.views == null || p.likes == null || p.comments == null)) && ' * Available counts only.'}</p>
      {controls}
    </div>
    <Table aria-label="Video rankings" className="block @4xl:table">
      <TableHeader className="hidden @4xl:table-header-group">
        <TableRow className={HEAD}>
          <TableHead>Video</TableHead>
          {header('published')}
          {columns.map(k => header(k))}
          <TableHead className="w-9"><span className="sr-only">Compare platforms</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody className="block @4xl:table-row-group">
        {sorted.slice(0, limit).map((g, i) => {
          const first = g.releases[0];
          const names = [...new Set(g.releases.map(p => channels.get(p.channelId)!.name))].join(', ');
          const show = open === g.id;
          return <Fragment key={g.id}>
            <TableRow className={cn('relative flex flex-wrap items-center gap-x-4 gap-y-1 py-3 @4xl:table-row @4xl:py-0', show && 'border-transparent bg-muted/40')}>
              <TableCell className="w-full p-0 @4xl:max-w-0 @4xl:py-3 @4xl:pl-4">
                <button type="button" aria-expanded={show} onClick={() => setExpanded(show ? null : g.id)}
                  aria-label={`Compare platforms for ${first.title}`}
                  className="flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-md text-left after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="w-5 shrink-0 text-center text-sm font-medium text-muted-foreground tabular-nums">{i + 1}</span>
                  {g.poster && <img alt="" src={g.poster} width={48} height={64} loading="lazy" referrerPolicy="no-referrer" onError={e => { e.currentTarget.hidden = true; }} className="h-16 w-12 shrink-0 rounded-md object-cover" />}
                  <span className="min-w-0 flex-1">
                    <span className={cn('font-semibold wrap-anywhere whitespace-normal', !show && 'line-clamp-2')} title={first.title}>{first.title}</span>
                    <span className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      {[...new Set(g.releases.map(p => channels.get(p.channelId)!.identifier))].map(identifier => <PlatformIcon key={identifier} identifier={identifier} size={15} />)}
                      <span className="truncate">{names}</span><span className="@4xl:hidden">· {date.format(g.published)}</span>
                    </span>
                  </span>
                  <ChevronDown aria-hidden size={16} className={cn('shrink-0 @4xl:hidden', show && 'rotate-180')} />
                </button>
              </TableCell>
              <TableCell className={cn(NUM, 'hidden text-muted-foreground @4xl:table-cell')}>{date.format(g.published)}</TableCell>
              {columns.map(k => <TableCell key={k} className={cn(NUM, 'p-0 py-1 text-xs @4xl:px-2 @4xl:text-sm', key === k && 'font-semibold')}>
                {value(k, g[k])}{g.partial.includes(k) && <span title="Some releases have no count" className="text-muted-foreground">*</span>}
                <span className="font-normal text-muted-foreground @4xl:hidden"> {LABELS[k].toLowerCase()}</span>
                {key === k && max > 0 && g[k] != null && <span aria-hidden className="mt-1.5 hidden h-1 w-full overflow-hidden rounded-full bg-muted @4xl:block">
                  <span className="block h-full rounded-full bg-primary" style={{ width: `${100 * g[k] / max}%` }} />
                </span>}
              </TableCell>)}
              <TableCell className="hidden @4xl:table-cell"><ChevronDown size={16} aria-hidden className={cn(show && 'rotate-180')} /></TableCell>
            </TableRow>
            {show && <TableRow className="block bg-muted/40 @4xl:table-row">
              <TableCell colSpan={columns.length + 3} className="block px-3 pt-0 pb-3 whitespace-normal @4xl:table-cell @4xl:px-5 @4xl:pl-12">
                {g.releases.map(p => {
                  const a = channels.get(p.channelId)!;
                  const net = platform(a.identifier).name;
                  const label = <><PlatformIcon identifier={a.identifier} size={16} />{net}</>;
                  return <div key={p.id} className="flex flex-col gap-x-4 border-t py-1.5 text-sm @4xl:flex-row @4xl:items-center @4xl:justify-between">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3">
                      {p.href ? <a href={p.href} target="_blank" rel="noreferrer" aria-label={`Open ${first.title} on ${net} (${a.name})`}
                        className="inline-flex min-h-11 items-center gap-2 font-medium hover:underline">{label}<ArrowUpRight aria-hidden size={14} /></a>
                        : <span className="inline-flex items-center gap-2 font-medium">{label}</span>}
                      <span className="text-xs wrap-anywhere text-muted-foreground">{a.name} · <time dateTime={p.date}>{date.format(Date.parse(p.date))}, {clock.format(Date.parse(p.date))}</time>{p.checked && ` · checked ${p.checked}`}</span>
                    </div>
                    <span className="flex flex-wrap gap-x-3 text-[13px] tabular-nums">
                      {columns.map(k => <span key={k}>{value(k, k === 'engagement' ? engagement(p) : p[k])} <span className="text-muted-foreground">{LABELS[k].toLowerCase()}</span></span>)}
                    </span>
                  </div>;
                })}
                {first.videoId && <Link href={`/videos/${first.videoId}`} className="inline-flex min-h-11 items-center gap-1 font-medium text-primary hover:underline">View video <ChevronRight aria-hidden size={14} /></Link>}
              </TableCell>
            </TableRow>}
          </Fragment>;
        })}
      </TableBody>
    </Table>
    {sorted.length > limit && <Button className="mt-3 h-11" variant="outline" onClick={() => setLimit(limit + PAGE)}>Show more videos</Button>}
    <p className="mt-3 text-[13px] text-muted-foreground">Published shows the latest release. Engagement is likes and comments divided by views, using available counts. A dash means unavailable.</p>
  </section>;
}

const COMPARISONS = ['views', 'posts', 'change', 'engagement', 'followers'] as const;
function Comparison({ report, tab }: { report: Report; tab: 'channels' | 'brands' }) {
  const params = useSearchParams();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const source: (Brand | Account)[] = tab === 'channels' ? report.accounts : report.brands;
  const columns = COMPARISONS.filter(k => k === 'views' || source.some(a => a[k] != null));
  const text = query.trim().toLowerCase();
  const rows = !text ? source : source.filter(a => 'identifier' in a && [a.name, a.brand, a.profile, platform(a.identifier).name].some(s => s?.toLowerCase().includes(text)));
  const { sorted, key, controls, header } = useRanking(rows, columns, tab);
  return <section aria-label={`${TABS[tab]} ranking`}>
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-lg font-semibold">{TABS[tab]} <span className="text-muted-foreground">{rows.length}</span></h2>
      {tab === 'channels' && <Input type="search" aria-label="Search channels" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search channels" className="h-11 w-full @4xl:h-9 @4xl:w-56" />}
      {controls}
    </div>
    {!rows.length ? <Empty>No channels match your search.</Empty> : <Table aria-label={TABS[tab]}>
      <TableHeader><TableRow className={HEAD}>
        <TableHead>{tab === 'channels' ? 'Channel' : 'Brand'}</TableHead>
        {columns.map(k => header(k, 'hidden @4xl:table-cell'))}
        <TableHead className="hidden @5xl:table-cell">{tab === 'channels' ? '14-day trend' : 'Daily views'}</TableHead>
        <TableHead className="text-right @4xl:hidden">{LABELS[key]}</TableHead>
        <TableHead><span className="sr-only">Filter report</span></TableHead>
      </TableRow></TableHeader>
      <TableBody>{sorted.slice(0, limit).map(a => {
        const channel = 'identifier' in a;
        const next = new URLSearchParams(params);
        next.delete('channel');
        for (const id of channel ? [a.id] : a.channelIds) next.append('channel', id);
        const detail = channel ? [platform(a.identifier).name, a.brand !== a.name && a.brand].filter(Boolean).join(' · ')
          : [...new Set(report.accounts.filter(c => a.channelIds.includes(c.id)).map(c => c.name))].join(', ');
        return <TableRow key={a.id} className="relative">
          <TableCell className="w-full max-w-0 pl-4">
            <div className="flex min-h-11 items-center gap-2">
              {channel ? <PlatformIcon identifier={a.identifier} size={20} /> : <span className="size-3 shrink-0 rounded-full" aria-hidden style={{ backgroundColor: a.color }} />}
              <div className="min-w-0">
                <Link className="block truncate font-medium after:absolute after:inset-0" href={`?${next}`} aria-label={`Filter by ${a.name} (${detail})`}>{a.name}</Link>
                <p className="truncate text-xs text-muted-foreground" title={detail}>{detail}</p>
              </div>
            </div>
          </TableCell>
          {columns.map(k => <TableCell key={k} className={cn(NUM, 'hidden @4xl:table-cell', key === k && 'font-semibold')}>{value(k, a[k])}</TableCell>)}
          <TableCell className="hidden @5xl:table-cell"><Spark account={a} /></TableCell>
          <TableCell className={cn(NUM, 'font-semibold @4xl:hidden')}>{value(key, a[key])}</TableCell>
          <TableCell><Filter size={15} aria-hidden className="text-muted-foreground" /></TableCell>
        </TableRow>;
      })}</TableBody>
    </Table>}
    {sorted.length > limit && <Button variant="outline" className="mt-3 h-11" onClick={() => setLimit(limit + PAGE)}>Show more {tab}</Button>}
    <p className="mt-3 text-[13px] text-muted-foreground">{columns.includes('change') ? `View change compares matched days with the previous ${report.days} days.` : 'No growth comparison yet. It needs comparable days and a nonzero previous total.'} Select a row to filter the report.</p>
    {tab === 'channels' && <p className="mt-1 hidden text-[13px] text-muted-foreground @5xl:block">Trend compares the latest seven reported days with the seven before. A change within 5% is steady.</p>}
  </section>;
}

function Spark({ account }: { account: Account | Brand }) {
  const days = 'color' in account ? account.daily : account.daily.slice(-14);
  const values = days.map(d => d.views).filter(v => v != null);
  if (values.length !== days.length || ('momentum' in account && !account.momentum)) return <span className="text-xs text-muted-foreground">Incomplete</span>;
  const top = Math.max(...values, 1);
  const points = values.map((v, i) => `${i * 80 / (values.length - 1)},${22 - v * 20 / top}`).join(' ');
  return <>
    <svg width={82} height={24} role="img" aria-label={`Daily views, last ${values.length} days: ${values.join(', ')}`} className="text-primary">
      <polyline points={points} fill="none" stroke={'color' in account ? account.color : 'currentColor'} strokeWidth={1.7} />
    </svg>
    {'momentum' in account && <span className="text-xs text-muted-foreground">{account.momentum === 'Stagnant' ? 'Steady' : account.momentum}</span>}
  </>;
}
