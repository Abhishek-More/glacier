'use client';

import { CalendarDays, Check, ChevronDown, LoaderCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { cn } from '../../lib/utils';
import { MAX_DAYS, presets, shift, span, type Range } from './range';

export function RangePicker({ range, today }: { range: Range; today: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  function go(query: Record<string, string>) {
    setOpen(false);
    start(() => router.push(`/analytics?${new URLSearchParams(query)}`));
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button variant="outline" aria-busy={pending} />}>
      {pending ? <LoaderCircle className="animate-spin" /> : <CalendarDays />}{range.label}<ChevronDown className="text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label="Date range" className="w-76 gap-0 rounded-xl p-2">
      <ul>
        {presets(today).map(p => {
          const active = p.key === range.key;
          return <li key={p.key}>
            <button type="button" aria-pressed={active} onClick={() => go({ range: p.key, ...(!range.compare && { compare: '0' }) })}
              className={cn('flex h-9.5 w-full items-center justify-between rounded-md px-2.5 font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50', active && 'bg-tint text-primary hover:bg-tint')}>
              {p.label}{active ? <Check size={16} aria-hidden /> : <span className="text-[13px] font-normal text-muted-foreground">{span(p)}</span>}
            </button>
          </li>;
        })}
      </ul>
      {/* Remounted with the popover, so Cancel and reopening start from the applied range. */}
      <Custom range={range} today={today} onApply={go} onCancel={() => setOpen(false)} />
    </PopoverContent>
  </Popover>;
}

function Custom({ range, today, onApply, onCancel }: {
  range: Range; today: string; onApply: (query: Record<string, string>) => void; onCancel: () => void;
}) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [compare, setCompare] = useState(range.compare);
  const earliest = shift(today, 1 - MAX_DAYS);
  return <form className="mt-2 flex flex-col gap-3 border-t px-2.5 pt-3 pb-1.5" onSubmit={event => {
    event.preventDefault();
    const dates: Record<string, string> = from === range.from && to === range.to && range.key !== 'custom' ? { range: range.key } : { from, to };
    onApply({ ...dates, ...(!compare && { compare: '0' }) });
  }}>
    <p className="font-semibold">Custom range</p>
    <div className="grid grid-cols-2 gap-2">
      <Label className="flex-col items-stretch gap-1.5 text-xs text-muted-foreground">From
        <Input type="date" required min={earliest} max={to || today} value={from} onChange={e => setFrom(e.target.value)} className="text-foreground" />
      </Label>
      <Label className="flex-col items-stretch gap-1.5 text-xs text-muted-foreground">To
        <Input type="date" required min={from || earliest} max={today} value={to} onChange={e => setTo(e.target.value)} className="text-foreground" />
      </Label>
    </div>
    <Label className="text-[13px] font-normal"><Checkbox checked={compare} onCheckedChange={setCompare} />Compare with the previous period</Label>
    <div className="flex justify-end gap-2">
      <Button variant="outline" onClick={onCancel}>Cancel</Button>
      <Button type="submit">Apply</Button>
    </div>
  </form>;
}
