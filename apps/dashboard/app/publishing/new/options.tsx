import { Link2, MessageCircle, Pencil, SlidersHorizontal, Tag as TagIcon, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { PlatformIcon } from '../../../components/platform-icon';
import { hasOptions, PlatformFields, type Extras } from '../../../components/post-options';
import { TagPicker } from '../../../components/tag-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { count, platform, postsOnly } from '../../../lib/format';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import type { Composed, Row } from './plan';
import { MAX_FIRST_COMMENT, type Product } from './types';

/** Gray once something is set. */
const chip = (on: boolean) => <Button variant={on ? 'secondary' : 'outline'} className={on ? undefined : 'font-normal text-muted-foreground'} />;

function Option({ icon: Icon, label, on, className, children }: { icon: LucideIcon; label: string; on: boolean; className?: string; children: React.ReactNode }) {
  return <Popover>
    <PopoverTrigger render={chip(on)}><Icon />{label}</PopoverTrigger>
    <PopoverContent align="start" aria-label={label} className={cn('max-h-(--available-height) w-90 max-w-[calc(100vw-2rem)] overflow-y-auto', className)}>{children}</PopoverContent>
  </Popover>;
}

/** Everything a post can have beyond its words and time. */
export function Options({ row, composed: { platforms, extras, render, brand }, products, tags, change, split, onSplit }: {
  row: Row; composed: Composed; products: Product[]; tags: Tag[]; change: (patch: Partial<Row>) => void;
  /** Platforms can have words of their own. */
  split: boolean; onSplit: () => void;
}) {
  const own = products.filter(p => p.brandId === row.brandKey);
  const linked = own.filter(p => row.productIds.includes(p.id)).length;
  const settable = platforms.filter(p => hasOptions(p.key));
  const commented = !!row.firstComment.trim();
  const silent = platforms.filter(p => postsOnly(p.key));
  return <div className="flex flex-wrap gap-2">
    {(!silent.length || silent.length < platforms.length) && <Option icon={MessageCircle} label={commented ? 'First comment added' : 'First comment'} on={commented}>
      <Textarea aria-label="First comment" rows={3} maxLength={MAX_FIRST_COMMENT} placeholder="Write the first comment…" value={row.firstComment} onChange={e => change({ firstComment: e.target.value })} />
      <p className="flex justify-between gap-4 text-muted-foreground"><span>Posted from your channel once the video is out. The brand’s comments have to be set to Live.{silent.map(p => ` ${platform(p.key).name} gets none.`)}</span>
        <span className="shrink-0 tabular-nums">{row.firstComment.length} / {MAX_FIRST_COMMENT}</span></p>
    </Option>}
    {own.length > 0 && <Option icon={Link2} label={linked ? count(linked, 'product') : 'Products'} on={linked > 0} className="gap-1">
      {own.map(p => <label key={p.id} className="flex min-h-(--row) cursor-pointer items-center gap-3 rounded-md px-2 py-1 hover:bg-accent">
        <Checkbox checked={row.productIds.includes(p.id)} onCheckedChange={on => change({ productIds: on ? [...row.productIds, p.id] : row.productIds.filter(id => id !== p.id) })} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.name}</span><span className="block truncate text-muted-foreground" title={p.link}>{p.link}</span></span>
        <span className="text-muted-foreground">{render && p.tipIds.includes(render.tipId) ? 'In this video' : p.category}</span>
      </label>)}
      <p className="px-2 pt-1 text-muted-foreground">Added to the end of the caption. Affiliate links bring your brand’s disclosure.</p>
    </Option>}
    <TagPicker tags={tags} value={row.tags} onChange={tags => change({ tags })} trigger={chip(row.tags.length > 0)}>
      <TagIcon />{row.tags.length ? count(row.tags.length, 'tag') : 'Tags'}
    </TagPicker>
    {platforms.length > 1 && <Button variant={split ? 'secondary' : 'outline'} className={split ? undefined : 'font-normal text-muted-foreground'} aria-pressed={split} onClick={onSplit}><Pencil />Text per platform</Button>}
    {settable.length > 0 && <Settings platforms={settable.map(p => p.key)} extras={extras} on={row.visibility !== 'public' || (row.ai !== null && row.ai !== (brand?.madeWithAi ?? false)) || Object.entries(row.options).some(([key, value]) => key !== 'tiktok' && value !== undefined)}
      onChange={next => change({ visibility: next.visibility, options: next.options, ...(next.madeWithAi !== extras.madeWithAi && { ai: next.madeWithAi }) })} />}
  </div>;
}

function Settings({ platforms, extras, on, onChange }: { platforms: string[]; extras: Extras; on: boolean; onChange: (extras: Extras) => void }) {
  const [chosen, setChosen] = useState('');
  const key = platforms.includes(chosen) ? chosen : platforms[0];
  return <Option icon={SlidersHorizontal} label="Platform settings" on={on} className="gap-3.5">
    {platforms.length > 1 && <Tabs value={key} onValueChange={value => setChosen(String(value))}><TabsList aria-label="Platform">
      {platforms.map(p => <TabsTrigger key={p} value={p}><PlatformIcon identifier={p} size={16} />{platform(p).name}</TabsTrigger>)}
    </TabsList></Tabs>}
    <div className="px-1 pb-1"><PlatformFields key={key} identifier={key} value={extras} onChange={onChange} /></div>
  </Option>;
}
