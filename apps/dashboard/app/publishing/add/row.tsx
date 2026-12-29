import { ChevronDown, ChevronRight, CircleDashed, Clapperboard, Ellipsis, LoaderCircle, RotateCw, Trash2, Upload } from 'lucide-react';
import { memo, useState } from 'react';
import { PlatformIcon } from '../../../components/platform-icon';
import { TagName, TagPicker } from '../../../components/tag-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Textarea } from '@/components/ui/textarea';
import { platform, zoneLabel } from '../../../lib/format';
import { wall } from '../../../lib/slots';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import { account } from '../new/channel-picker';
import type { Destination } from '../new/types';
import { parseTime } from './files';
import { captionOf, channelsOf, type Brand, type Row } from './plan';
import type { Change } from './uploads';

export const when = (at: number, zone: string) => {
  const part = (options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString('en-US', { timeZone: zone, ...options });
  return `${part({ weekday: 'short', month: 'short', day: 'numeric' })}, ${part({ hour: 'numeric', minute: '2-digit' })}`;
};

export function Mark({ brand, className }: { brand: Brand; className?: string }) {
  return <span aria-hidden style={{ background: `var(--chart-${brand.color})` }}
    className={cn('grid size-5 shrink-0 place-items-center rounded-md text-xs font-[650] text-white', className)}>{brand.name[0]?.toUpperCase()}</span>;
}

/** The real select lies invisibly over whatever shows the choice. */
function BrandSelect({ value, brands, className, onChange, children }: {
  value: string | null; brands: Brand[]; className?: string; onChange: (id: string) => void; children: React.ReactNode;
}) {
  return <span className={cn('relative flex min-w-0 items-center gap-[7px] rounded-lg has-focus-visible:ring-3 has-focus-visible:ring-ring/50', className)}>
    {children}
    <select aria-label="Brand" value={value ?? ''} onChange={e => onChange(e.target.value)} className="absolute inset-0 w-full cursor-pointer appearance-none opacity-0">
      <option value="" disabled>Choose a brand</option>
      {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
  </span>;
}

function Thumb({ row, progress, className }: { row: Row; progress?: number; className?: string }) {
  return <span className={cn('relative grid shrink-0 place-items-center overflow-hidden bg-muted text-muted-foreground', className)}>
    {row.thumb ? <img src={row.thumb} alt="" className="size-full object-cover" /> : <Clapperboard size={18} aria-hidden />}
    {!row.upload && !row.uploadError && <span className="absolute inset-0 grid place-items-center bg-black/50 text-xs font-semibold text-white tabular-nums">
      {progress === undefined ? <Upload size={15} role="img" aria-label="Waiting to upload" /> : progress === 1 ? <LoaderCircle size={15} role="img" aria-label="Finishing upload" className="animate-spin" />
        : `${Math.round(progress * 100)}%`}
    </span>}
  </span>;
}

/** A date and time in the workspace's zone. `children` go above the buttons. */
export function TimeForm({ at, zone, submit, onPick, children }: {
  at: number; zone: string; submit: string; onPick: (at: number, form: FormData) => void; children?: React.ReactNode;
}) {
  const [error, setError] = useState('');
  const [day, time] = wall(at, zone).slice(0, 16).split(' ');
  return <form className="flex flex-col gap-3" onChange={() => setError('')} onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const picked = parseTime(`${form.get('day')} ${form.get('time')}`, zone);
    if (picked === null) return setError('The clocks skip that time. Choose another one.');
    if (picked < Date.now() + 5 * 60_000) return setError('Pick a time at least 5 minutes from now.');
    onPick(picked, form);
  }}>
    <div className="grid grid-cols-2 gap-2">
      <Input type="date" name="day" aria-label="Date" required defaultValue={day} />
      <Input type="time" name="time" aria-label="Time" required defaultValue={time} />
    </div>
    <p className="text-[13px] text-muted-foreground">{zoneLabel(zone)}</p>
    {children}
    {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
    <Button type="submit">{submit}</Button>
  </form>;
}

function When({ row, at, zone, now, onChange, className }: {
  row: Row; at?: number; zone: string; now: number; onChange: (patch: Partial<Row>) => void; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const byHand = row.at !== null || !!row.notes.time;
  function pick(at: number | null) {
    setOpen(false);
    onChange({ at, notes: { ...row.notes, time: undefined } });
  }
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger className={cn('rounded-md text-left text-[13px] leading-[18px] font-medium outline-none hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50', className)}>
      {at ? when(at, zone) : 'Pick a time'}
      {row.at !== null && <span className="block text-xs font-normal text-muted-foreground">Set by hand</span>}
    </PopoverTrigger>
    <PopoverContent align="start" aria-label="Date and time">
      <TimeForm at={at ?? now + 86_400_000} zone={zone} submit="Set time" onPick={at => pick(at)} />
      {byHand && <Button variant="ghost" onClick={() => pick(null)}>Use the next usual time</Button>}
    </PopoverContent>
  </Popover>;
}

/** One line of the caption until it is clicked. */
function Caption({ text, writing, onChange }: { text: string; writing: boolean; onChange: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (writing) return <p className="shimmer w-fit text-[13px] leading-[18px]">Writing a caption…</p>;
  if (editing) return <Textarea autoFocus aria-label="Caption" value={text} onChange={e => onChange(e.target.value)} onBlur={() => setEditing(false)}
    onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} className="my-1 max-h-60 min-h-16 md:text-[13px]" />;
  return <button type="button" onClick={() => setEditing(true)} aria-label={text ? `Edit caption: ${text}` : undefined}
    className={cn('block max-w-full truncate rounded text-left text-[13px] leading-[18px] outline-none focus-visible:ring-3 focus-visible:ring-ring/50', text ? 'text-muted-foreground hover:text-foreground' : 'font-medium text-primary')}>
    {text || 'Add a caption'}
  </button>;
}

function Problem({ row, problem, onRetry }: { row: Row; problem: string | null; onRetry: () => void }) {
  const bad = row.uploadError || row.failed;
  // An empty brand select says it already.
  const text = bad || (row.brandId || row.notes.brand ? problem : null);
  if (!text) return null;
  return <p className={cn('text-[13px] leading-[18px] wrap-anywhere', bad ? 'text-destructive' : 'text-warning')}>
    {text}
    {row.uploadError && <button type="button" onClick={onRetry} className="ml-1.5 inline-flex items-center gap-1 rounded font-semibold underline underline-offset-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><RotateCw size={12} aria-hidden />Retry</button>}
  </p>;
}

const toggled = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
/** What follows from a video changing brands: another default caption, and other channels. */
export const toBrand = (row: Row, brandId: string): Partial<Row> => ({ brandId, off: brandId === row.brandId ? row.off : [], notes: { ...row.notes, brand: undefined } });

type Props = {
  row: Row; at?: number; problem: string | null; progress?: number; brands: Brand[]; destinations: Destination[]; tags: Tag[]; zone: string; now: number;
  /** AI is writing its caption. */
  writing: boolean;
  /** On its way, or sent without an answer. Changing it now would do nothing. */
  locked: boolean;
  onChange: Change; onRemove: (id: string) => void; onRetry: (ids: string[]) => void;
};

export const VideoRow = memo(function VideoRow({ checked, onCheck, onOpen, ...props }: Props & {
  checked: boolean; onCheck: (id: string) => void; onOpen: (id: string) => void;
}) {
  const { row, at, problem, progress, brands, destinations, tags, zone, now, writing, locked, onChange, onRemove, onRetry } = props;
  const change = (patch: Partial<Row>) => onChange(row.id, patch);
  const brand = brands.find(b => b.id === row.brandId);
  const channels = channelsOf(destinations, row.brandId);
  const chosen = channels.filter(d => !row.off.includes(d.id));
  const issue = <Problem row={row} problem={problem} onRetry={() => onRetry([row.id])} />;
  return <li className={cn('border-b', checked && 'lg:bg-tint/50')}>
    <div className="hidden min-h-20 grid-cols-[36px_minmax(0,440px)_176px_92px_170px_minmax(32px,1fr)] items-center px-6 py-2.5 lg:grid">
      <Checkbox aria-label={`Select ${row.title}`} checked={checked} onCheckedChange={() => onCheck(row.id)} />
      <div inert={locked} className={cn('flex min-w-0 items-center gap-3 pr-5', locked && 'opacity-60')}>
        <Thumb row={row} progress={progress} className="h-[60px] w-[42px] rounded-[7px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <input aria-label="Title" placeholder="Add a title" value={row.title} onChange={e => change({ title: e.target.value })}
            className="-ml-1.5 h-5 w-full truncate rounded bg-transparent px-1.5 text-sm font-semibold outline-none placeholder:font-medium placeholder:text-primary hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50" />
          <Caption text={captionOf(row, brand)} writing={writing} onChange={caption => change({ caption })} />
        </div>
      </div>
      <div inert={locked} className={cn('min-w-0 pr-6', locked && 'opacity-60')}>
        <BrandSelect value={row.brandId} brands={brands} onChange={id => change(toBrand(row, id))}
          className={brand ? 'w-fit max-w-full' : 'h-[34px] justify-between border-[1.5px] border-warning/60 px-[11px] text-warning'}>
          {brand ? <><Mark brand={brand} /><span className="truncate text-[13px] font-medium">{brand.name}</span></>
            : <><span className="text-[13px] font-semibold">Choose a brand</span><ChevronDown size={14} aria-hidden /></>}
        </BrandSelect>
      </div>
      <span className="flex items-center gap-1" role="img" aria-label={chosen.map(d => platform(d.identifier).name).join(', ') || 'No channels'}>
        {/* One icon each, however many accounts. */}
        {[...new Set(chosen.map(d => platform(d.identifier).key))].map(key => <PlatformIcon key={key} identifier={key} size={14} />)}
        {!chosen.length && <span className="text-[13px] text-muted-foreground">–</span>}
      </span>
      <div inert={locked} className={cn(locked && 'opacity-60')}>
        {brand ? <When row={row} at={at} zone={zone} now={now} onChange={change} /> : <span className="text-[13px] text-muted-foreground">{at ? when(at, zone) : 'After you choose'}</span>}
      </div>
      <div className="flex min-w-0 items-center justify-end gap-3">
        <span className="hidden min-w-0 flex-1 flex-wrap gap-x-3 text-[13px] text-muted-foreground xl:flex">{tags.filter(t => row.tags.includes(t.id)).map(t => <TagName key={t.id} tag={t} className="max-w-full" />)}</span>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More for ${row.title}`} className="-mr-1.5 text-muted-foreground" />}><Ellipsis /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {channels.length > 0 && <><DropdownMenuGroup>
              <DropdownMenuLabel>Goes to</DropdownMenuLabel>
              {channels.map(d => <DropdownMenuCheckboxItem key={d.id} disabled={locked} checked={!row.off.includes(d.id)} onCheckedChange={() => change({ off: toggled(row.off, d.id) })}>
                <PlatformIcon identifier={d.identifier} size={16} /><span className="truncate">{account(d)}</span>
              </DropdownMenuCheckboxItem>)}
            </DropdownMenuGroup><DropdownMenuSeparator /></>}
            <DropdownMenuItem variant="destructive" disabled={locked && !row.pending} onClick={() => onRemove(row.id)}><Trash2 />Remove</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="col-start-2 pt-1 pl-[54px] empty:hidden">{issue}</div>
    </div>

    <div className="relative flex min-h-[88px] items-center gap-3 px-4 py-2.5 lg:hidden">
      <Thumb row={row} progress={progress} className="h-[68px] w-12 rounded-lg" />
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        {/* The whole row opens it; what else can be pressed lies above. */}
        <button type="button" onClick={() => onOpen(row.id)} className="block truncate text-left text-[15px] leading-[22px] font-semibold outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">
          {row.title || 'No title'}
        </button>
        <p className="truncate text-[13px] leading-[18px] text-muted-foreground">{at && brand ? when(at, zone) : captionOf(row, brand) || 'No caption yet'}</p>
        <div className="relative w-fit empty:hidden">{issue}</div>
      </div>
      {brand ? <ChevronRight size={18} className="text-muted-foreground" aria-hidden />
        : <BrandSelect value={null} brands={brands} onChange={id => change(toBrand(row, id))} className="h-10 shrink-0 gap-1.5 rounded-[10px] border-[1.5px] border-warning/60 px-3 text-sm font-semibold text-warning">Brand<ChevronDown size={15} aria-hidden /></BrandSelect>}
    </div>
  </li>;
});

/** Everything about one video, for phones. */
export function VideoEditor({ row, at, problem, progress, brands, destinations, tags, zone, now, writing, locked, onChange, onRemove, onRetry, onClose }: Props & { onClose: () => void }) {
  const change = (patch: Partial<Row>) => onChange(row.id, patch);
  const brand = brands.find(b => b.id === row.brandId);
  const channels = channelsOf(destinations, row.brandId);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto">
      <div className="flex items-center gap-3 pr-8">
        <Thumb row={row} progress={progress} className="h-[68px] w-12 rounded-lg" />
        <div className="min-w-0"><DialogTitle className="truncate leading-6">{row.title || 'No title'}</DialogTitle><Problem row={row} problem={problem} onRetry={() => onRetry([row.id])} /></div>
      </div>
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-4">
        <Field><FieldLabel htmlFor="video-title">Title</FieldLabel><Input id="video-title" value={row.title} onChange={e => change({ title: e.target.value })} /></Field>
        <Field><FieldLabel htmlFor="video-caption">Caption</FieldLabel>
          <Textarea id="video-caption" readOnly={writing} placeholder="Write a caption…" className="max-h-48" value={captionOf(row, brand)} onChange={e => change({ caption: e.target.value })} /></Field>
        <Field><FieldLabel>Brand</FieldLabel>
          <BrandSelect value={row.brandId} brands={brands} onChange={id => change(toBrand(row, id))} className="h-10 border px-3">
            {brand ? <Mark brand={brand} /> : <CircleDashed size={18} className="text-warning" aria-hidden />}
            <span className="flex-1 truncate">{brand?.name ?? 'Choose a brand'}</span><ChevronDown size={15} className="text-muted-foreground" aria-hidden />
          </BrandSelect></Field>
        {channels.length > 0 && <div role="group" aria-label="Channels" className="flex flex-col">
          <p className="font-medium">Goes to</p>
          {channels.map(d => <label key={d.id} className="flex min-h-10 items-center gap-2.5">
            <PlatformIcon identifier={d.identifier} size={18} /><span className="min-w-0 flex-1 truncate">{account(d)}</span>
            <Checkbox disabled={locked} checked={!row.off.includes(d.id)} onCheckedChange={() => change({ off: toggled(row.off, d.id) })} />
          </label>)}
        </div>}
        {brand && <Field><FieldLabel>Date and time</FieldLabel><When row={row} at={at} zone={zone} now={now} onChange={change} className="min-h-10 rounded-lg border px-3 py-2 text-sm" /></Field>}
        <Field><FieldLabel>Tags</FieldLabel><TagPicker tags={tags} value={row.tags} onChange={tags => change({ tags })} /></Field>
      </fieldset>
      <DialogFooter className="flex-row justify-between">
        <Button variant="destructive" size="lg" disabled={locked && !row.pending} onClick={() => { onClose(); onRemove(row.id); }}><Trash2 />Remove</Button>
        <DialogClose render={<Button size="lg" />}>Done</DialogClose>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
