'use client';

import { ChevronRight, Ellipsis, LoaderCircle, Plus, X } from 'lucide-react';
import { useActionState, useEffect, useId, useRef } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { platform } from '../../lib/format';
import { connect, disconnect, finishConnection, forget, reconnect } from './actions';

const PROVIDERS = [
  ['facebook', 'Facebook Page', 'Connect a Page you manage'],
  ['instagram-standalone', 'Instagram', 'Sign in directly with Instagram'],
  ['instagram', 'Instagram via Facebook', 'Use a professional account linked to a Facebook Page'],
  ['youtube', 'YouTube', 'Connect a channel with Google'],
] as const;

function Alert({ message }: { message: string }) {
  return message ? <p role="alert" className="text-[13px] text-danger">{message}</p> : null;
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
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, run, pending] = useActionState(connect, '');
  return <>
    <button className="btn btn-primary" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
      <Plus size={17} aria-hidden />New
    </button>
    <dialog ref={dialog} aria-labelledby="new-channel" onCancel={e => pending && e.preventDefault()}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(460px,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-2xl bg-white p-0 text-foreground shadow-[0_16px_54px_#0b152c2b,0_3px_10px_#0b152c12] backdrop:bg-[rgba(15,23,38,0.34)]">
      <div className="flex items-center justify-between px-5 pt-4 sm:px-6">
        <h2 id="new-channel" className="text-[21px] leading-7 font-[620] tracking-[-0.035em]">New channel</h2>
        <button aria-label="Close" disabled={pending} onClick={() => dialog.current?.close()}
          className="-mr-2 grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X size={20} /></button>
      </div>
      <form action={run} aria-busy={pending} className="flex flex-col gap-2 px-5 pt-4 pb-6 sm:px-6">
        {PROVIDERS.map(([id, label, detail]) => <button key={id} name="integration" value={id} disabled={pending}
          className="flex cursor-pointer items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left enabled:hover:border-accent/40 enabled:hover:bg-accent-soft disabled:opacity-60">
          <PlatformIcon identifier={id} size={28} />
          <span className="flex-1"><span className="block font-semibold">{label}</span><span className="block text-[13px] text-muted-foreground">{detail}</span></span>
          <ChevronRight size={17} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>)}
        {pending && <p role="status" className="flex items-center gap-2 pt-2"><LoaderCircle size={15} className="animate-spin" />Opening Postiz…</p>}
        <Alert message={error} />
      </form>
    </dialog>
  </>;
}

export function Manage({ id, name, identifier, queued }: { id: string; name: string; identifier: string; queued: number }) {
  const popover = useId();
  const [reauthError, reauth, reauthing] = useActionState(reconnect, '');
  const [removeError, remove, removing] = useActionState(disconnect, '');
  const title = `${name} on ${platform(identifier).name}`;
  return <>
    <button popoverTarget={popover} aria-label={`Manage ${title}`} className="grid size-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground">
      <Ellipsis size={18} />
    </button>
    <div id={popover} popover="auto" aria-label={`Manage ${title}`}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-xl border bg-white p-0 text-sm shadow-xl backdrop:bg-black/25">
      <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
        <p className="truncate font-semibold">{title}</p>
        <button popoverTarget={popover} className="btn">Close</button>
      </div>
      {PROVIDERS.some(([provider]) => provider === identifier) && <form action={reauth} className="flex flex-col gap-2 border-b px-5 py-4">
        <input type="hidden" name="id" value={id} />
        <button disabled={reauthing || removing} aria-busy={reauthing} className="btn">Reauthorize</button>
        <p className="text-[13px] text-muted-foreground">Sign in with the same account, then return to Channels.</p>
        <Alert message={reauthError} />
      </form>}
      <form action={remove} className="flex flex-col gap-3 px-5 py-4">
        <input type="hidden" name="id" value={id} />
        <div className="rounded-lg bg-danger-soft px-3 py-2.5 text-danger">
          <p className="font-semibold">Disconnect deletes this account from Postiz</p>
          <p>Postiz also deletes every scheduled post for it{queued ? ` (${queued} in the next 30 days)` : ''}. Reconnecting won't restore the posts.</p>
        </div>
        <label className="flex items-start gap-2">
          <input type="checkbox" name="confirm" required className="mt-0.5" />
          <span>I understand that {name} and its scheduled posts will be deleted.</span>
        </label>
        <button disabled={removing || reauthing} aria-busy={removing} className="btn text-danger">Disconnect</button>
        <Alert message={removeError} />
      </form>
    </div>
  </>;
}

export function Forget({ id }: { id: string }) {
  const [error, run, pending] = useActionState(forget, '');
  return <form action={run}>
    <input type="hidden" name="id" value={id} />
    <button disabled={pending} className="btn">Remove</button>
    <Alert message={error} />
  </form>;
}
