import { CalendarDays, ChevronDown, CircleDashed, FileSpreadsheet, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { BrandMark, Message } from '../../../components/bits';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { clockTime, count, zoneLabel } from '../../../lib/format';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import { BulkBar } from './bulk';
import type { LeftOut, Line } from './files';
import { byBrand, toBrand, type Composed, type Known, type Plan, type Problem, type Row } from './plan';
import { VideoRow } from './row';
import type { Change } from './uploads';
import { dateLabel } from './when';

/** 'Mon, Jan 4' for a calendar day. */
const dayName = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

/** Several videos at once, by brand. `children` go above them. */
export function VideoList({ rows, composed, problems, at, free, known, tags, plan, today, zone, home, now, progress, writing, sending, selected, onSelect, onPlan, onChange, onChosen, onTimes, onWrite, onOpen, onRemove, onRetry, onFiles, onFolder, waiting, onDismiss, children }: {
  rows: Row[]; composed: (row: Row) => Composed; problems: Map<string, Problem[]>; at: Map<string, number>; free: (id: string) => number[];
  known: Known; tags: Tag[]; plan: Plan; today: string; zone: string; home: string; now: number;
  progress: Record<string, number>; writing: Set<string>; sending: Set<string> | null;
  selected: Set<string>; onSelect: (update: (selected: Set<string>) => Set<string>) => void;
  onPlan: (plan: Plan) => void; onChange: Change;
  /** Changes every selected video. */
  onChosen: (patch: (row: Row) => Partial<Row>) => void;
  onTimes: (first: number, all: boolean) => void;
  /** Missing without an OpenAI key. */
  onWrite?: (rows: Row[]) => void;
  onOpen: (id: string) => void; onRemove: (ids: string[]) => void; onRetry: (ids: string[]) => void; onFiles: () => void; onFolder: () => void;
  waiting: Line[]; onDismiss: () => void; children?: React.ReactNode;
}) {
  const [only, setOnly] = useState('');
  const { brands, destinations } = known;
  const groups = byBrand(rows, brands);
  const shown = groups.some(g => g.id === only) && only ? groups.filter(g => g.id === only) : groups;
  const visible = shown.flatMap(g => g.rows), chosen = visible.filter(row => selected.has(row.id));
  const lost = rows.filter(row => !row.brandKey).length;
  const last = Math.max(0, ...at.values());
  const check = (ids: string[], on: boolean) => onSelect(all => new Set(on ? [...all, ...ids] : [...all].filter(id => !ids.includes(id))));
  const [toggle] = useState(() => (id: string) => onSelect(all => all.has(id) ? new Set([...all].filter(other => other !== id)) : new Set([...all, id])));
  const [remove] = useState(() => (id: string) => onRemove([id]));
  const timing = <Timing plan={plan} today={today} onChange={onPlan} />;

  return <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
    <div className="sticky top-0 z-20 flex min-h-11 flex-wrap items-center gap-x-3.5 gap-y-1.5 border-b bg-background px-4 py-1.5 @3xl/main:pr-3 @3xl/main:pl-5">
      <h2 className="text-base font-semibold whitespace-nowrap">{count(rows.length, 'video')}</h2>
      {last > 0 && <span className="whitespace-nowrap text-muted-foreground max-sm:hidden">Out by {dateLabel(last, zone)}</span>}
      {lost > 0 && <span className="flex items-center gap-1.5 whitespace-nowrap text-warning"><CircleDashed size={14} aria-hidden />{lost} {lost === 1 ? 'needs' : 'need'} a brand</span>}
      <div className="ml-auto flex items-center gap-2">
        {groups.length > 2 && <NativeSelect aria-label="Show" className="max-w-40 @max-4xl/main:hidden" value={shown === groups ? '' : only} onChange={e => setOnly(e.target.value)}>
          <NativeSelectOption value="">All brands</NativeSelectOption>
          {groups.map(g => g.id && <NativeSelectOption key={g.id} value={g.id}>{g.name}</NativeSelectOption>)}
        </NativeSelect>}
        <div className="hidden items-center gap-2 @5xl/main:flex">{timing}</div>
        <Popover>
          <PopoverTrigger render={<Button variant="outline" className="@5xl/main:hidden" />}><CalendarDays />Times</PopoverTrigger>
          <PopoverContent align="end" aria-label="When to post" className="items-start">{timing}<p className="text-muted-foreground">{zoneLabel(zone)}</p></PopoverContent>
        </Popover>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" aria-label="Add more" />}><Plus /><span className="max-sm:hidden">Add more</span></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={onFiles}>Choose files</DropdownMenuItem>
            <DropdownMenuItem onClick={onFolder}>Choose a folder</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
    <div className="flex flex-col gap-2 px-4 py-3 empty:hidden @3xl/main:px-5">{children}</div>

    <div className={cn(chosen.length > 0 && '@3xl/main:pb-20')}>
      {shown.map(({ id, name, brand, rows: own }) => <section key={id} aria-label={name}>
        <div className="flex h-10 items-center gap-2.5 border-b bg-card px-4 @3xl/main:h-9 @3xl/main:gap-0 @3xl/main:px-5">
          <span className="hidden w-8 @3xl/main:block">
            <Checkbox aria-label={`Select all in ${name}`} checked={own.every(row => selected.has(row.id))} onCheckedChange={on => check(own.map(row => row.id), on)} />
          </span>
          {brand ? <BrandMark brand={brand} /> : <CircleDashed size={16} className={cn('mx-0.5 shrink-0', id ? 'text-muted-foreground' : 'text-warning')} aria-hidden />}
          <h3 className="truncate font-medium @3xl/main:ml-2.5">{name}</h3>
          <span className="whitespace-nowrap text-muted-foreground max-@3xl/main:ml-auto max-@3xl/main:text-xs @3xl/main:ml-2.5">{id ? count(own.length, 'video') : 'Not in a brand’s folder'}</span>
        </div>
        <ul>{own.map(row => <VideoRow key={row.id} row={row} composed={composed(row)} at={at.get(row.id)} free={free}
          // A missing brand is said by its own field.
          problem={problems.get(row.id)?.find(p => !(p.field === 'brand' && p.missing) && !(p.field === 'video' && row.uploadError))?.text} progress={progress[row.id]}
          brands={brands} destinations={destinations} tags={tags} zone={zone} home={home} now={now} checked={selected.has(row.id)} writing={writing.has(row.id)} locked={!!row.pending || !!sending?.has(row.id)}
          onChange={onChange} onCheck={toggle} onOpen={onOpen} onRemove={remove} onRetry={onRetry} />)}</ul>
      </section>)}
      <Waiting lines={waiting} onDismiss={onDismiss} />
    </div>
    {chosen.length > 0 && !sending && <BulkBar rows={chosen} total={visible.length} first={at.get(chosen[0].id) ?? now + 86_400_000} brands={brands} tags={tags} zone={zone} writing={writing.size > 0}
      onAll={() => check(visible.map(row => row.id), true)} onTime={onTimes} onBrand={id => onChosen(row => toBrand(row, id, destinations))} onWrite={onWrite}
      onTags={(added, removed) => onChosen(row => ({ tags: [...new Set([...row.tags, ...added])].filter(id => !removed.includes(id)) }))}
      onRemove={() => { if (chosen.length === 1 || window.confirm(`Remove ${count(chosen.length, 'video')}?`)) onRemove(chosen.map(row => row.id)); }} onClear={() => onSelect(() => new Set())} />}
  </div>;
}

/** Rows of a sheet whose video isn't here. */
export function Waiting({ lines, onDismiss }: { lines: Line[]; onDismiss: () => void }) {
  if (!lines.length) return null;
  return <section aria-label="Waiting for a file">
    <div className="flex h-11 items-center gap-2.5 border-b px-4 md:px-5">
      <FileSpreadsheet size={16} className="shrink-0 text-muted-foreground" aria-hidden />
      <h3 className="font-medium whitespace-nowrap">Waiting for a file</h3>
      <span className="truncate text-muted-foreground max-sm:hidden">In your sheet, but the video isn’t here yet</span>
      <Button variant="ghost" className="ml-auto" onClick={onDismiss}>Dismiss</Button>
    </div>
    <ul>{lines.map(line => <li key={line.id} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-0.5 border-b px-4 py-2 md:px-5">
      <span className="font-medium wrap-anywhere">{line.file}</span>
      <span className="text-muted-foreground">{[line.title, line.brand, line.time].filter(Boolean).join(', ')}</span>
    </li>)}</ul>
  </section>;
}

/** When videos nobody picked a time for go out. */
function Timing({ plan, today, onChange }: { plan: Plan; today: string; onChange: (plan: Plan) => void }) {
  return <>
    <span className="text-muted-foreground">Post at</span>
    <NativeSelect aria-label="Post at" className="max-w-full" value={plan.daily === null ? 'usual' : 'daily'} onChange={e => onChange({ ...plan, daily: e.target.value === 'daily' ? '09:00' : null })}>
      <NativeSelectOption value="usual">Each brand’s usual times</NativeSelectOption>
      <NativeSelectOption value="daily">The same time every day</NativeSelectOption>
    </NativeSelect>
    {plan.daily !== null && <Input type="time" aria-label={`Time, now ${clockTime(plan.daily)}`} className="w-fit" value={plan.daily} onChange={e => { if (e.target.value) onChange({ ...plan, daily: e.target.value }); }} />}
    <span className="text-muted-foreground">starting</span>
    {/* The real field lies invisibly over the day it holds. */}
    <label className="relative flex h-(--control) items-center gap-2 rounded-md border border-input px-2.5 whitespace-nowrap has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:bg-input/30">
      {plan.from === today ? 'Today' : dayName(plan.from)}<ChevronDown size={14} className="text-muted-foreground" aria-hidden />
      <input type="date" aria-label="Starting" min={today} value={plan.from} className="absolute inset-0 w-full cursor-pointer opacity-0" onClick={e => e.currentTarget.showPicker?.()}
        onChange={e => { if (e.target.value) onChange({ ...plan, from: e.target.value }); }} />
    </label>
  </>;
}

export const Notice = ({ children }: { children: React.ReactNode }) => <div className="flex min-h-11 items-center gap-3 rounded-lg bg-muted py-1.5 pr-1.5 pl-4">{children}</div>;

/** What came of adding files or sending them. */
export function Notices({ leftOut, problem, onClose }: { leftOut: LeftOut[]; problem: string; onClose: () => void }) {
  return <>
    {problem && <Message boxed className="flex items-start gap-3 py-2 pr-2">
      <p className="flex-1 py-1">{problem}</p>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onClose}><X /></Button>
    </Message>}
    {leftOut.length > 0 && <div role="status" className="flex items-start gap-3 rounded-lg bg-warning/10 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <p className="font-medium">{count(leftOut.length, 'file')} {leftOut.length === 1 ? 'was' : 'were'} left out</p>
        {[...Map.groupBy(leftOut, item => item.why)].map(([why, items]) => <p key={why} className="wrap-anywhere text-muted-foreground"><span className="text-foreground">{why}:</span> {items.map(item => item.name).join(', ')}</p>)}
      </div>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onClose}><X /></Button>
    </div>}
  </>;
}
