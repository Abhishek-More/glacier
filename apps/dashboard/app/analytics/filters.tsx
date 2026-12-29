'use client';

import { Download, ListFilter, Search, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from '../../components/ui/sheet';
import { useIsMobile } from '../../hooks/use-mobile';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { Dates } from './dates';
import type { Report } from './model';
import { useGo } from './query';
import { parseFilter, parseRange, toQuery } from './range';

type Options = Report['options'];
/** Brands listed before the rest are asked for. */
const FEW = 5;
const NONE = { brand: null, channel: null, platform: null };

function useFilters(options: Options) {
  const [query, go, pending] = useGo();
  const wanted = parseFilter(toQuery(query));
  const flip = (list: string[], id: string) => list.includes(id) ? list.filter(one => one !== id) : [...list, id];
  // The address can name things that are gone.
  const brands = options.brands.filter(b => wanted.brands.includes(b.id)), platforms = options.platforms.filter(p => wanted.platforms.includes(p));
  const channels = options.channels.filter(c => wanted.channels.includes(c.id));
  return {
    query, go, pending, brands, platforms, channels, count: brands.length + platforms.length + channels.length,
    // Which channels there are to choose from depends on the other two.
    toggleBrand: (id: string) => go({ brand: flip(brands.map(b => b.id), id), channel: null }),
    togglePlatform: (key: string) => go({ platform: flip(platforms, key), channel: null }),
    toggleChannel: (id: string) => go({ channel: flip(channels.map(c => c.id), id) }),
  };
}

const Dot = ({ color }: { color: string }) => <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />;

/** What the page is narrowed to, each with a way to undo it. */
export function ActiveFilters({ options }: { options: Options }) {
  const { count, pending, brands, platforms, channels, toggleBrand, togglePlatform, toggleChannel } = useFilters(options);
  if (!count) return null;
  const chip = (id: string, mark: ReactNode, name: string, remove: () => void) => (
    <li key={id} className="flex h-7 min-w-0 items-center gap-1.5 rounded-lg bg-muted pl-2.5 text-[13px] font-medium">
      {mark}<span className="truncate">{name}</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove filter ${name}`} onClick={remove} className="text-muted-foreground"><X className="size-3.5" /></Button>
    </li>
  );
  return <ul aria-label="Filters" className={cn('flex flex-wrap gap-2 transition-opacity print:hidden', pending && 'opacity-60')}>
    {platforms.map(key => chip(key, <PlatformIcon identifier={key} size={16} />, platform(key).name, () => togglePlatform(key)))}
    {brands.map(b => chip(b.id, <Dot color={b.color} />, b.name, () => toggleBrand(b.id)))}
    {channels.map(c => chip(c.id, <PlatformIcon identifier={c.identifier} size={16} />, c.name, () => toggleChannel(c.id)))}
  </ul>;
}

export function FilterMenu({ options, today, shown }: { options: Options; today: string; shown: number }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const filters = useFilters(options);
  const { count } = filters;
  const trigger = <Button variant="outline" size={count ? 'default' : 'icon'} title="Filters" aria-label={count ? `Filters, ${count} on` : 'Filters'} aria-busy={filters.pending}
    className={cn(count > 0 && 'border-primary bg-tint text-primary tabular-nums hover:bg-tint hover:text-primary aria-expanded:bg-tint aria-expanded:text-primary dark:border-primary dark:bg-tint')} />;
  const face = <><ListFilter />{count > 0 && count}</>;
  const clear = count > 0 && <Button variant="link" size="sm" onClick={() => filters.go(NONE)} className="px-0">Clear all</Button>;
  if (mobile) return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger render={trigger}>{face}</SheetTrigger>
    <SheetContent side="bottom" showCloseButton={false} className="max-h-[88svh] gap-0 rounded-t-2xl">
      <div className="flex h-14 shrink-0 items-center justify-between px-4"><SheetTitle className="font-semibold">Filters</SheetTitle>{clear}</div>
      <div className="min-h-0 overflow-y-auto px-4 pb-4 [--row:2.5rem]"><Choices options={options} today={today} filters={filters} /></div>
      <div className="border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button size="lg" className="h-11 w-full" onClick={() => setOpen(false)}>Show {shown} {shown === 1 ? 'channel' : 'channels'}</Button>
      </div>
    </SheetContent>
  </Sheet>;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={trigger}>{face}</PopoverTrigger>
    <PopoverContent align="end" className="max-h-(--available-height) w-85 gap-0 overflow-y-auto rounded-xl px-4 pt-3 pb-4 [--row:2rem]">
      <div className="flex h-7 shrink-0 items-center justify-between"><PopoverTitle className="font-semibold">Filters</PopoverTitle>{clear}</div>
      <Choices options={options} today={today} filters={filters} />
    </PopoverContent>
  </Popover>;
}

/** Each kind of filter shows once there is something to choose between. */
function Choices({ options, today, filters }: { options: Options; today: string; filters: ReturnType<typeof useFilters> }) {
  const [every, setEvery] = useState(false);
  const [search, setSearch] = useState('');
  const { query, go, brands, platforms, channels, toggleBrand, togglePlatform, toggleChannel } = filters;
  // One left over isn't worth a button.
  const folded = !every && options.brands.length > FEW + 1;
  const listed = folded ? options.brands.filter((b, i) => i < FEW || brands.includes(b)) : options.brands;
  const text = search.trim().toLowerCase();
  const found = options.channels.filter(c => `${c.name} ${platform(c.identifier).name}`.toLowerCase().includes(text));
  const row = (id: string, checked: boolean, toggle: () => void, children: ReactNode) => <li key={id}>
    <label className="flex h-(--row) cursor-pointer items-center gap-2.5">
      <Checkbox checked={checked} onCheckedChange={toggle} />{children}
    </label>
  </li>;
  const heading = 'mb-1 text-[13px] font-medium text-muted-foreground';
  return <div className="flex flex-col gap-3.5 pt-2">
    <Dates range={parseRange(toQuery(query), today)} today={today} go={go} />
    {options.platforms.length > 1 && <section aria-labelledby="filter-platform">
      <h3 id="filter-platform" className={heading}>Platform</h3>
      <div className="flex gap-2">
        {options.platforms.map(key => <Button key={key} variant="outline" aria-pressed={platforms.includes(key)} onClick={() => togglePlatform(key)}
          className="h-(--row) min-w-0 flex-1 px-1 text-[13px] aria-pressed:border-primary aria-pressed:bg-tint aria-pressed:text-primary">
          <PlatformIcon identifier={key} size={16} />{platform(key).name}
        </Button>)}
      </div>
    </section>}
    {options.brands.length > 1 && <section aria-labelledby="filter-brand">
      <h3 id="filter-brand" className={heading}>Brand</h3>
      <ul>{listed.map(b => row(b.id, brands.includes(b), () => toggleBrand(b.id), <><Dot color={b.color} /><span className="truncate">{b.name}</span></>))}</ul>
      {listed.length < options.brands.length && <Button variant="link" size="sm" onClick={() => setEvery(true)} className="ml-6.5 px-0">Show {options.brands.length - listed.length} more</Button>}
    </section>}
    {options.channels.length > 1 && <section aria-labelledby="filter-channel">
      <h3 id="filter-channel" className={heading}>Channel</h3>
      <div className="relative">
        <Search size={16} aria-hidden className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Find a channel" placeholder="Find a channel" value={search} onChange={e => setSearch(e.target.value)} className="h-(--row) pl-8.5" />
      </div>
      <ul className="mt-1.5 max-h-[calc(var(--row)*4.5)] overflow-y-auto">
        {found.map(c => row(c.id, channels.includes(c), () => toggleChannel(c.id), <>
          <PlatformIcon identifier={c.identifier} size={16} /><span className="truncate">{c.name}</span>
          <span className="shrink-0 text-[13px] text-muted-foreground">{platform(c.identifier).name}</span>
        </>))}
      </ul>
      {!found.length && <p className="text-[13px] text-muted-foreground">No channel matches.</p>}
    </section>}
  </div>;
}

const FILES = { channels: 'Channels, CSV', posts: 'Posts, CSV', daily: 'Daily numbers, CSV', summary: 'Summary, Markdown' };

export function ExportMenu({ disabled }: { disabled: boolean }) {
  const params = useSearchParams();
  return <DropdownMenu>
    <DropdownMenuTrigger disabled={disabled} render={<Button variant="outline" />}><Download /><span className="max-sm:sr-only">Export</span></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-52">
      {Object.entries(FILES).map(([file, label]) => {
        const query = new URLSearchParams(params);
        query.set('file', file);
        return <DropdownMenuItem key={file} render={<a href={`/analytics/export?${query}`} download />}>{label}</DropdownMenuItem>;
      })}
      <DropdownMenuItem onClick={() => window.print()}>Print or save as PDF</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
