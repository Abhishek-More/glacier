'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { startTransition, useEffect, useRef, useState } from 'react';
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

const VIEWS = [['day', 'Day'], ['week', 'Week']] as const;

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
  const { view, day, first, today, brands, videos, counts, tags, tag, openPost } = props;
  const zone = useWorkspaceZone();
  const phone = useIsMobile();
  const box = useRef<HTMLDivElement>(null);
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

  const toolbar = <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
    {list && <Button variant="link" className="-ml-1 px-1 font-semibold" nativeButton={false} render={<Link href={href({ view: undefined })} />}><ChevronLeft />Publishing</Button>}
    <h2 className="text-[22px] font-[640] tracking-[-0.04em] md:text-[28px]">{title}</h2>
    {!list && <span className="flex items-center">
      {([[-1, 'Previous', ChevronLeft], [1, 'Next', ChevronRight]] as const).map(([n, label, Icon]) => <Button key={label} variant="ghost" size="icon-lg" aria-label={`${label} ${view}`}
        nativeButton={false} render={<Link href={href({ day: shift(first, n * days.length) })} prefetch={false} scroll={false} />}><Icon /></Button>)}
      {!days.includes(today) && <Button variant="outline" className="ml-1.5" nativeButton={false} render={<Link href={href({ day: undefined })} scroll={false} />}>Today</Button>}
    </span>}
    <span className="text-muted-foreground">{count(videos.length, 'video')}</span>
    {!list && counts.drafts > 0 && <Link href={href({ view: 'drafts', day: undefined })} className="rounded-md px-1 text-[13px] font-medium text-primary hover:underline">{count(counts.drafts, 'draft')}</Link>}
    {!list && counts.failed > 0 && <Link href={href({ view: 'failed', day: undefined })} className="rounded-md px-1 text-[13px] font-medium text-destructive hover:underline">{counts.failed.toLocaleString('en-US')} failed</Link>}
    <div role="group" aria-label="Filter and view" className="flex w-full flex-wrap items-center gap-2 md:ml-auto md:w-auto">
      {tags.length > 0 && <Jump label="Filter by tag" value={tag ?? ''} options={[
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
    const own = byCell.get(`${b.id} ${d}`);
    // Keeps the brand's other days in their columns.
    if (!own) return <span key={`${b.id} ${d}`} className="max-md:hidden" />;
    return <BrandCard key={`${b.id} ${d}`} brand={b} videos={own} wide={view === 'day'} words={dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })}
      selected={opened?.brandId === b.id && opened.day === d} onOpen={() => show({ brandId: b.id, day: d })} className={view !== 'day' && d !== chosen ? 'max-md:hidden' : undefined} />;
  };

  const none = tag ? 'Nothing has this tag.' : null;
  let body: React.ReactNode;
  if (list) body = videos.length ? <ul className="divide-y rounded-xl border">{(view === 'failed' ? videos.toReversed() : videos).map(v => <li key={v.key}>
    <VideoRow video={v} brand={brands.find(b => b.id === v.brandId)} dated onOpen={() => show({ brandId: v.brandId, day: v.day, post: v.posts[0].id })} /></li>)}</ul>
    : <Empty>{none ?? (view === 'drafts' ? 'No drafts.' : 'No failed posts.')}</Empty>;
  else if (!brands.length) body = <Empty>Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-primary">Channels</Link> to start posting.</Empty>;
  else if (view === 'day') body = videos.length ? <div className="grid grid-cols-1 gap-2 md:grid-cols-[repeat(auto-fill,minmax(270px,1fr))] md:gap-3">{rows.filter(b => byCell.has(`${b.id} ${day}`)).map(b => card(b, day))}</div>
    : <Empty>{none ?? 'No videos this day.'}</Empty>;
  // One grid for the whole week, so a brand's cards are equally tall every day.
  else body = <div>{dayHeads}{videos.length ? <div className="grid grid-cols-1 gap-2 md:grid-cols-7 md:gap-1.5">{rows.map(b => days.map(d => card(b, d)))}</div> : <Empty>{none ?? 'No videos this week.'}</Empty>}
    {videos.length > 0 && !perDay.has(chosen) && <div className="md:hidden"><Empty>{none ?? 'No videos this day.'}</Empty></div>}</div>;

  return <div ref={box} className="flex min-w-0 flex-col gap-4">
    {toolbar}
    {body}
    <p className="text-xs text-muted-foreground">Times are in {zoneLabel(zone)}.</p>
    {opened && brands.some(b => b.id === opened.brandId) && <Panel {...props} opened={opened} phone={phone}
      // Over the weekend's columns unless one of those was pressed; then over the first days.
      left={!phone && view === 'week' && days.indexOf(opened.day) > 4 ? box.current?.getBoundingClientRect().left : undefined}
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
  // The rings are inset because the days above stick on top of the cards.
  return <button type="button" data-card aria-haspopup="dialog" aria-expanded={selected} onClick={onOpen}
    aria-label={`${brand.name}, ${words}, ${count(videos.length, 'video')}${failed ? `, ${failed} failed` : ''}`}
    className={cn('flex min-w-0 cursor-pointer flex-col gap-2 rounded-xl bg-muted p-[7px] text-left outline-none hover:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_4%)] ring-inset focus-visible:ring-3 focus-visible:ring-ring/50 max-md:p-3',
      selected && 'bg-tint hover:bg-tint', failed ? 'ring-2 ring-destructive' : selected && 'ring-2 ring-primary', className)}>
    <span className="flex w-full min-w-0 items-center gap-1.5">
      <BrandMark brand={brand} className="max-md:size-6 max-md:rounded-[7px] max-md:text-sm" />
      <span className="min-w-0 truncate text-[13px] leading-[18px] font-semibold max-md:text-[15px]">{brand.name}</span>
      <span className="md:hidden"><Platforms keys={brand.channels.map(c => c.identifier)} /></span>
      <span className="ml-auto shrink-0 text-xs font-medium text-muted-foreground tabular-nums">{videos.length}</span>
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
