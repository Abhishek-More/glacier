'use client';

import { useActionState } from 'react';
import { Button } from '../../../components/ui/button';
import { Input } from '../../../components/ui/input';
import { Label } from '../../../components/ui/label';
import { removeMeta, saveMeta } from '../actions';

const Problem = ({ children }: { children: string }) => children ? <p role="alert" className="text-destructive">{children}</p> : null;

export function Keys() {
  const [{ id, problem }, run, pending] = useActionState(saveMeta, { id: '', problem: '' });
  return <form action={run} className="flex max-w-md flex-col gap-3">
    <Label className="flex-col items-stretch gap-1.5">App ID
      <Input name="app_id" required inputMode="numeric" autoComplete="off" defaultValue={id} placeholder="Numbers only" className="font-normal" />
    </Label>
    <Label className="flex-col items-stretch gap-1.5">App secret
      <Input name="app_secret" type="password" required autoComplete="new-password" placeholder="32 letters and numbers" className="font-normal" />
    </Label>
    <p className="text-[13px] text-muted-foreground">
      By saving, you ask Glacier to run this app for you as your service provider. Glacier agrees to use it only for your accounts, to follow{' '}
      <a href="https://developers.facebook.com/terms/" target="_blank" rel="noreferrer" className="underline">Meta’s Platform Terms</a> and to delete the secret when you remove the app.
      The secret is encrypted before it’s stored.
    </p>
    <Button type="submit" size="lg" disabled={pending} aria-busy={pending} className="self-start">{pending ? 'Checking with Meta…' : 'Save'}</Button>
    <Problem>{problem}</Problem>
  </form>;
}

export function RemoveApp() {
  const [problem, run, pending] = useActionState(removeMeta, '');
  return <form action={run} className="flex flex-col items-start gap-2">
    <p>Removing the app deletes its secret from Glacier and signs out your Facebook and Instagram accounts. Scheduled posts to them won’t go out until you connect again.</p>
    <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending}>Remove app</Button>
    <Problem>{problem}</Problem>
  </form>;
}
