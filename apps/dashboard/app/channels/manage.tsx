'use client';

import { ChevronRight, Ellipsis, LoaderCircle, Plus } from 'lucide-react';
import { useActionState, useEffect, useRef, useState } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { platform } from '../../lib/format';
import { connect, disconnect, finishConnection, forget, reconnect } from './actions';

const PROVIDERS = [
  ['facebook', 'Facebook Page', 'Connect a Page you manage'],
  ['instagram-standalone', 'Instagram', 'Sign in directly with Instagram'],
  ['instagram', 'Instagram via Facebook', 'Use a professional account linked to a Facebook Page'],
  ['youtube', 'YouTube', 'Connect a channel with Google'],
] as const;

function Alert({ message }: { message: string }) {
  return message ? <p role="alert" className="text-[13px] text-destructive">{message}</p> : null;
}

export function FinishConnection() {
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void finishConnection();
  }, []);
  return <p role="status" className="text-muted-foreground">Loading channels…</p>;
}

export function Connect() {
  const [open, setOpen] = useState(false);
  const [error, run, pending] = useActionState(connect, '');
  // Closing is refused while Postiz is being opened.
  return <Dialog open={open} onOpenChange={next => !pending && setOpen(next)}>
    <DialogTrigger render={<Button />}><Plus aria-hidden />New</DialogTrigger>
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-[460px]">
      <DialogHeader><DialogTitle className="text-xl">New channel</DialogTitle></DialogHeader>
      <form action={run} aria-busy={pending} className="flex flex-col gap-2">
        {PROVIDERS.map(([id, label, detail]) => <Button key={id} type="submit" variant="outline" name="integration" value={id} disabled={pending}
          className="h-auto justify-start gap-3.5 px-4 py-3.5 text-left whitespace-normal">
          <PlatformIcon identifier={id} size={28} />
          <span className="flex-1"><span className="block font-semibold">{label}</span><span className="block text-[13px] font-normal text-muted-foreground">{detail}</span></span>
          <ChevronRight className="text-muted-foreground" aria-hidden />
        </Button>)}
        {pending && <p role="status" className="flex items-center gap-2 pt-2"><LoaderCircle size={15} className="animate-spin" />Opening Postiz…</p>}
        <Alert message={error} />
      </form>
    </DialogContent>
  </Dialog>;
}

export function Manage({ id, name, identifier, queued }: { id: string; name: string; identifier: string; queued: number }) {
  const [reauthError, reauth, reauthing] = useActionState(reconnect, '');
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
      {PROVIDERS.some(([provider]) => provider === identifier) && <form action={reauth} className="flex flex-col gap-2 border-b px-5 py-4">
        <input type="hidden" name="id" value={id} />
        <Button type="submit" variant="outline" disabled={reauthing || removing} aria-busy={reauthing}>Reauthorize</Button>
        <p className="text-[13px] text-muted-foreground">Sign in with the same account, then return to Channels.</p>
        <Alert message={reauthError} />
      </form>}
      <form action={remove} className="flex flex-col gap-3 px-5 py-4">
        <input type="hidden" name="id" value={id} />
        <div className="rounded-lg bg-destructive/10 px-3 py-2.5 text-destructive">
          <p className="font-semibold">Disconnect deletes this account from Postiz</p>
          <p>Postiz also deletes every scheduled post for it{queued ? ` (${queued} in the next 30 days)` : ''}. Reconnecting won't restore the posts.</p>
        </div>
        <Label className="items-start leading-normal font-normal">
          <Checkbox name="confirm" required className="mt-0.5" />
          <span>I understand that {name} and its scheduled posts will be deleted.</span>
        </Label>
        <Button type="submit" variant="destructive" disabled={removing || reauthing} aria-busy={removing}>Disconnect</Button>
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
