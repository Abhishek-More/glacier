'use client';

import { Check, ListFilter, Search } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useId, useOptimistic, useState, useTransition, type ReactNode } from 'react';
import { useIsMobile } from '../hooks/use-mobile';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from './ui/dropdown-menu';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from './ui/popover';
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from './ui/sheet';

type Option = { value: string; label: string; href: string };
type Group = { label: string; value: string; options: (Option & { icon?: ReactNode; count?: number })[] };
/** Options a group shows before it gets a search box. */
const MANY = 8;

/** The filter button and what it opens: a popover, or a sheet from the bottom on phones. Rows inside are `--row` high. */
export function FilterFrame({ count, busy = false, clear, done = 'Done', children }: { count: number; busy?: boolean; clear?: () => void; done?: string; children: ReactNode }) {
  const mobile = useIsMobile();
  const [open, setOpen] = useState(false);
  const trigger = <Button variant="ghost" aria-label={count ? `Filters, ${count} on` : 'Filters'} aria-busy={busy}
    className={cn(count ? 'bg-muted text-foreground' : 'text-muted-foreground', busy && 'opacity-60')} />;
  const face = <><ListFilter />Filter{count > 0 && <span className="tabular-nums">{count}</span>}</>;
  const reset = clear && count > 0 && <Button variant="link" size="sm" onClick={clear} className="px-0">Clear all</Button>;
  if (mobile) return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger render={trigger}>{face}</SheetTrigger>
    <SheetContent side="bottom" showCloseButton={false} className="max-h-[88svh] gap-0 rounded-t-xl">
      <div className="flex h-14 shrink-0 items-center justify-between px-4"><SheetTitle className="font-semibold">Filters</SheetTitle>{reset}</div>
      <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-4 [--row:2.5rem]">{children}</div>
      <div className="border-t p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <Button size="lg" className="h-11 w-full" onClick={() => setOpen(false)}>{done}</Button>
      </div>
    </SheetContent>
  </Sheet>;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={trigger}>{face}</PopoverTrigger>
    <PopoverContent align="end" className="max-h-(--available-height) w-85 gap-2 overflow-y-auto px-4 pt-3 pb-4 [--row:2rem]">
      <div className="flex h-7 shrink-0 items-center justify-between"><PopoverTitle className="font-semibold">Filters</PopoverTitle>{reset}</div>
      {children}
    </PopoverContent>
  </Popover>;
}

/** Filters whose options are links. `value: ''` is a group's unfiltered choice, `clear` the address without any of them. */
export function FilterMenu({ groups, clear }: { groups: Group[]; clear: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current = Object.fromEntries(groups.map(g => [g.label, g.value]));
  const [shown, show] = useOptimistic(current);
  const go = (href: string, values: Record<string, string>) => start(() => {
    show(values);
    router.push(href, { scroll: false });
  });
  return <FilterFrame count={Object.values(shown).filter(Boolean).length} busy={pending}
    clear={() => go(clear, Object.fromEntries(groups.map(g => [g.label, ''])))}>
    <div className="flex flex-col gap-3.5">
      {groups.map(group => <Choices key={group.label} group={group} value={shown[group.label]}
        pick={option => go(option.href, { ...current, [group.label]: option.value })} />)}
    </div>
  </FilterFrame>;
}

function Choices({ group: { label, options }, value, pick }: { group: Group; value: string; pick: (option: Option) => void }) {
  const id = useId();
  const [search, setSearch] = useState('');
  const many = options.length > MANY;
  const text = search.trim().toLowerCase();
  const found = options.filter(o => o.label.toLowerCase().includes(text));
  return <section aria-labelledby={id}>
    <h3 id={id} className="mb-1 text-xs text-muted-foreground">{label}</h3>
    {many && <div className="relative mb-1.5">
      <Search size={16} aria-hidden className="absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
      <Input type="search" aria-label={`Find in ${label}`} placeholder="Find" value={search} onChange={e => setSearch(e.target.value)} className="h-(--row) pl-8.5" />
    </div>}
    <ul className={cn('-mx-2', many && 'max-h-[calc(var(--row)*6.5)] overflow-y-auto')}>
      {found.map(option => <li key={option.value}>
        <Link href={option.href} prefetch={false} aria-current={option.value === value ? 'true' : undefined}
          onNavigate={event => {
            event.preventDefault();
            // Its address can also reset other filters.
            if (option.value !== value) pick(option);
          }}
          className="flex h-(--row) items-center gap-2 rounded-md px-2 text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset aria-current:bg-muted aria-current:text-foreground">
          {option.icon}<span className="truncate">{option.label}</span>
          {option.count != null && <span className="text-xs text-muted-foreground tabular-nums">{option.count}</span>}
          {option.value === value && <Check aria-hidden className="ml-auto size-4 shrink-0" />}
        </Link>
      </li>)}
    </ul>
    {!found.length && <p className="text-muted-foreground">Nothing matches.</p>}
  </section>;
}

/** A menu whose options are links: picking one navigates to its href. Shows the choice at once, dimmed until the page catches up. */
export function LinkMenu({ label, icon, value, options, variant = 'ghost' }: { label: string; icon?: ReactNode; value: string; options: Option[]; variant?: 'ghost' | 'outline' }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [shown, show] = useOptimistic(value);
  // The address can ask for an option that doesn't exist.
  const chosen = options.find(o => o.value === shown) ?? options[0]!;
  const go = (next: string) => start(() => {
    show(next);
    router.push(options.find(o => o.value === next)!.href);
  });
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button variant={variant} aria-label={`${label}: ${chosen.label}`} aria-busy={pending}
      className={cn('max-w-full min-w-0 shrink', variant === 'ghost' && 'text-muted-foreground', pending && 'opacity-60')} />}>
      {icon}<span className="truncate">{chosen.label}</span>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-auto max-w-[min(24rem,var(--available-width))]">
      <DropdownMenuRadioGroup aria-label={label} value={chosen.value} onValueChange={go}>
        {options.map(o => <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick className="max-md:min-h-10"><span className="truncate">{o.label}</span></DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}
