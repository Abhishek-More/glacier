'use client';

import { Ellipsis, UserPlus } from 'lucide-react';
import { useActionState, type ReactNode } from 'react';
import { Message, Status } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '../../components/ui/popover';
import { ago } from '../../lib/format';
import type { Result } from './actions';

// What Team and People share.

/** `children` go between the address and the button. */
export function Invite({ title, detail, action, children }: { title: string; detail: string; action: (last: Result, form: FormData) => Promise<Result>; children?: ReactNode }) {
  const [result, run, pending] = useActionState(action, null);
  return <section className="rounded-lg border bg-card p-4">
    <h2 className="text-base font-semibold">{title}</h2>
    <p className="mt-1 text-muted-foreground">{detail} Use the address of their Google account.</p>
    <form action={run} className="mt-4 flex max-w-2xl flex-wrap gap-2">
      <Input name="email" type="email" required maxLength={254} aria-label="Google account address" placeholder="name@gmail.com" className="min-w-52 flex-1" />
      {children}
      <Button type="submit" disabled={pending} aria-busy={pending}><UserPlus />Invite</Button>
    </form>
    <Message ok={result?.ok} className="mt-3">{result?.text}</Message>
  </section>;
}

export const Joined = ({ joined, invited }: { joined: Date | null; invited: Date }) => <Status>{joined ? `Joined ${ago(joined)}` : `Invited ${ago(invited)}`}</Status>;

/** The menu at the end of someone's row. */
export function Manage({ email, children }: { email: string; children: ReactNode }) {
  return <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label={`Manage ${email}`} />}><Ellipsis /></PopoverTrigger>
    <PopoverContent align="end" className="w-[min(26rem,calc(100vw-2rem))] gap-0 p-0">
      <PopoverHeader className="border-b px-4 py-3"><PopoverTitle className="truncate font-semibold">{email}</PopoverTitle></PopoverHeader>
      {children}
    </PopoverContent>
  </Popover>;
}

/** Someone who has signed in loses something, so removing them takes a tick. `warning` says what. */
export function Remove({ id, joined, action, label, warning }: { id: string; joined: boolean; action: (last: string, form: FormData) => Promise<string>; label: string; warning: string }) {
  const [error, run, pending] = useActionState(action, '');
  return <form action={run} className="flex flex-col gap-3 p-4">
    <input type="hidden" name="id" value={id} />
    {joined ? <>
      <p>{warning}</p>
      <Label className="items-start leading-normal font-normal"><Checkbox name="confirm" required className="mt-0.5" /><span>I understand this can’t be undone.</span></Label>
    </> : <><input type="hidden" name="confirm" value="on" /><p>They haven’t signed in yet, so nothing is lost.</p></>}
    <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending}>{joined ? label : 'Cancel invite'}</Button>
    <Message>{error}</Message>
  </form>;
}

/** `children` add to it. */
export const SignInNote = ({ address, children }: { address: string; children?: ReactNode }) => <p className="text-muted-foreground">
  Glacier doesn’t email invites. Send people to <span className="font-medium text-foreground">{address}</span>, where they sign in with Google.{children}</p>;
