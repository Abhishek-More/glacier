'use client';

import { ChevronRight, Ellipsis, Plus } from 'lucide-react';
import { useActionState } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { platform } from '../../lib/format';
import { disconnect, forget } from './actions';

const PROVIDERS = [
  ['facebook', 'Facebook Page', 'Connect a Page you manage'],
  ['instagram', 'Instagram', 'A professional account linked to a Facebook Page'],
  ['youtube', 'YouTube', 'Connect a channel with Google'],
] as const;

function Alert({ message }: { message: string }) {
  return message ? <p role="alert" className="text-[13px] text-destructive">{message}</p> : null;
}

/** Plain links: the sign-in happens on Google's or Meta's own page, then comes back here. */
export function Connect() {
  return <Dialog>
    <DialogTrigger render={<Button />}><Plus aria-hidden />New</DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[460px]">
      <DialogHeader><DialogTitle className="text-xl">New channel</DialogTitle></DialogHeader>
      <div className="flex flex-col gap-2">
        {PROVIDERS.map(([id, label, detail]) => <Button key={id} variant="outline" nativeButton={false} render={<a href={`/channels/connect/${id}`} />}
          className="h-auto justify-start gap-3.5 px-4 py-3.5 text-left whitespace-normal">
          <PlatformIcon identifier={id} size={28} />
          <span className="flex-1"><span className="block font-semibold">{label}</span><span className="block text-[13px] font-normal text-muted-foreground">{detail}</span></span>
          <ChevronRight className="text-muted-foreground" aria-hidden />
        </Button>)}
      </div>
    </DialogContent>
  </Dialog>;
}

export function Manage({ id, name, identifier, queued }: { id: string; name: string; identifier: string; queued: number }) {
  const [removeError, remove, removing] = useActionState(disconnect, '');
  const title = `${name} on ${platform(identifier).name}`;
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${title}`} className="text-muted-foreground" />}>
      <Ellipsis />
    </PopoverTrigger>
    <PopoverContent align="end" aria-label={`Manage ${title}`} className="w-[min(28rem,calc(100vw-2rem))] gap-0 p-0">
      <PopoverHeader className="border-b px-5 py-3">
        <PopoverTitle className="truncate font-semibold">{title}</PopoverTitle>
      </PopoverHeader>
      <div className="flex flex-col gap-2 border-b px-5 py-4">
        <Button variant="outline" nativeButton={false} render={<a href={`/channels/connect/${identifier}`} />}>Reconnect</Button>
        <p className="text-[13px] text-muted-foreground">Sign in with the same account to renew its access.</p>
      </div>
      <form action={remove} className="flex flex-col gap-3 px-5 py-4">
        <input type="hidden" name="id" value={id} />
        <div className="rounded-lg bg-destructive/10 px-3 py-2.5 text-destructive">
          <p className="font-semibold">Disconnecting signs this account out</p>
          <p>Its drafts, scheduled and failed posts are deleted{queued ? ` (${queued} scheduled in the next 30 days)` : ''}. Reconnecting won't restore them.</p>
        </div>
        <Label className="items-start leading-normal font-normal">
          <Checkbox name="confirm" required className="mt-0.5" />
          <span>I understand that {name}’s unpublished posts will be deleted.</span>
        </Label>
        <Button type="submit" variant="destructive" disabled={removing} aria-busy={removing}>Disconnect</Button>
        <Alert message={removeError} />
      </form>
    </PopoverContent>
  </Popover>;
}

export function Forget({ id }: { id: string }) {
  const [error, run, pending] = useActionState(forget, '');
  return <form action={run}>
    <input type="hidden" name="id" value={id} />
    <Button type="submit" variant="outline" disabled={pending}>Remove</Button>
    <Alert message={error} />
  </form>;
}
