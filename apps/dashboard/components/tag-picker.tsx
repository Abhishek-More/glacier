'use client';

import { ChevronDown, LoaderCircle, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { createTag } from '../app/publishing/tags/actions';
import type { Tag } from '../lib/tags';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export function TagName({ tag, className }: { tag: Tag; className?: string }) {
  return <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
    <span className="size-2 shrink-0 rounded-full" style={{ background: `var(--chart-${tag.color})` }} aria-hidden />
    <span className="truncate">{tag.name}</span>
  </span>;
}

/** Tags to tick, with search and a way to add one. Enter ticks the highlighted tag, or adds what was typed when none match. */
export function TagPicker({ tags, value, onChange }: { tags: Tag[]; value: string[]; onChange: (ids: string[]) => void }) {
  const router = useRouter();
  // Shown at once; the refreshed page then has them too.
  const [made, setMade] = useState<Tag[]>([]);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState('');
  const [creating, start] = useTransition();
  const all = [...tags, ...made.filter(m => !tags.some(t => t.id === m.id))];
  const chosen = all.filter(t => value.includes(t.id));
  const name = query.trim().replace(/\s+/g, ' ');
  const term = name.toLowerCase();
  const exact = all.find(t => t.name.toLowerCase() === term);
  const matches = all.filter(t => t.name.toLowerCase().includes(term));
  const top = term ? exact ?? matches[0] : undefined;
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id]);

  function create() {
    if (!name || creating) return;
    start(async () => {
      try {
        const result = await createTag({ name });
        if (!result.ok) return setProblem(result.message);
        setMade(list => [...list, result.tag]);
        onChange([...value, result.tag.id]);
        setQuery('');
        router.refresh();
      } catch {
        setProblem('The connection dropped before the tag was saved. Try again.');
      }
    });
  }

  return <Popover onOpenChange={() => { setQuery(''); setProblem(''); }}>
    <PopoverTrigger aria-label={chosen.length ? `Tags: ${chosen.map(t => t.name).join(', ')}` : 'Add tags'}
      render={<Button variant="outline" className="h-auto min-h-9 w-full justify-start gap-x-3 gap-y-1 py-1.5 font-normal whitespace-normal" />}>
      <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
        {chosen.length ? chosen.map(t => <TagName key={t.id} tag={t} className="max-w-full" />) : <span className="text-muted-foreground">Add tags</span>}
      </span>
      <ChevronDown className="text-muted-foreground" />
    </PopoverTrigger>
    <PopoverContent align="start" aria-label="Tags" className="max-h-[min(60dvh,var(--available-height))] w-(--anchor-width) min-w-60 gap-1 p-2">
      <Input type="search" aria-label="Search or add tags" placeholder="Search or add a tag" maxLength={40} autoComplete="off" enterKeyHint="done"
        className="shrink-0" value={query} readOnly={creating} onChange={e => { setQuery(e.target.value); setProblem(''); }}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (!top) return create();
          toggle(top.id);
          setQuery('');
        }} />
      {problem && <p role="alert" className="px-2 py-1 text-[13px] text-destructive">{problem}</p>}
      <div className="min-h-0 overflow-y-auto">
        {matches.map(t => <label key={t.id} className={cn('flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 hover:bg-muted sm:min-h-9', t === top && 'bg-muted')}>
          <Checkbox checked={value.includes(t.id)} disabled={creating} onCheckedChange={() => toggle(t.id)} />
          <TagName tag={t} />
        </label>)}
        {!all.length && !name && <p className="px-2 py-3 text-muted-foreground">No tags yet. Type a name to add one.</p>}
      </div>
      {name && !exact && <Button variant="ghost" disabled={creating} aria-busy={creating} onClick={create} className="h-auto min-h-11 shrink-0 justify-start px-2 whitespace-normal sm:min-h-9">
        {creating ? <LoaderCircle className="animate-spin" /> : <Plus />}<span className="text-left wrap-anywhere">Add “{name}”</span>
      </Button>}
    </PopoverContent>
  </Popover>;
}
