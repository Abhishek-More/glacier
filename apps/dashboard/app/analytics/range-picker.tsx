'use client';

import { CalendarDays, Check, ChevronDown, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { cn } from '../../lib/utils';
import { useGo } from './query';
import { COMPARISONS, MAX_DAYS, presets, shift, span, type Range } from './range';

export function RangePicker({ range, today }: { range: Range; today: string }) {
  const [open, setOpen] = useState(false);
  const [go, pending] = useGo();
  function apply(change: Record<string, string | null>) {
    setOpen(false);
    go(change);
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button variant="outline" aria-busy={pending} />}>
      {pending ? <LoaderCircle className="animate-spin" /> : <CalendarDays />}{range.label}<ChevronDown className="text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label="Date range" className="max-h-(--available-height) w-84 gap-0 overflow-y-auto rounded-xl p-2">
      <ul>
        {presets(today).map(p => {
          const active = p.key === range.key;
          return <li key={p.key}>
            <button type="button" aria-pressed={active} onClick={() => apply({ range: p.key, from: null, to: null })}
              className={cn('flex h-9 w-full items-center justify-between rounded-md px-2.5 font-medium whitespace-nowrap outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50', active && 'bg-tint text-primary hover:bg-tint')}>
              {p.label}{active ? <Check size={16} aria-hidden /> : <span className="text-[13px] font-normal text-muted-foreground">{span(p)}</span>}
            </button>
          </li>;
        })}
      </ul>
      {/* Remounted with the popover, so Cancel and reopening start from the applied range. */}
      <Custom range={range} today={today} onApply={apply} onCancel={() => setOpen(false)} />
    </PopoverContent>
  </Popover>;
}

function Custom({ range, today, onApply, onCancel }: {
  range: Range; today: string; onApply: (change: Record<string, string | null>) => void; onCancel: () => void;
}) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [compare, setCompare] = useState<string>(range.compare?.key ?? '0');
  const [start, setStart] = useState(range.compare?.from ?? shift(range.from, -1));
  const earliest = shift(today, 1 - MAX_DAYS);
  const field = 'flex-col items-stretch gap-1.5 text-xs text-muted-foreground';
  return <form className="mt-2 flex flex-col gap-3 border-t px-2.5 pt-3 pb-1.5" onSubmit={event => {
    event.preventDefault();
    const kept = from === range.from && to === range.to && range.key !== 'custom';
    onApply({ range: kept ? range.key : null, from: kept ? null : from, to: kept ? null : to,
      compare: compare === 'previous' ? null : compare === 'custom' ? start : compare });
  }}>
    <p className="font-semibold">Custom range</p>
    <div className="grid grid-cols-2 gap-2">
      <Label className={field}>From
        <Input type="date" required min={earliest} max={to || today} value={from} onChange={e => setFrom(e.target.value)} className="text-foreground" />
      </Label>
      <Label className={field}>To
        <Input type="date" required min={from || earliest} max={today} value={to} onChange={e => setTo(e.target.value)} className="text-foreground" />
      </Label>
    </div>
    <Label className={field}>Compare with
      <NativeSelect value={compare} onChange={e => setCompare(e.target.value)} className="w-full text-foreground">
        {Object.entries(COMPARISONS).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
        <NativeSelectOption value="0">Nothing</NativeSelectOption>
      </NativeSelect>
    </Label>
    {compare === 'custom' && <Label className={field}>The same number of days from
      <Input type="date" required max={from ? shift(from, -1) : today} value={start} onChange={e => setStart(e.target.value)} className="text-foreground" />
    </Label>}
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button type="submit">Apply</Button>
    </div>
  </form>;
}
