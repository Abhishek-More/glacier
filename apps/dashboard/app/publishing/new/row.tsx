import { ChevronDown, ChevronRight, Clapperboard, Ellipsis, LoaderCircle, Pencil, RotateCw, Trash2, Upload } from 'lucide-react';
import { memo, useState } from 'react';
import { Still } from '../../../components/bits';
import { PlatformIcon } from '../../../components/platform-icon';
import { optionSummary } from '../../../components/post-options';
import { TagName } from '../../../components/tag-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { platform } from '../../../lib/format';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import { BrandSelect } from './editor';
import { account, share, toBrand, toggle, type Brand, type Composed, type Row } from './plan';
import type { Destination } from './types';
import type { Change } from './uploads';
import { timeLabel, WhenMenu } from './when';

export function Thumb({ row, preview, progress, className }: { row: Row; preview?: string; progress?: number; className?: string }) {
  return <span className={cn('relative grid shrink-0 place-items-center overflow-hidden rounded-sm bg-muted text-muted-foreground', className)}>
    {row.thumb ? <img src={row.thumb} alt="" className="size-full object-cover" /> : preview ? <Still src={preview} /> : <Clapperboard size={16} aria-hidden />}
    {!row.source && row.file && !row.uploadError && <span className="absolute inset-0 grid place-items-center bg-black/50 text-xs font-medium text-white tabular-nums">
      {progress === undefined ? <Upload size={14} role="img" aria-label="Waiting to upload" /> : progress === 1 ? <LoaderCircle size={14} role="img" aria-label="Finishing upload" className="animate-spin" />
        : `${Math.round(progress * 100)}%`}
    </span>}
  </span>;
}

/** One line of the caption until it is clicked. */
function Caption({ text, detail, writing, onChange }: { text: string; detail: string; writing: boolean; onChange: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (writing) return <p className="shimmer w-fit">Writing a caption…</p>;
  if (editing) return <Textarea autoFocus aria-label="Caption" value={text} onChange={e => onChange(e.target.value)} onBlur={() => setEditing(false)}
    onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} className="my-1 max-h-60 max-w-2xl" />;
  const shown = [text.replace(/\s+/g, ' ').trim(), detail].filter(Boolean).join(' ');
  return <button type="button" onClick={() => setEditing(true)} aria-label={shown ? `Edit caption: ${shown}` : undefined}
    className={cn('block w-fit max-w-full truncate rounded-sm text-left focus-ring', shown ? 'text-muted-foreground hover:text-foreground' : 'font-medium text-primary')}>
    {shown || 'Add a caption'}
  </button>;
}

type Props = {
  row: Row; composed: Composed; at?: number; free: (id: string) => number[]; /** The first thing to do before it can go out. */ problem?: string; progress?: number; brands: Brand[]; destinations: Destination[]; tags: Tag[];
  zone: string; home: string; now: number; checked: boolean;
  /** AI is writing its caption. */
  writing: boolean;
  /** On its way, or sent without an answer. Changing it now would do nothing. */
  locked: boolean;
  onChange: Change; onCheck: (id: string) => void; onOpen: (id: string) => void; onRemove: (id: string) => void; onRetry: (ids: string[]) => void;
};

export const VideoRow = memo(function VideoRow({ row, composed, at, free, problem, progress, brands, destinations, tags, zone, home, now, checked, writing, locked, onChange, onCheck, onOpen, onRemove, onRetry }: Props) {
  const change = (patch: Partial<Row>) => onChange(row.id, patch);
  const { channels, shared, posts, platforms, render, extras } = composed;
  const name = shared.title || row.file?.name || 'this video';
  const bad = row.uploadError || row.failed;
  const text = bad || problem;
  const issue = text && <p className={cn('wrap-anywhere', bad ? 'text-destructive' : 'text-warning')}>
    {text}
    {row.uploadError && <Button variant="link" className="ml-1.5 h-auto p-0 text-current underline" onClick={() => onRetry([row.id])}><RotateCw className="size-3" />Try again</Button>}
  </p>;
  const choose = <BrandSelect value="" brands={brands} onChange={key => change(toBrand(row, key, destinations))} className="h-(--control) shrink-0 justify-between border border-input px-2.5 font-medium">
    <span className="@3xl/main:hidden">Brand</span><span className="hidden @3xl/main:inline">Choose a brand</span><ChevronDown size={14} className="text-muted-foreground" aria-hidden /></BrandSelect>;
  return <li className={cn('border-b', checked && '@3xl/main:bg-muted/60')}>
    <div className="hidden min-h-16 grid-cols-[2rem_minmax(0,1fr)_4.5rem_12rem_4.25rem] items-center px-5 py-1.5 @3xl/main:grid @5xl/main:grid-cols-[2rem_minmax(0,1fr)_7rem_4.5rem_12rem_4.25rem]">
      <Checkbox aria-label={`Select ${name}`} checked={checked} onCheckedChange={() => onCheck(row.id)} />
      <div className="flex min-w-0 items-center gap-3.5 pr-5">
        <button type="button" aria-label={`Open ${name}`} onClick={() => onOpen(row.id)} className="shrink-0 rounded-sm focus-ring"><Thumb row={row} preview={render?.preview} progress={progress} className="h-13 w-[1.8125rem]" /></button>
        <div inert={locked} className={cn('flex min-w-0 flex-1 flex-col gap-0.5', locked && 'opacity-60')}>
          <input aria-label="Title" placeholder="Add a title" value={shared.title} onChange={e => change(share(row, { title: e.target.value }))}
            className="-ml-1.5 h-5 w-full truncate rounded-sm bg-transparent px-1.5 font-medium placeholder:text-muted-foreground hover:bg-accent focus-ring" />
          <Caption text={shared.body} detail={shared.hashtags} writing={writing} onChange={body => change(share(row, { body }))} />
        </div>
      </div>
      <span className="hidden min-w-0 flex-col pr-3 text-muted-foreground @5xl/main:flex">{tags.filter(t => row.tags.includes(t.id)).slice(0, 2).map(t => <TagName key={t.id} tag={t} className="max-w-full" />)}</span>
      <span className="flex items-center gap-1.5" role="img" aria-label={platforms.map(p => platform(p.key).name).join(', ') || 'No channels'}
        title={platforms.map(p => `${platform(p.key).name}: ${optionSummary(p.key, extras)}`).join('\n')}>
        {platforms.map(p => <PlatformIcon key={p.key} identifier={p.key} size={14} />)}
        {!posts.length && row.brandKey && <span className="text-muted-foreground">–</span>}
      </span>
      <div inert={locked} className={cn('min-w-0', locked && 'opacity-60')}>
        {!row.brandKey ? choose : <WhenMenu at={at} picked={row.at !== null} free={() => free(row.id)} zone={zone} home={home} now={now} onPick={next => change({ at: next, notes: { ...row.notes, time: undefined } })}
          repeat={render ? undefined : { value: row.repeat, onChange: repeat => change({ repeat }) }} trigger={<Button variant="ghost" className="-ml-2 h-auto min-h-(--control) max-w-full flex-col items-start gap-0 px-2 py-0.5 text-foreground" />}>
          <span className="truncate">{at === undefined ? 'Pick a time' : timeLabel(at, zone, now)}</span>
          {(row.at !== null || row.repeat) && <span className="text-xs font-normal text-muted-foreground">{row.repeat ? `Repeats, ${row.repeat.times} times` : 'Set by hand'}</span>}
        </WhenMenu>}
      </div>
      <div className="flex justify-end">
        <Button variant="ghost" size="icon" aria-label={`Edit ${name}`} title="Edit" onClick={() => onOpen(row.id)}><Pencil /></Button>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`More for ${name}`} />}><Ellipsis /></DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            {channels.length > 0 && <><DropdownMenuGroup>
              <DropdownMenuLabel>Goes to</DropdownMenuLabel>
              {channels.map(d => <DropdownMenuCheckboxItem key={d.id} disabled={locked || d.disabled || d.reconnect || render?.postedTo.includes(d.id)} checked={posts.some(p => p.channel === d)}
                onCheckedChange={() => change(toggle(row, d))}>
                <PlatformIcon identifier={d.identifier} size={16} /><span className="truncate">{account(d)}</span>
              </DropdownMenuCheckboxItem>)}
            </DropdownMenuGroup><DropdownMenuSeparator /></>}
            <DropdownMenuItem variant="destructive" disabled={locked && !row.pending} onClick={() => onRemove(row.id)}><Trash2 />Remove</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {issue && <div className="col-start-2 pt-0.5 pl-[2.6875rem]">{issue}</div>}
    </div>

    <div className="relative flex min-h-18 items-center gap-3 px-4 py-2 @3xl/main:hidden">
      <Thumb row={row} preview={render?.preview} progress={progress} className="h-14 w-8" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {/* The whole row opens it; what else can be pressed lies above. */}
        <button type="button" onClick={() => onOpen(row.id)} className="block truncate text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-3 focus-visible:after:ring-ring/50 focus-visible:after:ring-inset">
          {shared.title || 'No title'}
        </button>
        <p className="truncate text-muted-foreground">{at !== undefined && row.brandKey ? timeLabel(at, zone, now) : shared.body || 'No caption yet'}</p>
        {issue && <div className="relative w-fit">{issue}</div>}
      </div>
      {row.brandKey ? <ChevronRight size={16} className="text-muted-foreground" aria-hidden /> : <span className="relative">{choose}</span>}
    </div>
  </li>;
});
