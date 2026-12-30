'use client';

import { ChevronDown, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { createTag } from '../app/publishing/tags/actions';
import { chartColor } from '../lib/format';
import type { Tag } from '../lib/tags';
import { cn } from '../lib/utils';
import { Dot, Message } from './bits';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Input } from './ui/input';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

export function TagName({ tag, className }: { tag: Tag; className?: string }) {
  return <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
    <Dot color={chartColor(tag.color)} />
    <span className="truncate">{tag.name}</span>
  </span>;
}

/** Tags to tick, with search and a way to add one. Enter ticks the highlighted tag, or adds what was typed when none match. */
export function TagPicker({ tags, value, onChange, trigger, children }: {
  tags: Tag[]; value: string[]; onChange: (ids: string[]) => void;
  /** A button to open it with, around `children`, instead of a field that shows what is ticked. */
  trigger?: React.ReactElement; children?: React.ReactNode;
}) {
  const router = useRouter();
  // Shown before they are saved; the refreshed page then has them too.
  const [made, setMade] = useState<Tag[]>([]);
  const [query, setQuery] = useState('');
  const [problem, setProblem] = useState('');
  const [open, setOpen] = useState(false);
  const shown = useRef<HTMLSpanElement>(null);
  // A tag that couldn't be saved comes off what is ticked by then, not what was ticked when it was added.
  const latest = useRef({ value, onChange });
  useEffect(() => { latest.current = { value, onChange }; }, [value, onChange]);
  const all = [...tags, ...made.filter(m => !tags.some(t => t.id === m.id))];
  const chosen = all.filter(t => value.includes(t.id));
  const name = query.trim().replace(/\s+/g, ' ');
  const term = name.toLowerCase();
  const exact = all.find(t => t.name.toLowerCase() === term);
  const matches = all.filter(t => t.name.toLowerCase().includes(term));
  const top = term ? exact ?? matches[0] : undefined;
  function toggle(id: string) {
    setProblem('');
    onChange(value.includes(id) ? value.filter(v => v !== id) : [...value, id]);
  }

  async function create() {
    if (!name) return;
    // The server picks the color the same way, and has the last word on it.
    const tag: Tag = { id: crypto.randomUUID(), name, color: 1 + all.length % 6 };
    setMade(list => [...list, tag]);
    onChange([...value, tag.id]);
    setQuery('');
    setProblem('');
    // Await nothing before this: actions run in order, so a post saved right after finds its new tag.
    const result = await createTag({ id: tag.id, name })
      .catch(() => ({ ok: false as const, message: 'The connection dropped before the tag was saved. Try again.' }));
    if (result.ok) {
      setMade(list => list.map(t => t.id === tag.id ? result.tag : t));
      return router.refresh();
    }
    setMade(list => list.filter(t => t.id !== tag.id));
    const now = latest.current;
    if (now.value.includes(tag.id)) {
      // Another one can fail before this renders.
      now.value = now.value.filter(id => id !== tag.id);
      now.onChange(now.value);
    }
    // The form around this can be closed by now, which leaves nowhere to show it.
    if (shown.current) setProblem(result.message);
    else window.alert(result.message);
  }

  // A problem stays until the next change here. It can arrive just as this opens or closes.
  return <Popover open={open} onOpenChange={next => { setOpen(next); setQuery(''); }}>
    <PopoverTrigger aria-label={chosen.length ? `Tags: ${chosen.map(t => t.name).join(', ')}` : 'Add tags'}
      render={trigger ?? <Button variant="outline" className="h-auto min-h-(--control) w-full justify-start gap-x-3 gap-y-1 py-1 font-normal whitespace-normal" />}>
      {trigger ? <span ref={shown} className="contents">{children}</span> : <><span ref={shown} className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
        {chosen.length ? chosen.map(t => <TagName key={t.id} tag={t} className="max-w-full" />) : <span className="text-muted-foreground">Add tags</span>}
      </span>
      <ChevronDown className="text-muted-foreground" /></>}
    </PopoverTrigger>
    {!open && <Message>{problem}</Message>}
    <PopoverContent align="start" aria-label="Tags" className="max-h-[min(60dvh,var(--available-height))] w-(--anchor-width) min-w-60 gap-1 p-2">
      <Input type="search" aria-label="Search or add tags" placeholder="Search or add a tag" maxLength={40} autoComplete="off" enterKeyHint="done"
        className="shrink-0" value={query} onChange={e => setQuery(e.target.value)}
        onKeyDown={e => {
          if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
          e.preventDefault();
          if (!top) return void create();
          toggle(top.id);
          setQuery('');
        }} />
      <Message className="px-2 py-1">{problem}</Message>
      <div className="min-h-0 overflow-y-auto">
        {matches.map(t => <label key={t.id} className={cn('flex min-h-(--row) cursor-pointer items-center gap-3 rounded-md px-2 hover:bg-accent', t === top && 'bg-accent')}>
          <Checkbox checked={value.includes(t.id)} onCheckedChange={() => toggle(t.id)} />
          <TagName tag={t} />
        </label>)}
        {!all.length && !name && <p className="px-2 py-3 text-muted-foreground">No tags yet. Type a name to add one.</p>}
      </div>
      {name && !exact && <Button variant="ghost" onClick={() => void create()} className="h-auto min-h-(--row) shrink-0 justify-start px-2 whitespace-normal text-foreground">
        <Plus /><span className="text-left wrap-anywhere">Add “{name}”</span>
      </Button>}
    </PopoverContent>
  </Popover>;
}
