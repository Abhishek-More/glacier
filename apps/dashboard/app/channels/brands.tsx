'use client';

import { Plus, X } from 'lucide-react';
import { useState, useTransition } from 'react';
import { Status } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Textarea } from '../../components/ui/textarea';
import { useWorkspaceZone } from '../../components/zone';
import type { Brand } from '../../lib/brands';
import { clockTime, zoneLabel } from '../../lib/format';
import { cn } from '../../lib/utils';
import { saveBrand } from './actions';

const label = 'flex-col items-stretch gap-1.5';

export function Brands({ brands, open }: { brands: Brand[]; open: boolean }) {
  const [editing, edit] = useState<Brand | null>(null);
  return <>
    <ul>
      {brands.map(b => {
        const times = b.times.map(clockTime).join(', ');
        // Two lines, or one with the column widths of the table in page.tsx.
        return <li key={b.id} className="flex items-center gap-3 border-b py-2.5 pr-3 pl-4 md:pl-5 @3xl/main:grid @3xl/main:h-11 @3xl/main:grid-cols-[28%_16%_minmax(0,1fr)_auto] @3xl/main:gap-0 @3xl/main:p-0 @5xl/main:grid-cols-[23%_14%_minmax(0,1fr)_auto]">
          <div className="min-w-0 flex-1 @3xl/main:contents">
            <p className="flex min-w-0 items-baseline gap-2 @3xl/main:pr-2 @3xl/main:pl-5"><span className="truncate font-medium" title={b.name}>{b.name}</span>
              {b.status === 'paused' && <Status tone="neutral">Replies paused</Status>}</p>
            <p className="truncate text-muted-foreground @3xl/main:contents">
              <span title={times || undefined} className={cn('@3xl/main:truncate @3xl/main:px-2', times && '@3xl/main:text-foreground', !b.hashtags && '@3xl/main:col-span-2')}>{times || 'No usual posting times'}</span>
              {b.hashtags && <><span className="@3xl/main:hidden"> · </span><span title={b.hashtags} className="@3xl/main:truncate @3xl/main:px-2">{b.hashtags}</span></>}
            </p>
          </div>
          {open && <Button variant="ghost" aria-label={`Edit ${b.name}`} className="@3xl/main:mr-3" onClick={() => edit(b)}>Edit</Button>}
        </li>;
      })}
    </ul>
    {editing && <Editor brand={editing} close={() => edit(null)} />}
  </>;
}

function Editor({ brand, close }: { brand: Brand; close: () => void }) {
  const zone = zoneLabel(useWorkspaceZone());
  const [times, setTimes] = useState(brand.times);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  // Mounted only while open; closing is refused mid-save.
  return <Dialog open onOpenChange={open => !open && !pending && close()}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-[528px]">
      <DialogHeader className="px-5 pt-5 sm:px-6"><DialogTitle>Edit brand</DialogTitle></DialogHeader>
      <form onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setError('');
        start(async () => {
          const problem = await saveBrand(form).catch(() => 'Save could not be confirmed. Reload the page before trying again.');
          if (problem) return setError(problem);
          close();
        });
      }}>
        <fieldset disabled={pending} className="min-w-0">
          <div className="flex flex-col gap-5 px-5 py-5 sm:px-6">
            <input type="hidden" name="niche" value={brand.id} />
            <input type="hidden" name="version" value={brand.version} />
            <input type="hidden" name="times" value={times.join(',')} />
            <Label className={label}>Name<Input name="brand_name" required maxLength={80} defaultValue={brand.name} className="font-normal" /></Label>
            <fieldset>
              <legend className="mb-1.5 font-medium">Usual posting times <span className="font-normal text-muted-foreground">{zone}</span></legend>
              <div className="flex flex-wrap items-center gap-2">
                {times.map((time, i) => <div key={i} className="flex items-center rounded-md border border-input">
                  <Input type="time" required aria-label={`Posting time, ${zone}`} className="w-auto border-0" value={time}
                    onChange={e => setTimes(times.map((t, j) => i === j ? e.target.value : t))} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${time ? clockTime(time) : 'new time'}`} className="text-muted-foreground hover:text-destructive"
                    onClick={() => setTimes(times.filter((_, j) => j !== i))}><X /></Button>
                </div>)}
                {times.length < 24 && <Button type="button" variant="ghost" onClick={() => setTimes([...times, ''])}><Plus />Add time</Button>}
              </div>
              <p className="mt-1.5 text-muted-foreground">Compose suggests these when you schedule a post. Nothing is posted by itself.</p>
            </fieldset>
            <Label className={label}>Default caption<Textarea name="default_caption" maxLength={1000} defaultValue={brand.default_caption} className="font-normal" /></Label>
            <Label className={label}>Hashtags<Input name="hashtags" maxLength={300} defaultValue={brand.hashtags} className="font-normal" /></Label>
            <Label className={label}>Comment replies
              <NativeSelect name="status" className="w-full font-normal" defaultValue={brand.status}>
                <NativeSelectOption value="active">On, as set for each account in Comments</NativeSelectOption>
                <NativeSelectOption value="paused">Paused for this brand</NativeSelectOption>
              </NativeSelect>
            </Label>
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </div>
          <DialogFooter className="sticky bottom-0 m-0 px-5 sm:px-6">
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" aria-busy={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
          </DialogFooter>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>;
}
