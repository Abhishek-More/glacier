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
import { saveBrand } from './actions';

const label = 'flex-col items-stretch gap-1.5';

export function Brands({ brands, open }: { brands: Brand[]; open: boolean }) {
  const [editing, edit] = useState<Brand | null>(null);
  return <>
    <ul className="divide-y">
      {brands.map(b => <li key={b.id} id={`brand-${b.id}`} className="flex scroll-mt-20 items-center gap-4 px-4 py-3.5 target:bg-tint md:px-5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2.5"><span className="truncate text-[15px] font-[570] tracking-[-0.02em]">{b.name}</span>
            {b.status === 'paused' && <Status tone="neutral">Replies paused</Status>}</p>
          <p className="truncate text-[13px] text-muted-foreground">{b.times.length ? b.times.map(clockTime).join(', ') : 'No usual posting times'}{b.hashtags && ` · ${b.hashtags}`}</p>
        </div>
        {open && <Button variant="outline" aria-label={`Edit ${b.name}`} onClick={() => edit(b)}>Edit</Button>}
      </li>)}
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
      <DialogHeader className="px-5 pt-5 sm:px-6"><DialogTitle className="text-xl">Edit brand</DialogTitle></DialogHeader>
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
                {times.map((time, i) => <div key={i} className="flex items-center rounded-lg border">
                  <Input type="time" required aria-label={`Posting time, ${zone}`} className="w-auto border-0" value={time}
                    onChange={e => setTimes(times.map((t, j) => i === j ? e.target.value : t))} />
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${time ? clockTime(time) : 'new time'}`} className="text-muted-foreground hover:text-destructive"
                    onClick={() => setTimes(times.filter((_, j) => j !== i))}><X /></Button>
                </div>)}
                {times.length < 24 && <Button type="button" variant="ghost" className="text-primary" onClick={() => setTimes([...times, ''])}><Plus />Add time</Button>}
              </div>
              <p className="mt-1.5 text-[13px] text-muted-foreground">Compose suggests these when you schedule a post. Nothing is posted by itself.</p>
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
          <DialogFooter className="sticky bottom-0 m-0 bg-muted px-5 sm:px-6">
            <DialogClose render={<Button type="button" variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" aria-busy={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
          </DialogFooter>
        </fieldset>
      </form>
    </DialogContent>
  </Dialog>;
}
