'use client';

import { Download, X } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Dot } from '../../components/bits';
import { FilterFrame } from '../../components/filter-menu';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Views } from '../../components/views';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { Dates } from './dates';
import type { Report } from './model';
import { useGo } from './query';
import { address, covered, parseFilter, parseRange, toQuery, YOUTUBE } from './range';

type Options = Report['options'];
/** Brands listed before the rest are asked for. */
const FEW = 5;
const words = new Intl.ListFormat('en-US');

/** The platforms besides YouTube, when both are connected. Their numbers can't be added to YouTube's, so each side has its own page. */
const othersOf = ({ platforms }: Options) => {
  const others = platforms.filter(key => key !== YOUTUBE);
  return others.length < platforms.length ? others : [];
};

/** Switches between YouTube's numbers and the other platforms'. */
export function Sides({ options }: { options: Options }) {
  const params = useSearchParams();
  const others = othersOf(options);
  if (!others.length) return null;
  return <Views label="Platforms" value={covered(options.platforms, params.getAll('platform'))[0] === YOUTUBE ? YOUTUBE : 'others'} items={[
    { key: YOUTUBE, label: platform(YOUTUBE).name, href: address(params, { platform: YOUTUBE }) },
    { key: 'others', label: words.format(others.map(key => platform(key).name)), href: address(params, { platform: others }) },
  ]} />;
}

function useFilters(options: Options) {
  const [query, go, pending] = useGo();
  const wanted = parseFilter(toQuery(query));
  const flip = (list: string[], id: string) => list.includes(id) ? list.filter(one => one !== id) : [...list, id];
  // The address can name things that are gone.
  const brands = options.brands.filter(b => wanted.brands.includes(b.id)), shown = covered(options.platforms, wanted.platforms);
  // What can be picked on this side, and what is. All of it is the same as nothing picked.
  const side = shown[0] === YOUTUBE ? [YOUTUBE] : options.platforms.filter(key => key !== YOUTUBE);
  const platforms = shown.length < side.length ? shown : [];
  return {
    query, go, pending, brands, side, platforms, count: brands.length + platforms.length,
    clear: () => go({ brand: null, platform: side }),
    toggleBrand: (id: string) => go({ brand: flip(brands.map(b => b.id), id) }),
    togglePlatform: (key: string) => {
      const next = flip(platforms, key);
      go({ platform: next.length ? next : side });
    },
  };
}

/** What the page is narrowed to, each with a way to undo it. */
export function ActiveFilters({ options }: { options: Options }) {
  const { count, pending, brands, platforms, toggleBrand, togglePlatform } = useFilters(options);
  if (!count) return null;
  const chip = (id: string, mark: ReactNode, name: string, remove: () => void) => (
    <li key={id} className="flex h-7 min-w-0 items-center gap-1.5 rounded-md bg-muted pl-2.5 text-sm font-medium">
      {mark}<span className="truncate">{name}</span>
      <Button variant="ghost" size="icon-sm" aria-label={`Remove filter ${name}`} onClick={remove} className="text-muted-foreground"><X className="size-3.5" /></Button>
    </li>
  );
  return <ul aria-label="Filters" className={cn('flex flex-wrap gap-2 transition-opacity print:hidden', pending && 'opacity-60')}>
    {platforms.map(key => chip(key, <PlatformIcon identifier={key} size={16} />, platform(key).name, () => togglePlatform(key)))}
    {brands.map(b => chip(b.id, <Dot color={b.color} />, b.name, () => toggleBrand(b.id)))}
  </ul>;
}

export function FilterMenu({ options, today, days, shown }: { options: Options; today: string; days: number; shown: number }) {
  const filters = useFilters(options);
  return <FilterFrame count={filters.count} busy={filters.pending} clear={filters.clear} done={`Show ${shown} ${shown === 1 ? 'brand' : 'brands'}`}>
    <Choices options={options} today={today} days={days} filters={filters} />
  </FilterFrame>;
}

/** Each kind of filter shows once there is something to choose between. */
function Choices({ options, today, days, filters }: { options: Options; today: string; days: number; filters: ReturnType<typeof useFilters> }) {
  const [every, setEvery] = useState(false);
  const { query, go, brands, side, platforms, toggleBrand, togglePlatform } = filters;
  // One left over isn't worth a button.
  const folded = !every && options.brands.length > FEW + 1;
  const listed = folded ? options.brands.filter((b, i) => i < FEW || brands.includes(b)) : options.brands;
  const row = (id: string, checked: boolean, toggle: () => void, children: ReactNode) => <li key={id}>
    <label className="flex h-(--row) cursor-pointer items-center gap-2.5">
      <Checkbox checked={checked} onCheckedChange={toggle} />{children}
    </label>
  </li>;
  const heading = 'mb-1 text-xs text-muted-foreground';
  return <div className="flex flex-col gap-3.5">
    <Dates range={parseRange(toQuery(query), today, days)} today={today} days={days} go={go} />
    {side.length > 1 && <section aria-labelledby="filter-platform">
      <h3 id="filter-platform" className={heading}>Platform</h3>
      <div className="flex gap-2">
        {side.map(key => <Button key={key} variant="outline" aria-pressed={platforms.includes(key)} onClick={() => togglePlatform(key)}
          className="h-(--row) min-w-0 flex-1 px-1 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
          <PlatformIcon identifier={key} size={16} />{platform(key).name}
        </Button>)}
      </div>
    </section>}
    {options.brands.length > 1 && <section aria-labelledby="filter-brand">
      <h3 id="filter-brand" className={heading}>Brand</h3>
      <ul>{listed.map(b => row(b.id, brands.includes(b), () => toggleBrand(b.id), <><Dot color={b.color} /><span className="truncate">{b.name}</span></>))}</ul>
      {listed.length < options.brands.length && <Button variant="link" onClick={() => setEvery(true)} className="ml-6.5 px-0">Show {options.brands.length - listed.length} more</Button>}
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
