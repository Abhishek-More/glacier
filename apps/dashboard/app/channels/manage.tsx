'use client';

import { ChevronRight, Ellipsis, Plus } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { changeBrand, disconnect, forget } from './actions';

const PROVIDERS = [
  ['facebook', 'Facebook Page', 'Connect a Page you manage'],
  ['instagram', 'Instagram', 'A professional account linked to a Facebook Page'],
  ['youtube', 'YouTube', 'Connect a channel with Google'],
] as const;

function Alert({ message, className }: { message: string; className?: string }) {
  return message ? <p role="alert" className={cn('text-destructive', className)}>{message}</p> : null;
}

/** Plain links: the sign-in happens on Google's or Meta's own page, then comes back here. `guide` is for customers, who bring their own Meta app. */
export function Connect({ guide }: { guide: boolean }) {
  return <Dialog>
    <DialogTrigger render={<Button />}><Plus aria-hidden />New</DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[460px]">
      <DialogHeader><DialogTitle>New channel</DialogTitle></DialogHeader>
      <div className="flex flex-col gap-2">
        {PROVIDERS.map(([id, label, detail]) => <Button key={id} variant="outline" nativeButton={false} render={<a href={`/channels/connect/${id}`} />}
          className="h-auto justify-start gap-3 rounded-lg px-3 py-2.5 text-left whitespace-normal">
          <PlatformIcon identifier={id} size={20} />
          <span className="flex-1"><span className="block">{label}</span><span className="block font-normal text-muted-foreground">{detail}</span></span>
          <ChevronRight className="text-muted-foreground" aria-hidden />
        </Button>)}
      </div>
      {guide && <p className="text-muted-foreground">Facebook and Instagram need a one-time setup with Meta. <Link href="/channels/meta" className="text-primary underline underline-offset-2">Open the guide</Link></p>}
    </DialogContent>
  </Dialog>;
}

type Brand = { id: string; name: string };

function BrandForm({ id, brand, brands, last }: { id: string; brand?: string; brands: Brand[]; last: boolean }) {
  const [error, run, pending] = useActionState(changeBrand, '');
  const [choice, choose] = useState(brand ?? (brands.length ? '' : 'new'));
  return <form action={run} className={cn('flex flex-col gap-2 p-4', !last && 'border-b')}>
    <input type="hidden" name="id" value={id} />
    <Label className="flex-col items-stretch gap-1.5">Brand
      <NativeSelect name="brand" required className="w-full font-normal" value={choice} onChange={e => choose(e.target.value)}>
        {!brand && !!brands.length && <NativeSelectOption value="" disabled>Choose a brand</NativeSelectOption>}
        {brands.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
        <NativeSelectOption value="new">New brand…</NativeSelectOption>
      </NativeSelect>
    </Label>
    {choice === 'new' && <Input name="name" required maxLength={80} aria-label="Brand name" placeholder="Brand name" />}
    {choice !== (brand ?? '') && <Button type="submit" disabled={pending || !choice} aria-busy={pending}>Save brand</Button>}
    <p className="text-muted-foreground">A brand groups accounts for posting, comments and analytics.</p>
    <Alert message={error} />
  </form>;
}

/** Editors choose the brand. `owner` adds signing in again and disconnecting. */
export function Manage({ id, name, identifier, queued, brand, brands, owner }: { id: string; name: string; identifier: string; queued: number; brand?: string; brands: Brand[]; owner: boolean }) {
  const [removeError, remove, removing] = useActionState(disconnect, '');
  const title = `${name} on ${platform(identifier).name}`;
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${title}`} data-nav-row />}>
      <Ellipsis />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label={`Manage ${title}`} className="w-[min(28rem,calc(100vw-2rem))] gap-0 p-0">
      <PopoverHeader className="border-b px-4 py-3">
        <PopoverTitle className="truncate">{title}</PopoverTitle>
      </PopoverHeader>
      <BrandForm key={brand} id={id} brand={brand} brands={brands} last={!owner} />
      {owner && <>
        <div className="flex flex-col gap-2 border-b p-4">
          <Button variant="outline" nativeButton={false} render={<a href={`/channels/connect/${identifier}`} />}>Reconnect</Button>
          <p className="text-muted-foreground">Sign in with the same account to renew its access.</p>
        </div>
        <form action={remove} className="flex flex-col gap-3 p-4">
          <input type="hidden" name="id" value={id} />
          <div className="rounded-lg bg-destructive/10 px-3 py-2.5 text-destructive">
            <p className="font-medium">Disconnecting signs this account out</p>
            <p>Its drafts, scheduled and failed posts are deleted{queued ? ` (${queued} scheduled in the next 30 days)` : ''}. Reconnecting won't restore them.</p>
          </div>
          <Label className="items-start leading-normal font-normal">
            <Checkbox name="confirm" required className="mt-0.5" />
            <span>I understand that {name}’s unpublished posts will be deleted.</span>
          </Label>
          <Button type="submit" variant="destructive" disabled={removing} aria-busy={removing}>Disconnect</Button>
          <Alert message={removeError} />
        </form>
      </>}
    </PopoverContent>
  </Popover>;
}

export function Forget({ id }: { id: string }) {
  const [error, run, pending] = useActionState(forget, '');
  return <form action={run} className="flex flex-col items-end">
    <input type="hidden" name="id" value={id} />
    <Button type="submit" variant="ghost" disabled={pending} data-nav-row>Remove</Button>
    <Alert message={error} className="w-max max-w-52 pb-2 text-right whitespace-normal" />
  </form>;
}
