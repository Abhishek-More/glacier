import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useRef, useState } from 'react';
import { Status } from '../../../components/bits';
import { PlatformIcon } from '../../../components/platform-icon';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { platform } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { MAX_CHANNELS, type Destination } from './types';

export function account(d: Destination) {
  return d.profile ? `@${d.profile.replace(/^@/, '')}` : d.name;
}

type Props = {
  channels: Destination[]; posted: string[]; selected: Destination[]; onChange: (ids: string[]) => void;
};

export function ChannelPicker({ channels, posted, selected, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const ids = new Set(selected.map(d => d.id));

  if (!channels.length) return <p className="text-muted-foreground">No matching channels. <Link href="/channels" className="text-primary">Connect a channel</Link> or change the brand.</p>;
  return <div><Popover open={open} onOpenChange={setOpen}>
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h2 className="font-[570]">Publish to</h2>
      <span aria-live="polite" className="text-sm text-muted-foreground">{ids.size} of {channels.length} selected</span>
    </div>
    <div ref={box} className={cn('relative flex min-h-[54px] items-center gap-2 rounded-lg border border-input bg-background px-2.5', open && 'border-ring ring-3 ring-ring/50')}>
      {!ids.size && <span className="pl-1 text-muted-foreground">Choose channels</span>}
      {selected.slice(0, 2).map((d, i) => {
        const name = `${platform(d.identifier).name} ${account(d)}`;
        return <Button key={d.id} variant="secondary" aria-label={`Remove ${name}`} title={name} onClick={() => onChange([...ids].filter(id => id !== d.id))}
          className={cn('relative z-10 min-w-0', i && 'hidden sm:inline-flex')}>
          <PlatformIcon identifier={d.identifier} size={20} /><span className="max-w-[150px] truncate">{account(d)}</span><X className="text-muted-foreground" />
        </Button>;
      })}
      {ids.size > 1 && <span className="shrink-0 rounded-lg bg-primary/10 px-2.5 py-1.5 text-sm font-medium text-primary sm:hidden">+{ids.size - 1}</span>}
      {ids.size > 2 && <span className="hidden shrink-0 rounded-lg bg-primary/10 px-2.5 py-1.5 text-sm font-medium text-primary sm:block">+{ids.size - 2}</span>}
      <PopoverTrigger aria-label={open ? 'Done choosing channels' : 'Edit channels'} render={<Button variant="link" className="ml-auto after:absolute after:inset-0" />}>
        <span className="hidden sm:inline">{open ? 'Done' : ids.size ? 'Edit channels' : 'Select'}</span><ChevronDown className={open ? 'rotate-180' : ''} />
      </PopoverTrigger>
    </div>
    <PopoverContent anchor={box} align="start" sideOffset={8} aria-label="Choose channels"
      className="max-h-[min(70dvh,var(--available-height))] w-(--anchor-width) gap-0 overflow-y-auto p-2">
      <Options channels={channels} posted={posted} ids={ids} onChange={onChange} />
    </PopoverContent>
  </Popover></div>;
}

function Options({ channels, posted, ids, onChange }: Omit<Props, 'selected'> & { ids: Set<string> }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const term = query.trim().toLowerCase();
  const matches = channels.filter(d => {
    const { name, key } = platform(d.identifier);
    if (filter === 'selected' ? !ids.has(d.id) : filter && key !== filter) return false;
    return !term || `${name} ${d.name} ${account(d)}`.toLowerCase().includes(term);
  });
  const available = matches.filter(d => !d.disabled && !posted.includes(d.id) && !ids.has(d.id));
  const overflow = available.length + ids.size > MAX_CHANNELS;
  const size = 6;
  const start = Math.min(page, Math.max(0, Math.ceil(matches.length / size) - 1)) * size;
  return <>
    <div className="flex gap-2 p-1.5">
      <label className="relative min-w-0 flex-1"><Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" aria-label="Search channels or handles" placeholder="Search channels or handles" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} className="pl-8" />
      </label>
      <NativeSelect aria-label="Filter channels" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }} className="max-w-[45%]">
        <NativeSelectOption value="">All platforms</NativeSelectOption>
        {[...new Set(channels.map(d => platform(d.identifier).key))].map(key => <NativeSelectOption key={key} value={key}>{platform(key).name}</NativeSelectOption>)}
        <NativeSelectOption value="selected">Selected only</NativeSelectOption>
      </NativeSelect>
    </div>
    <div className="flex min-h-[42px] flex-wrap items-center justify-between gap-2 px-2 sm:px-3">
      <Button variant="link" size="sm" className="px-0" disabled={!available.length || overflow} onClick={() => onChange([...ids, ...available.map(d => d.id)])}>
        {term || filter ? 'Select results' : 'Select all'} ({matches.length})
      </Button>
      <Button variant="link" size="sm" className="px-0" disabled={!ids.size} onClick={() => onChange([])}>Clear selection</Button>
    </div>
    {(overflow || ids.size === MAX_CHANNELS) && <p role="status" className="px-3 pb-2 text-[13px] text-muted-foreground">Select up to {MAX_CHANNELS} channels per post. Filter to narrow the list.</p>}
    {!matches.length && <p className="p-6 text-center text-muted-foreground">No matching channels</p>}
    {matches.slice(start, start + size).map(d => {
      const checked = ids.has(d.id);
      const sent = posted.includes(d.id);
      const disabled = sent || d.disabled || (!checked && ids.size >= MAX_CHANNELS);
      const provider = platform(d.identifier).name;
      return <label key={d.id} className={cn('flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-muted sm:gap-3 sm:px-3', checked && 'bg-primary/5', disabled && 'cursor-not-allowed opacity-65')}>
        <PlatformIcon identifier={d.identifier} size={20} />
        <span className="sr-only shrink-0 font-medium sm:not-sr-only sm:w-28">{provider}</span>
        <span className="min-w-0 flex-1 truncate" title={`${d.name} · ${account(d)}`}>{account(d)}</span>
        {sent ? <Status tone="success">Already posted</Status> : d.disabled ? <Status tone="neutral">Disabled</Status> : d.reconnect && <Status tone="warning">Reconnect</Status>}
        <Checkbox disabled={disabled} checked={checked}
          onCheckedChange={() => onChange(checked ? [...ids].filter(id => id !== d.id) : [...ids, d.id])} />
      </label>;
    })}
    {matches.length > size && <div className="flex items-center gap-2 border-t px-3 pt-2">
      <span className="mr-auto text-muted-foreground" aria-live="polite">{start + 1}–{Math.min(start + size, matches.length)} of {matches.length}</span>
      <Button variant="outline" size="icon-sm" aria-label="Previous channels" disabled={!start} onClick={() => setPage(start / size - 1)}><ChevronLeft /></Button>
      <Button variant="outline" size="icon-sm" aria-label="Next channels" disabled={start + size >= matches.length} onClick={() => setPage(start / size + 1)}><ChevronRight /></Button>
    </div>}
  </>;
}
