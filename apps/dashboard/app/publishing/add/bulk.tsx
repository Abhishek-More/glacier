import { Clock, LayoutGrid, LoaderCircle, Tag as TagIcon, Trash2, WandSparkles, X } from 'lucide-react';
import { useState } from 'react';
import { BrandMark } from '../../../components/bits';
import { TagPicker } from '../../../components/tag-picker';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import type { Tag } from '../../../lib/tags';
import type { Brand, Row } from './plan';
import { TimeForm } from './row';

const item = <Button variant="ghost" />;

/** What can be done to the selected videos at once. */
export function BulkBar({ rows, total, first, brands, tags, zone, writing, onAll, onTime, onBrand, onWrite, onTags, onRemove, onClear }: {
  rows: Row[]; /** How many could be selected. */ total: number; /** When the first of them goes out. */ first: number;
  brands: Brand[]; tags: Tag[]; zone: string; writing: boolean;
  onAll: () => void; onTime: (at: number, all: boolean) => void; onBrand: (id: string) => void;
  /** Missing without an OpenAI key. */
  onWrite?: (rows: Row[]) => void;
  onTags: (added: string[], removed: string[]) => void; onRemove: () => void; onClear: () => void;
}) {
  const [timing, setTiming] = useState(false);
  const [asking, setAsking] = useState(false);
  const empty = rows.filter(row => row.caption === null ? !row.written || row.ai : !row.caption.trim());
  const own = rows.length - empty.length;
  // From the rows, because `tags` doesn't have one that was only just added.
  const shared = rows[0].tags.filter(id => rows.every(row => row.tags.includes(id)));
  function write(some: Row[]) {
    setAsking(false);
    onWrite?.(some);
  }
  return <div role="toolbar" aria-label="Selected videos" className="rise fixed inset-x-0 bottom-5 z-30 mx-auto hidden h-11 w-fit items-center gap-0.5 rounded-lg border border-input bg-popover pr-1.5 pl-3.5 shadow-md lg:left-55 lg:flex">
    <span className="mr-1.5 font-medium whitespace-nowrap" aria-live="polite">{rows.length} selected</span>
    {rows.length < total && <Button variant="ghost" onClick={onAll}>Select all {total}</Button>}
    <Popover open={timing} onOpenChange={setTiming}>
      <PopoverTrigger render={item}><Clock aria-hidden />Change time</PopoverTrigger>
      <PopoverContent side="top" sideOffset={12} aria-label="Change time">
        <TimeForm at={first} zone={zone} submit="Change time" onPick={(at, form) => {
          setTiming(false);
          onTime(at, form.get('rest') === 'same');
        }}>
          {rows.length > 1 && <NativeSelect name="rest" aria-label="The other videos" className="w-full">
            <NativeSelectOption value="follow">The rest follow at the usual times</NativeSelectOption>
            <NativeSelectOption value="same">All of them at this time</NativeSelectOption>
          </NativeSelect>}
        </TimeForm>
      </PopoverContent>
    </Popover>
    <DropdownMenu>
      <DropdownMenuTrigger render={item}><LayoutGrid aria-hidden />Change brand</DropdownMenuTrigger>
      <DropdownMenuContent side="top" sideOffset={12} className="max-h-80 w-56">
        {brands.map(b => <DropdownMenuItem key={b.id} onClick={() => onBrand(b.id)}><BrandMark brand={b} /><span className="truncate">{b.name}</span></DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
    {onWrite && <Popover open={asking} onOpenChange={open => (open && !own ? write(empty) : setAsking(open))}>
      <PopoverTrigger render={item} disabled={writing}>
        {writing ? <><LoaderCircle className="animate-spin" aria-hidden />Writing…</> : <><WandSparkles aria-hidden />Write captions</>}
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={12} aria-label="Write captions">
        <p>{own === 1 ? '1 of these already has its own caption.' : `${own} of these already have their own captions.`}</p>
        {empty.length > 0 && <Button onClick={() => write(empty)}>Only write the {empty.length === 1 ? 'missing one' : `${empty.length} missing ones`}</Button>}
        <Button variant="outline" onClick={() => write(rows)}>Replace {own === 1 ? 'it' : 'them'} too</Button>
      </PopoverContent>
    </Popover>}
    <Popover>
      <PopoverTrigger render={item}><TagIcon aria-hidden />Tag</PopoverTrigger>
      <PopoverContent side="top" sideOffset={12} aria-label="Tags">
        <TagPicker tags={tags} value={shared} onChange={ids => onTags(ids.filter(id => !shared.includes(id)), shared.filter(id => !ids.includes(id)))} />
        <p className="text-muted-foreground">Only you and your team see these.</p>
      </PopoverContent>
    </Popover>
    <Button variant="ghost" onClick={onRemove}><Trash2 aria-hidden />Remove</Button>
    <Button variant="ghost" size="icon" aria-label="Clear selection" onClick={onClear}><X /></Button>
  </div>;
}
