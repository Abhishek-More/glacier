import { ChevronDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { Status } from '../../../components/bits';
import { PlatformIcon } from '../../../components/platform-icon';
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
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const ids = new Set(selected.map(d => d.id));
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);

  if (!channels.length) return <p className="text-muted-foreground">No matching channels. <Link href="/channels" className="text-accent">Connect a channel</Link> or change the brand.</p>;
  return <div ref={root} className="relative">
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h2 className="font-[570]">Publish to</h2>
      <span aria-live="polite" className="text-sm text-muted-foreground">{ids.size} of {channels.length} selected</span>
    </div>
    <div className={cn('relative flex min-h-[54px] items-center gap-2 rounded-[10px] border bg-white px-2.5', open && 'border-accent ring-1 ring-accent')}>
      {!ids.size && <span className="pl-1 text-muted-foreground">Choose channels</span>}
      {selected.slice(0, 2).map((d, i) => {
        const name = `${platform(d.identifier).name} ${account(d)}`;
        return <button key={d.id} aria-label={`Remove ${name}`} title={name} onClick={() => onChange([...ids].filter(id => id !== d.id))}
          className={cn('relative z-10 flex h-[34px] min-w-0 cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-2 text-sm font-medium hover:bg-accent-soft', i && 'hidden sm:flex')}>
          <PlatformIcon identifier={d.identifier} size={20} /><span className="max-w-[150px] truncate">{account(d)}</span><X size={15} className="shrink-0 text-muted-foreground" />
        </button>;
      })}
      {ids.size > 1 && <span className="shrink-0 rounded-lg bg-accent-soft px-2.5 py-1.5 text-sm font-medium text-accent sm:hidden">+{ids.size - 1}</span>}
      {ids.size > 2 && <span className="hidden shrink-0 rounded-lg bg-accent-soft px-2.5 py-1.5 text-sm font-medium text-accent sm:block">+{ids.size - 2}</span>}
      <button ref={trigger} aria-expanded={open} aria-label={open ? 'Done choosing channels' : 'Edit channels'} onClick={() => setOpen(!open)}
        className="ml-auto flex shrink-0 cursor-pointer items-center gap-2 px-1 text-sm font-[570] text-accent after:absolute after:inset-0">
        <span className="hidden sm:inline">{open ? 'Done' : ids.size ? 'Edit channels' : 'Select'}</span><ChevronDown size={17} className={open ? 'rotate-180' : ''} />
      </button>
    </div>
    {open && <Options channels={channels} posted={posted} ids={ids} onChange={onChange} />}
  </div>;
}

function Options({ channels, posted, ids, onChange }: Omit<Props, 'selected'> & { ids: Set<string> }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(0);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => { menu.current?.scrollIntoView({ block: 'nearest' }); }, []);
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
  const link = 'cursor-pointer font-[570] text-accent disabled:cursor-default disabled:text-muted-foreground';
  return <div ref={menu} role="group" aria-label="Choose channels" className="absolute inset-x-0 top-full z-30 mt-2 max-h-[70dvh] scroll-mb-20 overflow-y-auto rounded-xl border bg-white p-2 text-sm shadow-[0_12px_32px_#1426441c,0_2px_6px_#1426440d]">
    <div className="flex gap-2 p-1.5">
      <label className="relative min-w-0 flex-1"><Search size={18} className="absolute top-3 left-3 text-muted-foreground" />
        <input autoFocus type="search" aria-label="Search channels or handles" placeholder="Search channels or handles" value={query} onChange={e => { setQuery(e.target.value); setPage(0); }} className="field h-10 pl-10" />
      </label>
      <select aria-label="Filter channels" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }} className="field h-10 w-auto max-w-[45%]">
        <option value="">All platforms</option>
        {[...new Set(channels.map(d => platform(d.identifier).key))].map(key => <option key={key} value={key}>{platform(key).name}</option>)}
        <option value="selected">Selected only</option>
      </select>
    </div>
    <div className="flex min-h-[42px] flex-wrap items-center justify-between gap-2 px-2 sm:px-3">
      <button className={link} disabled={!available.length || overflow} onClick={() => onChange([...ids, ...available.map(d => d.id)])}>
        {term || filter ? 'Select results' : 'Select all'} ({matches.length})
      </button>
      <button className={link} disabled={!ids.size} onClick={() => onChange([])}>Clear selection</button>
    </div>
    {(overflow || ids.size === MAX_CHANNELS) && <p role="status" className="px-3 pb-2 text-[13px] text-muted-foreground">Select up to {MAX_CHANNELS} channels per post. Filter to narrow the list.</p>}
    {!matches.length && <p className="p-6 text-center text-muted-foreground">No matching channels</p>}
    {matches.slice(start, start + size).map(d => {
      const checked = ids.has(d.id);
      const sent = posted.includes(d.id);
      const disabled = sent || d.disabled || (!checked && ids.size >= MAX_CHANNELS);
      const provider = platform(d.identifier).name;
      return <label key={d.id} className={cn('flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-muted sm:gap-3 sm:px-3', checked && 'bg-accent-soft/60', disabled && 'cursor-not-allowed opacity-65')}>
        <PlatformIcon identifier={d.identifier} size={20} />
        <span className="sr-only shrink-0 font-medium sm:not-sr-only sm:w-28">{provider}</span>
        <span className="min-w-0 flex-1 truncate" title={`${d.name} · ${account(d)}`}>{account(d)}</span>
        {sent ? <Status tone="success">Already posted</Status> : d.disabled ? <Status tone="neutral">Disabled</Status> : d.reconnect && <Status tone="warning">Reconnect</Status>}
        <input type="checkbox" className="size-[18px] shrink-0 accent-accent" disabled={disabled} checked={checked}
          onChange={() => onChange(checked ? [...ids].filter(id => id !== d.id) : [...ids, d.id])} />
      </label>;
    })}
    {matches.length > size && <div className="flex items-center gap-2 border-t px-3 pt-2">
      <span className="mr-auto text-muted-foreground" aria-live="polite">{start + 1}–{Math.min(start + size, matches.length)} of {matches.length}</span>
      <button aria-label="Previous channels" disabled={!start} className="btn min-h-8 px-2" onClick={() => setPage(start / size - 1)}><ChevronLeft size={16} /></button>
      <button aria-label="Next channels" disabled={start + size >= matches.length} className="btn min-h-8 px-2" onClick={() => setPage(start / size + 1)}><ChevronRight size={16} /></button>
    </div>}
  </div>;
}
