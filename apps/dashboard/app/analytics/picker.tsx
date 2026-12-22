'use client';

import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useState } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Account } from './model';

type Option = Pick<Account, 'id' | 'name' | 'identifier' | 'profile'>;
type Props = { accounts: Option[]; value: string[]; onApply: (ids: string[]) => void };

const handle = (a: Option) => (a.profile ? `@${a.profile.replace(/^@/, '')}` : a.name);
const SIZE = 6;

export function Picker({ accounts, value, onApply }: Props) {
  const [open, setOpen] = useState(false);
  const one = value.length === 1 ? accounts.find(a => a.id === value[0]) : null;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger disabled={!accounts.length} render={<Button variant="outline" className="min-w-0" />}>
      <span className="sr-only">Channels: </span>
      {one && <PlatformIcon identifier={one.identifier} size={18} />}
      <span className="max-w-[124px] truncate md:max-w-[165px]">{one ? handle(one) : value.length ? `${value.length} channels` : 'All channels'}</span>
      <ChevronDown className={cn('text-muted-foreground', open && 'rotate-180')} />
    </PopoverTrigger>
    {/* The popup unmounts on close, so each open starts from the applied selection. */}
    <PopoverContent align="end" aria-label="Choose channels" className="max-h-[70dvh] w-[min(450px,calc(100vw-2.5rem))] gap-0 overflow-y-auto p-2">
      <Menu accounts={accounts} value={value} onApply={ids => { onApply(ids); setOpen(false); }} />
    </PopoverContent>
  </Popover>;
}

function Menu({ accounts, value, onApply }: Props) {
  const [ids, setIds] = useState(value);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const term = query.trim().toLowerCase();
  const matches = accounts.filter(a => {
    const { name } = platform(a.identifier);
    return !term || `${name} ${a.name} ${handle(a)}`.toLowerCase().includes(term);
  });
  const start = Math.min(page, Math.max(0, Math.ceil(matches.length / SIZE) - 1)) * SIZE;
  return <>
    <div className="flex gap-2 p-1.5">
      <div className="relative min-w-0 flex-1">
        <Search size={16} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Search channels or handles" placeholder="Search" value={query}
          onChange={e => { setQuery(e.target.value); setPage(0); }} className="pl-8" />
      </div>
    </div>
    <div className="flex min-h-[42px] items-center justify-between gap-2 px-1.5">
      <Button variant="link" size="sm" disabled={!ids.length} onClick={() => setIds([])}>All channels ({accounts.length})</Button>
      <Button size="sm" onClick={() => onApply(ids)}>Apply</Button>
    </div>
    {!matches.length && <p className="p-6 text-center text-muted-foreground">No matching channels</p>}
    {matches.slice(start, start + SIZE).map(a => {
      const checked = ids.includes(a.id);
      return <label key={a.id} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 hover:bg-muted', checked && 'bg-primary/5 hover:bg-primary/10')}>
        <PlatformIcon identifier={a.identifier} size={20} />
        <span className="sr-only shrink-0 font-[550] sm:not-sr-only sm:w-28">{platform(a.identifier).name}</span>
        <span className="min-w-0 flex-1 truncate" title={`${a.name} · ${handle(a)}`}>{handle(a)}</span>
        <Checkbox checked={checked}
          onCheckedChange={() => setIds(checked ? ids.filter(id => id !== a.id) : [...ids, a.id])} />
      </label>;
    })}
    <div className="mt-1 flex min-h-12 items-center gap-2 border-t px-3 pt-1">
      <span className="mr-auto text-muted-foreground" aria-live="polite">
        {matches.length ? `${start + 1}–${Math.min(start + SIZE, matches.length)} of ${matches.length}` : '0 channels'}
      </span>
      <Button variant="outline" size="icon-sm" aria-label="Previous channels" disabled={!start} onClick={() => setPage(start / SIZE - 1)}><ChevronLeft /></Button>
      <Button variant="outline" size="icon-sm" aria-label="Next channels" disabled={start + SIZE >= matches.length} onClick={() => setPage(start / SIZE + 1)}><ChevronRight /></Button>
    </div>
  </>;
}
