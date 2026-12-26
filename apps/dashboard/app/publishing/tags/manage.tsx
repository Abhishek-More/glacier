'use client';

import { LoaderCircle, Pencil, Tag as TagIcon, Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useActionState, useState } from 'react';
import { TagName } from '../../../components/tag-picker';
import type { TagUse } from '../../../lib/tags';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { changeTag, deleteTag } from './actions';

// The chart colors, in order.
const COLORS = ['Indigo', 'Pink', 'Teal', 'Orange', 'Blue', 'Purple'];
const posts = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'post' : 'posts'}`;

export function ManageTags({ tags }: { tags: TagUse[] }) {
  const [open, setOpen] = useState<{ id: string; remove: boolean } | null>(null);
  return <Dialog onOpenChange={() => setOpen(null)}>
    <DialogTrigger render={<Button variant="ghost" className="text-xs text-muted-foreground" aria-label="Manage tags" />}>
      <TagIcon size={15} aria-hidden /><span className="hidden md:inline">Tags</span>
    </DialogTrigger>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[480px]">
      <DialogHeader>
        <DialogTitle>Manage tags</DialogTitle>
        <DialogDescription>{tags.length ? 'Changes show on every post with the tag.' : 'No tags yet. Add one while you create or edit a post.'}</DialogDescription>
      </DialogHeader>
      {tags.length > 0 && <ul className="divide-y">{tags.map(tag => <li key={tag.id} className="py-2">
        {open?.id === tag.id ? <Change tag={tag} remove={open.remove} onDone={() => setOpen(null)} /> : <div className="flex items-center gap-1">
          <TagName tag={tag} className="flex-1 font-medium" />
          <span className="mr-1 shrink-0 text-xs text-muted-foreground">{posts(tag.posts)}</span>
          <Button variant="ghost" size="icon-lg" aria-label={`Edit ${tag.name}`} onClick={() => setOpen({ id: tag.id, remove: false })}><Pencil /></Button>
          <Button variant="ghost" size="icon-lg" aria-label={`Delete ${tag.name}`} onClick={() => setOpen({ id: tag.id, remove: true })}><Trash2 /></Button>
        </div>}
      </li>)}</ul>}
    </DialogContent>
  </Dialog>;
}

function Change({ tag, remove, onDone }: { tag: TagUse; remove: boolean; onDone: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(tag.name);
  const [color, setColor] = useState(tag.color);
  const [error, run, pending] = useActionState(async () => {
    try {
      const result = remove ? await deleteTag({ id: tag.id }) : await changeTag({ id: tag.id, name, color });
      if (!result.ok) return result.message;
      router.refresh();
      onDone();
      return '';
    } catch {
      return 'The connection dropped before the change was confirmed. Refresh and check this tag.';
    }
  }, '');
  return <form action={run} className="flex flex-col gap-3 py-1">
    {remove ? <p className="wrap-anywhere">Delete “{tag.name}”? {tag.posts ? `It comes off ${posts(tag.posts)}. The posts stay.` : 'No posts have it.'}</p> : <>
      <Input aria-label="Tag name" required maxLength={40} value={name} onChange={e => setName(e.target.value)} autoFocus autoComplete="off" />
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
