'use client';

import { Download } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useContext } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import type { Report } from './model';
import { useGo } from './query';
import { Printing } from './table';

/** Each filter shows once there is something to choose between. */
export function Filters({ report: { filter, options } }: { report: Report }) {
  const [go, pending] = useGo();
  const { brand, channel, platforms, tag } = filter;
  const toggle = (key: string) => {
    const next = platforms.includes(key) ? platforms.filter(p => p !== key) : [...platforms, key];
    // All of them is the same as none chosen.
    go({ platform: next.length === options.platforms.length ? null : next, channel: null });
  };
  const select = (label: string, all: string, value: string | null, choices: { id: string; name: string }[], change: (id: string | null) => void) => (
    <NativeSelect aria-label={label} value={value ?? ''} onChange={e => change(e.target.value || null)} className="max-w-48 min-w-0">
      <NativeSelectOption value="">{all}</NativeSelectOption>
      {choices.map(c => <NativeSelectOption key={c.id} value={c.id}>{c.name}</NativeSelectOption>)}
    </NativeSelect>
  );
  const channels = options.channels.map(c => ({ id: c.id, name: `${c.name}, ${platform(c.identifier).name}` }));
  return <div aria-busy={pending} className={cn('flex w-full flex-wrap items-center gap-2 transition-opacity empty:hidden print:hidden', pending && 'opacity-60')}>
    {options.brands.length > 1 && select('Brand', 'All brands', brand, options.brands, id => go({ brand: id, channel: null }))}
    {(options.channels.length > 1 || channel) && select('Channel', 'All channels', channel, channels, id => go({ channel: id }))}
    {options.tags.length > 0 && select('Tag', 'All tags', tag, options.tags, id => go({ tag: id }))}
    {options.platforms.length > 1 && <div role="group" aria-label="Platforms" className="flex gap-1.5">
      {options.platforms.map(key => <Button key={key} variant="outline" aria-pressed={platforms.includes(key)} title={platform(key).name} onClick={() => toggle(key)}
        className="aria-pressed:border-primary aria-pressed:bg-tint aria-pressed:text-primary">
        <PlatformIcon identifier={key} size={16} /><span className="max-sm:sr-only">{platform(key).name}</span>
      </Button>)}
    </div>}
    {(brand || channel || tag || platforms.length > 0) && <Button variant="ghost" onClick={() => go({ brand: null, channel: null, platform: null, tag: null })}>Clear filters</Button>}
  </div>;
}

const FILES = { channels: 'Channels, CSV', posts: 'Posts, CSV', daily: 'Daily numbers, CSV', summary: 'Summary, Markdown' };

export function ExportMenu({ disabled }: { disabled: boolean }) {
  const params = useSearchParams();
  const { print } = useContext(Printing);
  return <DropdownMenu>
    <DropdownMenuTrigger disabled={disabled} render={<Button variant="outline" />}><Download />Export</DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-52">
      {Object.entries(FILES).map(([file, label]) => {
        const query = new URLSearchParams(params);
        query.set('file', file);
        return <DropdownMenuItem key={file} render={<a href={`/analytics/export?${query}`} download />}>{label}</DropdownMenuItem>;
      })}
      <DropdownMenuItem onClick={print}>Print or save as PDF</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
