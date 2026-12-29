'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Empty, Status } from '../../components/bits';
import { Jump } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Thumbnail } from '../../components/thumbnail';
import { useWorkspaceZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { useIsMobile } from '@/hooks/use-mobile';
import { compact, zoneLabel } from '../../lib/format';
import type { Tag } from '../../lib/tags';
import { cn } from '../../lib/utils';
import { count, dayLabel, shift, VIDEO_STATE, weekLabel, type BrandItem, type VideoItem, type View } from './model';
import { Panel, WeekFailures } from './panel';

/** Day -> how many videos it has, and whether one failed. */
export type Month = Record<string, { videos: number; failed: boolean }>;
type Picked = { channel?: string; tag?: string; brand?: string; sort?: 'name' };
export type BoardProps = {
  view: View; day: string; /** The first day shown. */ first: string; today: string;
  brands: BrandItem[]; videos: VideoItem[]; month: Month; counts: { drafts: number; failed: number };
  tags: Tag[]; accounts: { id: string; label: string }[]; picked: Picked;
  /** The post a link asked for. */
  openPost?: string;
  editor: boolean; writer: boolean; canRewrite: boolean;
};
/** What the panel shows: a brand's day, or one of its videos, found by any of its posts because its day can change. */
export type Opened = { brandId: string; day: string; post?: string };

const VIEWS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month']] as const;

export const useTime = () => {
  const timeZone = useWorkspaceZone();
  return (at: number | string) => new Date(at).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
};

export function BrandMark({ brand, className }: { brand: BrandItem; className?: string }) {
  return <span aria-hidden className={cn('grid size-[18px] shrink-0 place-items-center rounded-[5px] text-[11px] font-semibold text-white', className)}
    style={{ background: brand.color }}>{brand.name[0]?.toUpperCase()}</span>;
}

export function Platforms({ keys, size = 14 }: { keys: string[]; size?: number }) {
  return <span className="flex shrink-0 items-center gap-1">{[...new Set(keys)].map(key => <PlatformIcon key={key} identifier={key} size={size} />)}</span>;
}

export function Board(props: BoardProps) {
  const { view, day, first, today, brands, videos, month, counts, tags, accounts, picked, openPost, editor } = props;
  const zone = useWorkspaceZone();
  const phone = useIsMobile();
  const box = useRef<HTMLDivElement>(null);
  const brand = brands.find(b => b.id === picked.brand);
  const days = Array.from({ length: view === 'day' ? 1 : 7 }, (_, i) => shift(first, i));
  // Phones show one day of the week at a time.
  const [chosen, setChosen] = useState(days.includes(day) ? day : days[0]);
  const [opened, setOpened] = useState<Opened | null>(() => {
    const video = openPost ? videos.find(v => v.posts.some(p => p.id === openPost)) : undefined;
    return video ? { brandId: video.brandId, day: video.day, post: openPost } : null;
  });

  // Set by the panel while a video has unsaved changes.
  const dirty = useRef(false);
  function show(next: Opened | null) {
    if (dirty.current && !window.confirm('Discard your changes to this video?')) return;
    dirty.current = false;
    setOpened(next);
  }

  const href = (change: Partial<Record<'view' | 'day' | keyof Picked, string>>) => {
    const query = Object.entries({ view: view === 'week' ? undefined : view, day: day === today ? undefined : day, ...picked, ...change }).filter((e): e is [string, string] => !!e[1]);
    return query.length ? `/publishing?${new URLSearchParams(query)}` : '/publishing';
  };
  const list = view === 'drafts' || view === 'failed';
  const shown = brand ? videos.filter(v => v.brandId === brand.id) : videos;
  const byCell = Map.groupBy(shown, v => `${v.brandId} ${v.day}`);
  const needy = new Set(shown.filter(v => v.state === 'failed').map(v => v.brandId));
  const rows = picked.sort === 'name' ? brands : brands.toSorted((a, b) => Number(needy.has(b.id)) - Number(needy.has(a.id)));
  const perDay = Map.groupBy(shown, v => v.day);
  const total = view === 'month' ? Object.entries(month).reduce((sum, [d, m]) => sum + (d.startsWith(day.slice(0, 7)) ? m.videos : 0), 0) : shown.length;

  const monthDay = (n: number) => {
    const [y, m] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10);
  };
  const step = (n: number) => href({ day: view === 'month' ? monthDay(n) : shift(view === 'day' ? day : first, n * days.length) });
  const title = view === 'drafts' ? 'Drafts' : view === 'failed' ? 'Failed posts'
    : view === 'day' ? day === today ? 'Today' : dayLabel(day, { weekday: 'short', month: 'short', day: 'numeric' })
    : view === 'month' ? dayLabel(day, { month: 'long', year: 'numeric' }) : weekLabel(first);

  const toolbar = <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
    {(brand || list) && <Button variant="link" className="-ml-1 px-1 font-semibold" nativeButton={false} render={<Link href={href({ brand: undefined, view: list ? undefined : view })} />}>
      <ChevronLeft />{brand && !list ? 'All brands' : 'Publishing'}</Button>}
    {brand && !list && <span className="flex min-w-0 items-center gap-3 border-l pl-3">
      <BrandMark brand={brand} className="size-9 rounded-[10px] text-base" />
      <span className="min-w-0"><span className="block truncate text-lg leading-6 font-semibold tracking-tight">{brand.name}</span>
        <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground"><Platforms keys={brand.channels.map(c => c.identifier)} /><span className="truncate">{brand.channels[0]?.handle}</span></span></span>
    </span>}
    <h2 className={cn('font-[640] tracking-[-0.04em]', brand && !list ? 'text-lg md:order-1 md:ml-auto' : 'text-[22px] md:text-[28px]')}>{title}</h2>
    {!list && <span className={cn('flex items-center', brand && 'md:order-1')}>
      {([[-1, 'Previous', ChevronLeft], [1, 'Next', ChevronRight]] as const).map(([n, label, Icon]) => <Button key={label} variant="ghost" size="icon-lg" aria-label={`${label} ${view}`}
        nativeButton={false} render={<Link href={step(n)} prefetch={false} scroll={false} />}><Icon /></Button>)}
      {!(days.includes(today) && view !== 'month') && <Button variant="outline" className="ml-1.5" nativeButton={false} render={<Link href={href({ day: undefined })} scroll={false} />}>Today</Button>}
    </span>}
    {!brand && <span className="text-muted-foreground">{count(total, 'video')}</span>}
    {!brand && !list && counts.drafts > 0 && <Link href={href({ view: 'drafts', day: undefined })} className="rounded-md px-1 text-[13px] font-medium text-primary hover:underline">{count(counts.drafts, 'draft')}</Link>}
    {!brand && !list && counts.failed > 0 && <Link href={href({ view: 'failed', day: undefined })} className="rounded-md px-1 text-[13px] font-medium text-destructive hover:underline">{counts.failed.toLocaleString('en-US')} failed</Link>}
    <div role="group" aria-label="Filter and view" className={cn('flex w-full flex-wrap items-center gap-2 md:w-auto', brand && !list ? 'md:order-3' : 'md:ml-auto')}>
      {brand && editor && !list && <Button variant="outline" nativeButton={false} render={<Link href={`/channels#brand-${brand.id}`} />}>Posting times</Button>}
      {!brand && !list && view !== 'month' && brands.length > 1 && <Jump label="Order of brands" value={picked.sort ?? ''} options={[
        { value: '', label: 'Needs you first', href: href({ sort: undefined }) }, { value: 'name', label: 'By name', href: href({ sort: 'name' }) },
      ]} />}
      {!brand && accounts.length > 1 && <Jump label="Filter by channel" value={picked.channel ?? ''} options={[
        { value: '', label: 'All channels', href: href({ channel: undefined }) }, ...accounts.map(a => ({ value: a.id, label: a.label, href: href({ channel: a.id }) })),
      ]} />}
      {tags.length > 0 && view !== 'month' && <Jump label="Filter by tag" value={picked.tag ?? ''} options={[
        { value: '', label: 'All tags', href: href({ tag: undefined }) }, ...tags.map(t => ({ value: t.id, label: t.name, href: href({ tag: t.id }) })),
      ]} />}
      {!list && <nav aria-label="View" className="flex rounded-lg bg-muted p-[3px]">{VIEWS.map(([key, label]) => <Link key={key} href={href({ view: key === 'week' ? undefined : key })} scroll={false}
        aria-current={view === key ? 'page' : undefined} className={cn('rounded-md px-3 py-1 text-[13px] font-medium text-muted-foreground hover:text-foreground', view === key && 'bg-background text-foreground shadow-sm ring-1 ring-border dark:bg-input')}>{label}</Link>)}</nav>}
    </div>
  </div>;

  const dayHeads = <div className="sticky top-0 z-10 -mx-1 grid grid-cols-7 gap-1 bg-background px-1 pb-1.5 max-md:top-(--demo-banner,0px) md:gap-1.5">{days.map(d => {
    const videosThen = perDay.get(d) ?? [];
    const failed = videosThen.some(v => v.state === 'failed');
    const words = `${dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count(videosThen.length, 'video')}${failed ? ', some failed' : ''}`;
    return <div key={d} className="min-w-0">
      <h3 className={cn('hidden items-baseline gap-1.5 border-b-2 px-1 pt-1 pb-2 text-sm md:flex', d === today && 'border-primary text-primary')}>
        <span className="font-semibold" title={words}>{dayLabel(d, { weekday: 'short' })}</span><span className={cn('font-medium', d !== today && 'text-muted-foreground')}>{Number(d.slice(-2))}</span>
        <span className="ml-auto text-[13px] font-normal text-muted-foreground tabular-nums">{videosThen.length}</span>
      </h3>
      <button type="button" aria-label={words} aria-pressed={d === chosen} onClick={() => setChosen(d)}
        className={cn('relative flex h-16 w-full flex-col items-center justify-center rounded-xl bg-muted text-xs text-muted-foreground md:hidden', d === chosen && 'bg-primary text-primary-foreground')}>
        {dayLabel(d, { weekday: 'short' })}<span className={cn('text-lg leading-[22px] font-semibold text-foreground', d === chosen && 'text-primary-foreground')}>{Number(d.slice(-2))}</span>{videosThen.length}
        {failed && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-destructive" />}
      </button>
    </div>;
  })}</div>;

  const card = (b: BrandItem, d: string) => {
    const own = byCell.get(`${b.id} ${d}`) ?? [];
    return <BrandCard key={`${b.id} ${d}`} brand={b} videos={own} wide={view === 'day'} words={dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}
      selected={opened?.brandId === b.id && opened.day === d} onOpen={() => show({ brandId: b.id, day: d })} className={view !== 'day' && d !== chosen ? 'max-md:hidden' : undefined} />;
  };

  let body: React.ReactNode;
  if (list) body = shown.length ? <ul className="divide-y rounded-xl border">{(view === 'failed' ? shown.toReversed() : shown).map(v => <li key={v.key}>
    <VideoRow video={v} brand={brands.find(b => b.id === v.brandId)} dated onOpen={() => show({ brandId: v.brandId, day: v.day, post: v.posts[0].id })} /></li>)}</ul>
    : <Empty>{picked.channel || picked.tag ? 'Nothing matches the filters.' : view === 'drafts' ? 'No drafts.' : 'No failed posts.'}</Empty>;
  else if (view === 'month') body = <MonthGrid first={first} month={month} inMonth={day.slice(0, 7)} today={today} href={d => href({ view: undefined, day: d })} />;
  else if (!brands.length) body = <Empty>Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-primary">Channels</Link> to start posting.</Empty>;
  else if (view === 'day') body = <div className="grid grid-cols-1 gap-2 md:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] md:gap-3">{(brand ? [brand] : rows).map(b => card(b, day))}</div>;
  else if (brand) body = <div className="flex flex-col gap-2">{editor && <WeekFailures videos={shown} />}{dayHeads}<div className="grid grid-cols-1 gap-2 md:grid-cols-7 md:gap-1.5">{days.map(d => <ul key={d} className={cn('flex min-w-0 flex-col gap-2', d !== chosen && 'max-md:hidden')}>
    {(perDay.get(d) ?? []).map(v => <li key={v.key}><VideoCard video={v} onOpen={() => show({ brandId: v.brandId, day: v.day, post: v.posts[0].id })} /></li>)}
    {!perDay.has(d) && <li className="rounded-xl bg-muted px-3 py-4 text-xs text-muted-foreground">No videos</li>}
  </ul>)}</div></div>;
  // One grid for the whole week, so a brand's cards are equally tall every day.
  else body = <div>{dayHeads}<div className="grid grid-cols-1 gap-2 md:grid-cols-7 md:gap-1.5">{rows.map(b => days.map(d => card(b, d)))}</div></div>;

  return <div ref={box} className="flex min-w-0 flex-col gap-4">
    {toolbar}
    {body}
    <p className="text-xs text-muted-foreground">Times are in {zoneLabel(zone)}.</p>
    {opened && <Panel {...props} opened={opened} days={list || view === 'day' ? [opened.day] : days} phone={phone}
      // Over the weekend's columns unless one of those was pressed; then over the first days.
      left={!phone && view === 'week' && days.indexOf(opened.day) > 4 ? box.current?.getBoundingClientRect().left : undefined}
      onOpen={show} dirty={dirty} weekHref={(b: string) => href({ brand: b, view: undefined, day: opened.day })} />}
  </div>;
}

function BrandCard({ brand, videos, words, wide, selected, onOpen, className }: {
  brand: BrandItem; videos: VideoItem[]; words: string; wide: boolean; selected: boolean; onOpen: () => void; className?: string;
}) {
  const failed = videos.filter(v => v.state === 'failed').length;
  // Two rows, or one on a phone. The last one counts the rest.
  const most = wide ? 8 : 6, phoneMost = 5;
  const rest = (shown: number, on: string) => videos.length > shown && <span className={cn('absolute inset-0 grid place-items-center bg-black/60 text-sm font-semibold text-white', on)}>+{videos.length - shown + 1}</span>;
  return <button type="button" data-card aria-haspopup="dialog" aria-expanded={selected} onClick={onOpen}
    aria-label={`${brand.name}, ${words}, ${count(videos.length, 'video')}${failed ? `, ${failed} failed` : ''}`}
    className={cn('flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl bg-muted p-[7px] text-left outline-none hover:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_4%)] focus-visible:ring-3 focus-visible:ring-ring/50 max-md:p-3',
      selected && 'bg-tint hover:bg-tint', failed ? 'ring-2 ring-destructive' : selected && 'ring-2 ring-primary', className)}>
    <span className="flex w-full min-w-0 items-center gap-1.5">
      <BrandMark brand={brand} className="max-md:size-6 max-md:rounded-[7px] max-md:text-sm" />
      <span className={cn('min-w-0 truncate text-[13px] leading-[18px] font-semibold max-md:text-[15px]', !videos.length && 'text-muted-foreground')}>{brand.name}</span>
      <span className="md:hidden"><Platforms keys={brand.channels.map(c => c.identifier)} /></span>
      {videos.length > 0 && <span className="ml-auto shrink-0 text-xs font-medium text-muted-foreground tabular-nums">{videos.length}</span>}
    </span>
    {videos.length ? <span className={cn('grid w-full gap-1 max-md:grid-cols-5 max-md:gap-1.5', wide ? 'grid-cols-4' : 'grid-cols-3')}>
      {videos.slice(0, most).map((v, i) => <Thumbnail key={v.key} still={v.still} file={v.file} className={cn('aspect-[3/4] w-full', i >= phoneMost && 'max-md:hidden', v.state === 'live' && '[&>img]:opacity-45 [&>video]:opacity-45')}>
        {i === most - 1 && rest(most, 'max-md:hidden')}{i === phoneMost - 1 && rest(phoneMost, 'md:hidden')}
      </Thumbnail>)}
    </span> : <span className="text-xs text-muted-foreground">No videos</span>}
  </button>;
}

/** A video in the brand's own week. */
function VideoCard({ video, onOpen }: { video: VideoItem; onOpen: () => void }) {
  const time = useTime();
  const [label, tone] = VIDEO_STATE[video.state];
  const live = video.state === 'live';
  return <button type="button" aria-haspopup="dialog" onClick={onOpen}
    className="flex w-full min-w-0 cursor-pointer overflow-hidden rounded-xl border bg-card text-left outline-none hover:border-ring/50 focus-visible:ring-3 focus-visible:ring-ring/50 md:flex-col">
    <Thumbnail still={video.still} file={video.file} className="w-24 rounded-none max-md:h-24 md:aspect-[5/3] md:w-full">
      {video.state !== 'scheduled' && <span className="absolute top-1.5 left-1.5 rounded-full bg-background"><Status tone={tone}>{label}</Status></span>}
    </Thumbnail>
    <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 px-2.5 py-2">
      <span className="truncate text-[13px] font-semibold" title={video.title}>{video.title}</span>
      <span className="flex items-center justify-between gap-1 text-xs text-muted-foreground">
        {live && video.views !== null ? <span className="text-success">{compact(video.views)} views</span> : time(video.at)}<Platforms keys={video.posts.map(p => p.channel.identifier)} size={13} />
      </span>
    </span>
  </button>;
}

/** A video in a list. `dated` adds its day, where the list isn't about one. */
export function VideoRow({ video, brand, dated, onOpen }: { video: VideoItem; brand?: BrandItem; dated?: boolean; onOpen: () => void }) {
  const time = useTime();
  const [label, tone] = VIDEO_STATE[video.state];
  const failed = video.posts.filter(p => p.state === 'ERROR');
  const out = failed.length > 0 ? video.posts.filter(p => p.state === 'PUBLISHED') : [];
  return <button type="button" onClick={onOpen} className="flex w-full min-w-0 cursor-pointer items-center gap-3.5 px-4 py-3 text-left outline-none hover:bg-muted/60 focus-visible:bg-muted">
    <Thumbnail still={video.still} file={video.file} className="h-[84px] w-[62px]" />
    <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <span className="line-clamp-2 text-[15px] leading-5 font-semibold wrap-anywhere">{video.title}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
        {dated && brand && <span className="flex items-center gap-1.5"><BrandMark brand={brand} className="size-4 rounded text-[10px]" />{brand.name}</span>}
        {dated && dayLabel(video.day, { month: 'short', day: 'numeric' })} {time(video.at)}<Platforms keys={video.posts.map(p => p.channel.identifier)} />
      </span>
      <Status tone={tone}>{label}</Status>
      {out.length > 0 ? <span className="flex items-center gap-1.5 text-xs text-muted-foreground">Went out on <Platforms keys={out.map(p => p.channel.identifier)} size={13} /></span>
        : video.state === 'live' && video.views !== null && <span className="text-xs text-muted-foreground">{compact(video.views)} views so far</span>}
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  </button>;
}

function MonthGrid({ first, month, inMonth, today, href }: { first: string; month: Month; inMonth: string; today: string; href: (day: string) => string }) {
  const days = Array.from({ length: 42 }, (_, i) => shift(first, i));
  // A month can need a sixth week, or not.
  const shown = days[35].startsWith(inMonth) ? days : days.slice(0, 35);
  return <div className="overflow-hidden rounded-xl border">
    <div aria-hidden className="grid grid-cols-7 border-b bg-sidebar text-xs font-medium text-muted-foreground">{shown.slice(0, 7).map(d => <span key={d} className="px-2.5 py-2">{dayLabel(d, { weekday: 'short' })}</span>)}</div>
    <div className="grid grid-cols-7 gap-px bg-border">{shown.map(d => {
      const { videos = 0, failed = false } = month[d] ?? {};
      return <Link key={d} href={href(d)} prefetch={false} aria-label={`${dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count(videos, 'video')}${failed ? ', some failed' : ''}`}
        className={cn('flex min-h-16 flex-col gap-1 bg-background p-2 outline-none hover:bg-muted focus-visible:bg-muted md:min-h-24 md:p-2.5', !d.startsWith(inMonth) && 'text-muted-foreground', failed && 'ring-2 ring-destructive ring-inset')}>
        <span className={cn('grid size-6 place-items-center rounded-full text-[13px] font-medium', d === today && 'bg-primary text-primary-foreground')}>{Number(d.slice(-2))}</span>
        {videos > 0 && <span className="text-lg leading-6 font-semibold tracking-tight md:text-xl">{videos}<span className="ml-1 text-xs font-normal text-muted-foreground max-md:sr-only">{videos === 1 ? 'video' : 'videos'}</span></span>}
      </Link>;
    })}</div>
  </div>;
}
