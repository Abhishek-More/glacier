'use client';

import { LoaderCircle, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import { ChannelCell, Status } from '../../components/bits';
import { When, useZone, type Item } from '../../components/posts';
import { cn } from '../../lib/utils';
import { changePost, refreshPublishing } from './actions';

type Kind = 'approve' | 'reschedule' | 'draft' | 'cancel' | 'retry';

const COPY: Record<Kind, { title: string; confirm: string; body: (item: Item) => string }> = {
  approve: { title: 'Approve post', confirm: 'Approve', body: i => `This post goes out on ${i.channel.name}.` },
  reschedule: { title: 'Reschedule post', confirm: 'Reschedule', body: i => `Pick a new time for ${i.channel.name}. Nothing else changes.` },
  draft: { title: 'Move to drafts', confirm: 'Move to drafts', body: i => `This post won't go out on ${i.channel.name} until it's approved again.` },
  cancel: { title: 'Cancel post', confirm: 'Cancel post', body: i => `This deletes the post for ${i.channel.name}. It can't be undone.` },
  retry: { title: 'Retry failed post', confirm: 'Retry', body: i => `Only ${i.channel.name} is retried. Posts that already went out elsewhere are left alone.` },
};

/** The furthest ahead the backend accepts a schedule. */
const YEAR = 365 * 86_400_000;
/** Local wall-clock value for <input type="datetime-local">. */
const local = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function PostActions({ item }: { item: Item }) {
  const [kind, setKind] = useState<Kind | null>(null);
  const [notice, setNotice] = useState('');
  if (item.busy) return <Status tone="warning">Updating · {item.busy}</Status>;
  const button = (k: Kind, label: string, primary?: boolean) => (
    <button type="button" onClick={() => { setNotice(''); setKind(k); }} aria-haspopup="dialog"
      className={cn('btn', primary && 'btn-primary', k === 'cancel' && 'text-danger')}>
      {label}<span className="sr-only">: {item.channel.name}, {item.video?.title ?? item.text}</span>
    </button>
  );
  return (
    <>
      {item.state === 'DRAFT' && <>{button('approve', 'Approve', true)}{button('cancel', 'Delete')}</>}
      {item.state === 'QUEUE' && <>{button('reschedule', 'Reschedule')}{button('draft', 'Move to drafts')}{button('cancel', 'Cancel')}</>}
      {item.state === 'ERROR' && !item.released && button('retry', 'Retry', true)}
      {notice && <p role="status" className="basis-full text-right text-[13px] text-success max-md:text-left">{notice}</p>}
      {kind && <Confirm kind={kind} item={item} onDone={message => { setKind(null); if (message) setNotice(message); }} />}
    </>
  );
}

function Confirm({ kind, item, onDone }: { kind: Kind; item: Item; onDone: (message?: string) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const zone = useZone();
  const future = Date.parse(item.date) > Date.now();
  const [now, setNow] = useState(kind === 'approve' && !future);
  const copy = COPY[kind];
  const [error, run, pending] = useActionState(async (_: string, form: FormData) => {
    let at: string | undefined;
    if (kind === 'reschedule' || (kind === 'approve' && !now)) {
      const ms = new Date(String(form.get('at'))).getTime();
      if (!(ms > Date.now())) return 'Pick a time in the future.';
      if (ms > Date.now() + YEAR) return 'Pick a time within the next year.';
      at = new Date(ms).toISOString();
    }
    const operation = kind === 'approve' ? (now ? 'publish' : 'schedule') : kind === 'reschedule' ? 'schedule' : kind;
    try {
      const result = await changePost({ id: item.id, date: item.date, operation, at });
      if (!result.ok) return result.message;
      router.refresh();
      onDone(result.message);
      return '';
    } catch {
      return 'The connection dropped before the change was confirmed. Refresh and check this post before trying again.';
    }
  }, '');
  useEffect(() => ref.current?.showModal(), []);

  return (
    <dialog ref={ref} aria-labelledby={`${item.id}-title`} onClose={() => onDone()} onCancel={e => pending && e.preventDefault()}
      className="m-auto w-[min(520px,calc(100vw-2rem))] rounded-[13px] border p-0 text-left shadow-xl backdrop:bg-black/30">
      <form action={run} className="flex flex-col gap-4 p-5">
        <h2 id={`${item.id}-title`} className="text-[17px] font-[610] tracking-[-0.026em]">{copy.title}</h2>
        <p className="text-muted-foreground">{copy.body(item)}</p>
        <div className="flex flex-col gap-3 rounded-lg border p-3 wrap-anywhere">
          <div className="flex items-center justify-between gap-3">
            <ChannelCell name={item.channel.name} picture={item.channel.picture} identifier={item.channel.identifier} />
            <Status tone={item.status[1]}>{item.status[0]}</Status>
          </div>
          <p className="text-[13px] text-muted-foreground">Currently <When value={item.date} /></p>
          {item.video && <Link href={`/videos/${item.video.id}`} className="font-[570] text-accent">{item.video.title}</Link>}
          {item.preview && <video src={item.preview} controls preload="metadata" playsInline className="max-h-72 w-full rounded-lg bg-black" />}
          <p className="max-h-40 overflow-y-auto text-[13px] whitespace-pre-line">{item.caption || 'No caption'}</p>
          {item.error && <p className="text-[13px] text-danger">{item.error}</p>}
        </div>
        {kind === 'approve' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 font-medium">When</legend>
            <label className="flex items-center gap-2"><input type="radio" name="when" checked={now} onChange={() => setNow(true)} /> Publish now</label>
            <label className="flex items-center gap-2"><input type="radio" name="when" checked={!now} onChange={() => setNow(false)} /> Schedule</label>
          </fieldset>
        )}
        {(kind === 'reschedule' || (kind === 'approve' && !now)) && (
          <label className="flex flex-col gap-1.5 font-medium">
            Publish at
            <input type="datetime-local" name="at" required className="field" min={local(Date.now())} max={local(Date.now() + YEAR)}
              defaultValue={local(future ? Date.parse(item.date) : Math.ceil(Date.now() / 3_600_000 + 1) * 3_600_000)} />
            <span className="text-xs font-normal text-muted-foreground">Your timezone: {zone}</span>
          </label>
        )}
        {error && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-[13px] text-danger">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" disabled={pending} onClick={() => ref.current?.close()}>Keep as is</button>
          <button className={cn('btn btn-primary', kind === 'cancel' && 'border-danger bg-danger hover:border-danger hover:bg-danger/90')} disabled={pending} aria-busy={pending}>
            {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
            {kind === 'approve' && now ? 'Publish now' : copy.confirm}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** Busts the Postiz cache, then re-renders. Unlocked sessions only. */
export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <>
      <button type="button" className="btn" disabled={pending} aria-busy={pending} onClick={() => start(async () => {
        try {
          await refreshPublishing();
          setError('');
          router.refresh();
        } catch {
          setError('Refresh failed. Try again in a minute.');
        }
      })}>
        <RefreshCw size={15} className={cn(pending && 'animate-spin')} aria-hidden />
        {pending ? 'Refreshing' : 'Refresh'}
      </button>
      {error && <p role="alert" className="text-[13px] text-danger">{error}</p>}
    </>
  );
}
