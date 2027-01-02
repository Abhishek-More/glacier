'use client';

import { ArrowRightLeft, Ellipsis, Plus, RefreshCw, Unplug } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { Message } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '../../components/ui/dropdown-menu';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group';
import { count, platform, postsOnly } from '../../lib/format';
import type { Choice } from '../../lib/connections';
import { cn } from '../../lib/utils';
import { chooseAccount, createBrand, deleteBrand, disconnect, forget, moveChannel, renameBrand } from './actions';
import { connectHref, OUTCOMES } from './connection';

const UNCONFIRMED = 'This could not be confirmed. Reload the page before trying again.';

/** A window with a form. `submit` returns a problem to show, or '' once it's done. It can't be closed while that runs. */
function FormDialog({ title, button, danger, close, submit, children }: {
  title: string; button: string; danger?: boolean; close: () => void; submit: (form: FormData) => Promise<React.ReactNode>; children: React.ReactNode;
}) {
  const [problem, setProblem] = useState<React.ReactNode>('');
  const [pending, start] = useTransition();
  return <Dialog open onOpenChange={open => !open && !pending && close()}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
      <DialogHeader><DialogTitle className="pr-8">{title}</DialogTitle></DialogHeader>
      <form className="contents" onSubmit={event => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        setProblem('');
        start(async () => {
          const result = await submit(form).catch(() => UNCONFIRMED);
          if (result) return setProblem(result);
          close();
        });
      }}>
        <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">{children}<Message>{problem}</Message></fieldset>
        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" disabled={pending} />}>Cancel</DialogClose>
          <Button type="submit" variant={danger ? 'destructive' : 'default'} disabled={pending} aria-busy={pending}>{button}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

const NameField = ({ name }: { name?: string }) => <Label className="flex-col items-stretch gap-1.5">Name
  <Input name="name" required maxLength={80} autoFocus autoComplete="off" defaultValue={name} className="font-normal" /></Label>;

export function NewBrand() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return <>
    <Button onClick={() => setOpen(true)}><Plus aria-hidden />New brand</Button>
    {open && <FormDialog title="New brand" button="Create brand" close={() => setOpen(false)} submit={async form => {
      const made = await createBrand(form);
      if ('problem' in made) return made.problem;
      router.push(`/brands/${made.id}`);
      return '';
    }}>
      <NameField />
      <p className="text-muted-foreground">Next, you’ll connect its channels.</p>
    </FormDialog>}
  </>;
}

export function Rename({ brand }: { brand: { id: string; name: string } }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="ghost" onClick={() => setOpen(true)}>Rename</Button>
    {open && <FormDialog title="Rename brand" button="Save name" close={() => setOpen(false)} submit={form => {
      form.set('brand', brand.id);
      return renameBrand(form);
    }}><NameField name={brand.name} /></FormDialog>}
  </>;
}

export function DeleteBrand({ brand, disabled }: { brand: { id: string; name: string }; disabled: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" disabled={disabled} onClick={() => setOpen(true)}>Delete</Button>
    {open && <FormDialog title={`Delete ${brand.name}?`} button="Delete brand" danger close={() => setOpen(false)} submit={async () => {
      const { problem, href } = await deleteBrand(brand.id);
      if (!problem) router.replace('/brands');
      return href ? <>{problem} <Link href={href} className="font-medium text-primary hover:underline">See its videos</Link></> : problem;
    }}><p>Its caption, hashtags, posting times and saved replies are deleted. This can’t be undone.</p></FormDialog>}
  </>;
}

/** Lists the platforms a brand has no channel on yet. `look` is a plus after the icons of its channels, a plus with words, or an outlined button. */
export function ConnectMenu({ brand, platforms, look }: { brand: { id: string; name: string }; platforms: string[]; look: 'icon' | 'text' | 'button' }) {
  if (!platforms.length) return null;
  return <DropdownMenu>
    {/* In the list of brands, it sits above the link that covers the row. */}
    <DropdownMenuTrigger render={<Button variant={look === 'button' ? 'outline' : 'ghost'} size={look === 'icon' ? 'icon' : 'default'} aria-label={`Connect a channel to ${brand.name}`}
      className={cn('relative z-10', look !== 'button' && 'text-muted-foreground', look === 'text' && '-ml-2')} />}>
      <Plus aria-hidden />{look !== 'icon' && 'Connect a channel'}
    </DropdownMenuTrigger>
    <DropdownMenuContent align={look === 'button' ? 'end' : 'start'} className="w-56">
      <DropdownMenuGroup>
        <DropdownMenuLabel>Connect to {brand.name}</DropdownMenuLabel>
        {platforms.map(key => <DropdownMenuItem key={key} render={<a href={connectHref(key, { brand: brand.id })} />}><PlatformIcon identifier={key} size={16} />{platform(key).name}</DropdownMenuItem>)}
      </DropdownMenuGroup>
    </DropdownMenuContent>
  </DropdownMenu>;
}

export type Place = { id: string; name: string; /** It already has a channel on this platform. */ full: boolean };
type Channel = { id: string; label: string; platform: string };

function MoveDialog({ channel, places, close }: { channel: Channel; places: Place[]; close: () => void }) {
  const [choice, setChoice] = useState(places.some(p => !p.full) ? '' : 'new');
  return <FormDialog title={`Move ${channel.label}`} button="Move channel" close={close} submit={form => {
    form.set('id', channel.id);
    return moveChannel(form);
  }}>
    <Label className="flex-col items-stretch gap-1.5">Brand
      <NativeSelect name="brand" required className="w-full font-normal" value={choice} onChange={e => setChoice(e.target.value)}>
        <NativeSelectOption value="" disabled>Choose a brand</NativeSelectOption>
        {places.map(p => <NativeSelectOption key={p.id} value={p.id} disabled={p.full}>{p.name}{p.full && ` (already has ${platform(channel.platform).name})`}</NativeSelectOption>)}
        <NativeSelectOption value="new">New brand…</NativeSelectOption>
      </NativeSelect>
    </Label>
    {choice === 'new' && <NameField />}
    <p className="text-muted-foreground">Its scheduled posts go with it.{!postsOnly(channel.platform) && ' From then on it uses that brand’s comment settings.'}</p>
  </FormDialog>;
}

/** Its own button, where a channel has to be moved. */
export function Move({ channel, places }: { channel: Channel; places: Place[] }) {
  const [open, setOpen] = useState(false);
  return <>
    <Button variant="outline" aria-label={`Move ${channel.label}`} onClick={() => setOpen(true)}>Move</Button>
    {open && <MoveDialog channel={channel} places={places} close={() => setOpen(false)} />}
  </>;
}

/** Editors can move a channel. `owner` adds signing in again and disconnecting. */
export function ChannelMenu({ channel, places, queued, owner }: { channel: Channel; places: Place[]; queued: number; owner: boolean }) {
  const [open, setOpen] = useState<'move' | 'disconnect' | null>(null);
  const close = () => setOpen(null);
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${channel.label}`} />}><Ellipsis /></DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {owner && <DropdownMenuItem render={<a href={connectHref(channel.platform, { channel: channel.id })} />}><RefreshCw />Reconnect</DropdownMenuItem>}
        <DropdownMenuItem onClick={() => setOpen('move')}><ArrowRightLeft />Move to another brand</DropdownMenuItem>
        {owner && <DropdownMenuItem onClick={() => setOpen('disconnect')}><Unplug />Disconnect</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
    {open === 'move' && <MoveDialog channel={channel} places={places} close={close} />}
    {open === 'disconnect' && <FormDialog title={`Disconnect ${channel.label}?`} button="Disconnect" danger close={close} submit={form => {
      form.set('id', channel.id);
      return disconnect('', form);
    }}>
      <p>Its drafts, scheduled and failed posts are deleted{queued ? `, including ${count(queued, 'scheduled post')}` : ''}. Reconnecting won’t restore them.</p>
      <Label className="items-start leading-normal font-normal">
        <Checkbox name="confirm" required className="mt-0.5" />
        <span>I understand that its unpublished posts will be deleted.</span>
      </Label>
    </FormDialog>}
  </>;
}

/** Clears a channel whose account is gone, so another can take its place. */
export function Forget({ id }: { id: string }) {
  const [problem, run, pending] = useActionState(forget, '');
  return <form action={run} className="flex flex-wrap items-center justify-end gap-2">
    <input type="hidden" name="id" value={id} />
    <Message>{problem}</Message>
    <Button type="submit" variant="outline" disabled={pending} aria-busy={pending}>Remove</Button>
  </form>;
}

const NOUN: Record<string, string> = { facebook: 'Page', instagram: 'Instagram account' };

/** A sign-in that covers several accounts, of which one can be this brand's. */
export function Pick({ brand, platform: network, choices }: { brand: { id: string; name: string }; platform: string; choices: Choice[] }) {
  const router = useRouter();
  const [choice, setChoice] = useState(choices.find(c => !c.usedBy && c.name.trim().toLowerCase() === brand.name.toLowerCase())?.id ?? '');
  const noun = NOUN[network] ?? 'channel';
  const page = `/brands/${brand.id}`;
  return <FormDialog title={`Which ${noun} is ${brand.name}?`} button="Connect" close={() => router.replace(page, { scroll: false })} submit={async () => {
    if (!choice) return `Choose one ${noun}.`;
    const result = await chooseAccount(network, brand.id, choice);
    if (result !== 'saved') return OUTCOMES.get(result) ?? UNCONFIRMED;
    return '';
  }}>
    <RadioGroup value={choice} onValueChange={value => setChoice(String(value))} aria-label={noun} className="gap-0 divide-y overflow-hidden rounded-lg border border-input">
      {choices.map(c => <label key={c.id} className={cn('flex min-h-13 items-center gap-3 px-3 py-2', c.usedBy ? 'text-muted-foreground' : 'cursor-pointer hover:bg-muted/60', c.id === choice && 'bg-muted')}>
        <RadioGroupItem value={c.id} disabled={!!c.usedBy} />
        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.name}</span>
          {c.handle && <span className="block truncate text-xs text-muted-foreground">@{c.handle}</span>}</span>
        {c.usedBy && <span className="shrink-0">Used by {c.usedBy}</span>}
      </label>)}
    </RadioGroup>
    <p className="text-muted-foreground">Only the one you choose is connected.</p>
  </FormDialog>;
}
