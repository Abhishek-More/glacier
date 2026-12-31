'use client';

import { useState } from 'react';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { COMPARISONS, MAX_DAYS, presets, shift, type Change, type Range } from './range';

type Go = (change: Change) => void;

export function Dates({ range, today, days, go }: { range: Range; today: string; /** How far back the plan goes. */ days: number; go: Go }) {
  // Picking "custom" only opens its fields. Nothing changes until they are applied.
  const [opened, setOpened] = useState({ range: false, compare: false });
  const custom = { range: opened.range || range.key === 'custom', compare: opened.compare || range.compare?.key === 'custom' };
  const select = (label: string, value: string, options: [string, string][], pick: (value: string) => void) => <div className="relative">
    <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-muted-foreground">{label}</span>
    <NativeSelect aria-label={label} value={value} onChange={e => pick(e.target.value)} className="w-full [&_select]:h-(--row) [&_select]:pl-28 [&_select]:font-medium [&_select]:[text-align-last:right]">
      {options.map(([key, name]) => <NativeSelectOption key={key} value={key}>{name}</NativeSelectOption>)}
    </NativeSelect>
  </div>;
  return <section aria-labelledby="filter-dates">
    <h3 id="filter-dates" className="mb-1 text-xs text-muted-foreground">Dates</h3>
    <div className="grid gap-2">
      {select('Show', custom.range ? 'custom' : range.key, [...presets(today, days).map((p): [string, string] => [p.key, p.label]), ['custom', 'Custom dates']], key => {
        setOpened({ ...opened, range: key === 'custom' });
        if (key !== 'custom') go({ range: key, from: null, to: null });
      })}
      {select('Compare with', custom.compare ? 'custom' : range.compare?.key ?? '0', [...Object.entries(COMPARISONS).filter(([key]) => days === MAX_DAYS || key === 'previous'), ['0', 'Nothing']], key => {
        setOpened({ ...opened, compare: key === 'custom' });
        if (key !== 'custom') go({ compare: key === 'previous' ? null : key });
      })}
      {(custom.range || custom.compare) && <Custom key={`${range.from}|${range.to}|${range.compare?.from}`} range={range} today={today} days={days} custom={custom}
        onApply={change => { setOpened({ range: false, compare: false }); go(change); }} />}
    </div>
    {days < MAX_DAYS && <p className="mt-2 text-xs text-muted-foreground">Your plan shows the last {days} days.</p>}
  </section>;
}

function Custom({ range, today, days, custom, onApply }: { range: Range; today: string; days: number; custom: { range: boolean; compare: boolean }; onApply: Go }) {
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [start, setStart] = useState(range.compare?.from ?? shift(range.from, -1));
  const earliest = shift(today, 1 - days);
  const field = 'flex-col items-stretch gap-1.5 text-xs text-muted-foreground';
  return <form className="grid gap-2" onSubmit={event => {
    event.preventDefault();
    onApply({ ...custom.range && { range: null, from, to }, ...custom.compare && { compare: start } });
  }}>
    {custom.range && <div className="grid grid-cols-2 gap-2">
      <Label className={field}>From
        <Input type="date" required min={earliest} max={to || today} value={from} onChange={e => setFrom(e.target.value)} className="text-foreground" />
      </Label>
      <Label className={field}>To
        <Input type="date" required min={from || earliest} max={today} value={to} onChange={e => setTo(e.target.value)} className="text-foreground" />
      </Label>
    </div>}
    {custom.compare && <Label className={field}>Compare with the same number of days from
      <Input type="date" required max={from ? shift(from, -1) : today} value={start} onChange={e => setStart(e.target.value)} className="text-foreground" />
    </Label>}
    <Button type="submit" className="justify-self-end">Apply dates</Button>
  </form>;
}
