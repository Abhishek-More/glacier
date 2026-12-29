'use client';

import { LoaderCircle, Pencil, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { startTransition, useActionState, useOptimistic, useState } from 'react';
import { TagName } from '../../../components/tag-picker';
import type { Tag, TagUse } from '../../../lib/tags';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { changeTag, deleteTag } from './actions';

// The chart colors, in order.
const COLORS = ['Indigo', 'Pink', 'Teal', 'Orange', 'Blue', 'Purple'];
const DROPPED = 'The connection dropped before the change was confirmed. Refresh and check this tag.';
const posts = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'post' : 'posts'}`;

/** A tag being changed or deleted. One that couldn't be saved comes back with what was typed. */
type Edit = { id: string; remove: boolean; failed?: { name: string; color: number; message: string } };

export function ManageTags({ tags: saved }: { tags: TagUse[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // More than one only when a change fails while another tag is open.
  const [edits, setEdits] = useState<Edit[]>([]);
  const [tags, show] = useOptimistic(saved, (list, next: Tag) => list.map(t => t.id === next.id ? { ...t, ...next } : t));
  const close = (id: string) => setEdits(list => list.filter(e => e.id !== id));

  function save({ id, name, color }: Tag) {
    close(id);
    // Lasts until the refreshed page is in, so the old name never shows in between.
    startTransition(async () => {
      show({ id, name, color });
      const result = await changeTag({ id, name, color }).catch(() => ({ ok: false as const, message: DROPPED }));
      if (result.ok) return router.refresh();
      setEdits(list => [...list.filter(e => e.id !== id), { id, remove: false, failed: { name, color, message: result.message } }]);
      setOpen(true);
    });
  }

  return <Dialog open={open} onOpenChange={next => { setOpen(next); if (!next) setEdits([]); }}>
    <DialogTrigger render={<Button variant="ghost" className="text-xs text-muted-foreground" aria-label="Manage tags" />}>
      <TagIcon size={15} aria-hidden /><span className="hidden md:inline">Tags</span>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[480px]">
      <DialogHeader>
        <DialogTitle>Manage tags</DialogTitle>
        <DialogDescription>{tags.length ? 'Changes show on every post with the tag.' : 'No tags yet. Add one while you create or edit a post.'}</DialogDescription>
      </DialogHeader>
      {tags.length > 0 && <ul className="divide-y">{tags.map(tag => {
        const edit = edits.find(e => e.id === tag.id);
        return <li key={tag.id} className="py-2">
          {edit ? <Change tag={tag} edit={edit} focus={edits.length === 1} onSave={save} onDone={() => close(tag.id)} /> : <div className="flex items-center gap-1">
            <TagName tag={tag} className="flex-1 font-medium" />
            <span className="mr-1 shrink-0 text-xs text-muted-foreground">{posts(tag.posts)}</span>
            <Button variant="ghost" size="icon-lg" aria-label={`Edit ${tag.name}`} onClick={() => setEdits([{ id: tag.id, remove: false }])}><Pencil /></Button>
            <Button variant="ghost" size="icon-lg" aria-label={`Delete ${tag.name}`} onClick={() => setEdits([{ id: tag.id, remove: true }])}><Trash2 /></Button>
          </div>}
        </li>;
      })}</ul>}
    </DialogContent>
  </Dialog>;
}

function Change({ tag, edit: { remove, failed }, focus, onSave, onDone }: {
  tag: TagUse; edit: Edit; /** Off when someone may be typing in another one. */ focus: boolean; onSave: (tag: Tag) => void; onDone: () => void;
}) {
  const router = useRouter();
  const [name, setName] = useState(failed?.name ?? tag.name);
  const [color, setColor] = useState(failed?.color ?? tag.color);
  const [problem, run, pending] = useActionState(async () => {
    try {
      const result = await deleteTag({ id: tag.id });
      if (!result.ok) return result.message;
      router.refresh();
      onDone();
      return '';
    } catch {
      return DROPPED;
    }
  }, '');
  const error = problem || failed?.message;
  // Only deleting waits for the server.
  function save(e: React.SubmitEvent) {
    if (remove) return;
    e.preventDefault();
    const next = { id: tag.id, name: name.trim().replace(/\s+/g, ' '), color };
    // After a failure the list may still show the new name for a moment, so that one is always sent.
    if (!failed && next.name === tag.name && color === tag.color) return onDone();
    onSave(next);
  }
  return <form action={run} onSubmit={save} className="flex flex-col gap-3 py-1">
    {remove ? <p className="wrap-anywhere">Delete “{tag.name}”? {tag.posts ? `It comes off ${posts(tag.posts)}. The posts stay.` : 'No posts have it.'}</p> : <>
      <Input aria-label="Tag name" required maxLength={40} value={name} onChange={e => setName(e.target.value)} autoFocus={focus} autoComplete="off" />
      <fieldset className="flex flex-wrap gap-1">
        <legend className="sr-only">Color</legend>
        {COLORS.map((label, i) => <label key={label} title={label} className="grid size-9 cursor-pointer place-items-center">
          <input type="radio" name="color" checked={color === i + 1} onChange={() => setColor(i + 1)} aria-label={label} className="peer sr-only" />
          <span className="size-6 rounded-full ring-offset-2 ring-offset-popover peer-checked:ring-2 peer-checked:ring-foreground peer-focus-visible:outline-3 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring/50"
            style={{ background: `var(--chart-${i + 1})` }} />
        </label>)}
      </fieldset>
    </>}
    {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button variant="outline" disabled={pending} onClick={onDone}>{remove ? 'Keep it' : 'Cancel'}</Button>
      <Button type="submit" variant={remove ? 'destructive' : 'default'} disabled={pending} aria-busy={pending}>
        {pending && <LoaderCircle className="animate-spin" aria-hidden />}{remove ? 'Delete tag' : 'Save'}
      </Button>
    </div>
  </form>;
}
