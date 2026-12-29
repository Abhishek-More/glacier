'use client';

import { ChevronLeft, ChevronRight, CircleAlert } from 'lucide-react';
import Link from 'next/link';
import { startTransition, useEffect, useRef, useState } from 'react';
import { Empty, Status } from '../../components/bits';
import { FilterMenu } from '../../components/filter-menu';
import { PlatformIcon } from '../../components/platform-icon';
import { Thumbnail } from '../../components/thumbnail';
import { Views } from '../../components/views';
import { useWorkspaceZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { compact, zoneLabel } from '../../lib/format';
import type { Tag } from '../../lib/tags';
import { cn } from '../../lib/utils';
import { count, dayLabel, shift, VIDEO_STATE, weekLabel, type BrandItem, type VideoItem, type View } from './model';
import { Panel } from './panel';

export type BoardProps = {
  view: View; day: string; /** The first day shown. */ first: string; today: string;
  brands: BrandItem[]; videos: VideoItem[]; counts: { drafts: number; failed: number };
  tags: Tag[]; /** The tag filtered by. */ tag?: string;
  /** The post a link asked for. */
  openPost?: string;
  editor: boolean; writer: boolean; canRewrite: boolean;
};
/** What the panel shows: a brand's day, or one of its videos, found by any of its posts because its day can change. */
export type Opened = { brandId: string; day: string; post?: string };

export const useTime = () => {
  const timeZone = useWorkspaceZone();
  return (at: number | string) => new Date(at).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
};

export function BrandMark({ brand, className }: { brand: BrandItem; className?: string }) {
  return <span aria-hidden className={cn('grid size-4.5 shrink-0 place-items-center rounded-sm text-xs font-semibold text-white', className)}
    style={{ background: brand.color }}>{brand.name[0]?.toUpperCase()}</span>;
}

export function Platforms({ keys, size = 14 }: { keys: string[]; size?: number }) {
  return <span className="flex shrink-0 items-center gap-1">{[...new Set(keys)].map(key => <PlatformIcon key={key} identifier={key} size={size} />)}</span>;
}

export function Board(props: BoardProps) {
  const { view, day, first, today, brands, videos, counts, tags, tag, openPost } = props;
  const zone = useWorkspaceZone();
  const days = Array.from({ length: view === 'day' ? 1 : 7 }, (_, i) => shift(first, i));
  // Phones show one day of the week at a time.
  const [chosen, setChosen] = useState(days.includes(day) ? day : days[0]);
  const [opened, setOpened] = useState<Opened | null>(() => {
    const video = openPost ? videos.find(v => v.posts.some(p => p.id === openPost)) : undefined;
    return video ? { brandId: video.brandId, day: video.day, post: openPost } : null;
  });

  const [closing, setClosing] = useState(false);
  // Set by the panel while a video has unsaved changes.
  const dirty = useRef(false);
  function show(next: Opened | null) {
    if (dirty.current && !window.confirm('Discard your changes to this video?')) return;
    dirty.current = false;
    // The panel stays until it has slid away.
    setClosing(!next);
    if (next) setOpened(next);
  }

  const href = (change: Partial<Record<'view' | 'day' | 'tag', string>>) => {
    const query = Object.entries({ view: view === 'week' ? undefined : view, day: day === today ? undefined : day, tag, ...change }).filter((e): e is [string, string] => !!e[1]);
    return query.length ? `/publishing?${new URLSearchParams(query)}` : '/publishing';
  };
  const list = view === 'drafts' || view === 'failed';
  const byCell = Map.groupBy(videos, v => `${v.brandId} ${v.day}`);
  const perDay = Map.groupBy(videos, v => v.day);
  // Brands with something to fix come first.
  const busy = new Set(videos.map(v => v.brandId)), needy = new Set(videos.filter(v => v.state === 'failed').map(v => v.brandId));
  const sorted = brands.filter(b => busy.has(b.id)).sort((a, b) => Number(needy.has(b.id)) - Number(needy.has(a.id)));
  // A screenful comes with the page. A hundred brands are 700 cards, which would hold up the first click, so the rest follows.
  const [all, setAll] = useState(false);
  useEffect(() => startTransition(() => setAll(true)), []);
  const rows = all ? sorted : sorted.slice(0, 20);
  const title = view === 'drafts' ? 'Drafts' : view === 'failed' ? 'Failed posts'
    : view === 'day' ? day === today ? 'Today' : dayLabel(day, { weekday: 'short', month: 'short', day: 'numeric' })
    : weekLabel(first);

  const toolbar = <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-1.5 md:pr-3 md:pl-5">
    {list && <Button variant="ghost" className="-ml-2 px-2" nativeButton={false} render={<Link href={href({ view: undefined })} />}><ChevronLeft />Publishing</Button>}
    {/* The dates get their own row on phones. */}
    <div className={cn('flex items-center gap-3', !list && 'max-md:w-full')}>
      <h2 className="text-base font-semibold whitespace-nowrap">{title}</h2>
      {!list && <span className="flex items-center max-md:flex-1">{([[-1, 'Previous', ChevronLeft], [1, 'Next', ChevronRight]] as const).map(([n, label, Icon]) => <Button key={label} variant="ghost" size="icon" className="max-md:size-9" aria-label={`${label} ${view}`}
        nativeButton={false} render={<Link href={href({ day: shift(first, n * days.length) })} prefetch scroll={false} />}><Icon /></Button>)}
        {!days.includes(today) && <Button variant="outline" className="ml-1.5 max-md:ml-auto" nativeButton={false} render={<Link href={href({ day: undefined })} scroll={false} />}>Today</Button>}
      </span>}
    </div>
    <span className="flex items-center gap-3 whitespace-nowrap text-muted-foreground tabular-nums">
      {count(videos.length, 'video')}
      {!list && counts.drafts > 0 && <Link href={href({ view: 'drafts', day: undefined })} className="rounded-sm hover:text-foreground hover:underline">{count(counts.drafts, 'draft')}</Link>}
      {!list && counts.failed > 0 && <Link href={href({ view: 'failed', day: undefined })} className="flex items-center gap-1.5 rounded-sm font-medium text-destructive hover:underline">
        <CircleAlert className="size-3.5 shrink-0" aria-hidden />{counts.failed.toLocaleString('en-US')} failed</Link>}
    </span>
    <div role="group" aria-label="Filter and view" className="ml-auto flex items-center gap-2">
      {tags.length > 0 && <FilterMenu clear={href({ tag: undefined })} groups={[{ label: 'Tag', value: tag ?? '', options: [
        { value: '', label: 'All tags', href: href({ tag: undefined }) },
        ...tags.map(t => ({ value: t.id, label: t.name, href: href({ tag: t.id }), icon: <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `var(--chart-${t.color})` }} /> })),
      ] }]} />}
      {!list && <Views label="View" value={view} items={[{ key: 'day', label: 'Day', href: href({ view: 'day' }) }, { key: 'week', label: 'Week', href: href({ view: undefined }) }]} />}
    </div>
  </div>;

  const dayHeads = <div className="sticky top-0 z-10 grid shrink-0 grid-cols-7 border-b bg-background max-md:top-(--demo-banner,0px) max-md:gap-1 max-md:px-4 max-md:py-2 md:divide-x">{days.map(d => {
    const videosThen = perDay.get(d) ?? [];
    const failed = videosThen.some(v => v.state === 'failed');
    const words = `${dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count(videosThen.length, 'video')}${failed ? ', some failed' : ''}`;
    return <div key={d} className="min-w-0">
      <h3 className={cn('hidden h-9 items-center gap-1.5 px-2.5 font-medium md:flex', d === today && 'text-primary')}>
        <span className={cn(d !== today && 'text-muted-foreground')} title={words}>{dayLabel(d, { weekday: 'short' })}</span>{Number(d.slice(-2))}
        {videosThen.length > 0 && <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">{videosThen.length}</span>}
      </h3>
      <button type="button" aria-label={words} aria-pressed={d === chosen} onClick={() => setChosen(d)}
        className={cn('relative flex h-16 w-full flex-col items-center justify-center rounded-lg border border-transparent text-xs text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:hidden', d === chosen && 'border-input bg-muted text-foreground')}>
        {dayLabel(d, { weekday: 'short' })}<span className={cn('text-base font-semibold', d === today ? 'text-primary' : 'text-foreground')}>{Number(d.slice(-2))}</span>{videosThen.length}
        {failed && <span className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-destructive" />}
      </button>
    </div>;
  })}</div>;

  const card = (b: BrandItem, d: string) => {
    const own = byCell.get(`${b.id} ${d}`);
    // Keeps the brand's other days in their columns.
    if (!own) return <span key={`${b.id} ${d}`} className="max-md:hidden" />;
    return <BrandCard key={`${b.id} ${d}`} brand={b} videos={own} wide={view === 'day'} words={dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}
      selected={opened?.brandId === b.id && opened.day === d} onOpen={() => show({ brandId: b.id, day: d })} className={view === 'day' ? undefined : cn('md:mx-2', d !== chosen && 'max-md:hidden')} />;
  };

  const none = tag ? 'Nothing has this tag.' : null;
  let body: React.ReactNode;
  if (list) body = videos.length ? <ul className="divide-y border-b">{(view === 'failed' ? videos.toReversed() : videos).map(v => <li key={v.key}>
    <VideoRow video={v} brand={brands.find(b => b.id === v.brandId)} dated onOpen={() => show({ brandId: v.brandId, day: v.day, post: v.posts[0].id })} /></li>)}</ul>
    : <Empty>{none ?? (view === 'drafts' ? 'No drafts.' : 'No failed posts.')}</Empty>;
  else if (!brands.length) body = <Empty>Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-primary">Channels</Link> to start posting.</Empty>;
  else if (view === 'day') body = videos.length ? <div className="grid grid-cols-1 gap-2 p-4 md:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] md:gap-3 md:p-5">{rows.filter(b => byCell.has(`${b.id} ${day}`)).map(b => card(b, day))}</div>
    : <Empty>{none ?? 'No videos this day.'}</Empty>;
  // One grid for the whole week, so a brand's cards are equally tall every day.
  else body = <div className="relative flex flex-1 flex-col">
    {/* The lines between the days, down to the end of the page. */}
    {videos.length > 0 && <div aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-7 divide-x max-md:hidden">{days.map(d => <span key={d} />)}</div>}
    {dayHeads}
    {videos.length ? <div className="grid grid-cols-1 gap-2 p-4 md:grid-cols-7 md:gap-x-0 md:px-0 md:py-2">{rows.map(b => days.map(d => card(b, d)))}</div> : <Empty>{none ?? 'No videos this week.'}</Empty>}
    {videos.length > 0 && !perDay.has(chosen) && <div className="md:hidden"><Empty>{none ?? 'No videos this day.'}</Empty></div>}</div>;

  return <div className="flex min-w-0 flex-1 flex-col">
    {toolbar}
    {body}
    <p className={cn('mt-auto px-4 py-3 text-xs text-muted-foreground md:px-5', view === 'week' && videos.length > 0 && 'md:border-t')}>Times are in {zoneLabel(zone)}.</p>
    {opened && brands.some(b => b.id === opened.brandId) && <Panel {...props} opened={opened} open={!closing} onClosed={() => setOpened(null)}
      onOpen={show} dirty={dirty} />}
  </div>;
}

function BrandCard({ brand, videos, words, wide, selected, onOpen, className }: {
  brand: BrandItem; videos: VideoItem[]; words: string; wide: boolean; selected: boolean; onOpen: () => void; className?: string;
}) {
  const failed = videos.filter(v => v.state === 'failed').length;
  // Two rows, or one on a phone. The last one counts the rest.
  const most = wide ? 8 : 6, phoneMost = 5;
  const rest = (shown: number, on: string) => videos.length > shown && <span className={cn('absolute inset-0 grid place-items-center bg-black/60 text-sm font-semibold text-white', on)}>+{videos.length - shown + 1}</span>;
  // The focus ring is inset because the days above stick on top of the cards.
  return <button type="button" data-nav-row aria-haspopup="dialog" aria-expanded={selected} onClick={onOpen}
    aria-label={`${brand.name}, ${words}, ${count(videos.length, 'video')}${failed ? `, ${failed} failed` : ''}`}
    className={cn('flex min-w-0 scroll-mt-11 cursor-pointer flex-col gap-2 rounded-lg border border-input p-2 text-left outline-none ring-inset focus-visible:ring-3 focus-visible:ring-ring/50 max-md:p-3',
      selected ? 'bg-muted' : 'bg-card hover:bg-muted/60', className)}>
    <span className="flex w-full min-w-0 items-center gap-1.5">
      <BrandMark brand={brand} className="size-6 rounded-md text-sm md:hidden" />
      <span className="min-w-0 truncate font-medium">{brand.name}</span>
      <span className="md:hidden"><Platforms keys={brand.channels.map(c => c.identifier)} /></span>
      {/* Seven columns in a narrow window only have room for the icon. */}
      {failed ? <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-medium text-destructive">
        <CircleAlert className="size-3.5" aria-hidden /><span className={cn(!wide && 'md:@max-4xl/main:hidden')}>{failed > 1 ? `${failed} failed` : 'Failed'}</span></span>
        : <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{videos.length}</span>}
    </span>
    <span className={cn('grid w-full gap-1 max-md:grid-cols-5 max-md:gap-1.5', wide ? 'grid-cols-4' : 'grid-cols-3')}>
      {videos.slice(0, most).map((v, i) => <Thumbnail key={v.key} still={v.still} file={v.file} className={cn('aspect-[3/4] w-full', i >= phoneMost && 'max-md:hidden', v.state === 'live' && '[&>img]:opacity-45 [&>video]:opacity-45')}>
        {i === most - 1 && rest(most, 'max-md:hidden')}{i === phoneMost - 1 && rest(phoneMost, 'md:hidden')}
      </Thumbnail>)}
    </span>
  </button>;
}

/** A video in a list. `dated` adds its day, where the list isn't about one. */
export function VideoRow({ video, brand, dated, onOpen }: { video: VideoItem; brand?: BrandItem; dated?: boolean; onOpen: () => void }) {
  const time = useTime();
  const [label, tone] = VIDEO_STATE[video.state];
  const failed = video.posts.filter(p => p.state === 'ERROR');
  const out = failed.length > 0 ? video.posts.filter(p => p.state === 'PUBLISHED') : [];
  return <button type="button" data-nav-row onClick={onOpen} className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-4 py-2.5 text-left outline-none ring-inset hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50 md:px-5">
    <Thumbnail still={video.still} file={video.file} className="h-13.5 w-10" />
    <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <span className="line-clamp-2 font-medium wrap-anywhere">{video.title}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        {dated && brand && <span className="flex items-center gap-1.5"><BrandMark brand={brand} className="size-4" />{brand.name}</span>}
        {dated && dayLabel(video.day, { month: 'short', day: 'numeric' })} {time(video.at)}<Platforms keys={video.posts.map(p => p.channel.identifier)} />
        <Status tone={tone}>{label}</Status>
        {out.length > 0 ? <span className="flex items-center gap-1.5">Went out on <Platforms keys={out.map(p => p.channel.identifier)} /></span>
          : video.state === 'live' && video.views !== null && <span>{compact(video.views)} views so far</span>}
      </span>
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  </button>;
}
