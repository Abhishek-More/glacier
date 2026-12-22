'use client';

import { ArrowUpRight, ChevronRight, Ellipsis, LoaderCircle, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { ChannelCell, Status } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { When, useZone, type Item, type Shared } from '../../components/posts';
import { platform } from '../../lib/format';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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

export function PostActions({ item, open, shared, time }: { item: Item; open: boolean; shared?: Shared | null; time?: boolean }) {
  const [kind, setKind] = useState<Kind | 'details' | null>(null);
  const [notice, setNotice] = useState('');
  const network = platform(item.channel.identifier).name;
  const title = `${network}, ${item.channel.name}, ${item.video?.title || item.text || 'No caption'}`;
  const button = (k: Kind, label: string) => (
    <Button onClick={() => { setNotice(''); setKind(k); }} aria-haspopup="dialog" className="text-[13px]"
      variant={k === 'approve' ? 'default' : k === 'cancel' || k === 'retry' ? 'destructive' : 'outline'}>
      {label}<span className="sr-only">: {title}</span>
    </Button>
  );
  const primary = item.url
    ? <Button variant="ghost" nativeButton={false} render={<a href={item.url} target="_blank" rel="noreferrer" />}>View post <ArrowUpRight /></Button>
    : !open || item.busy ? null
    : item.state === 'QUEUE' ? button('reschedule', 'Reschedule')
    : item.state === 'DRAFT' ? button('approve', 'Approve')
    : item.state === 'ERROR' && !item.released ? button('retry', 'Review failure') : null;
  return (
    <>
      {!shared && <div className="hidden @min-[820px]/main:block">{primary}</div>}
      <Button variant={shared ? 'outline' : 'ghost'} size={shared ? 'default' : 'icon-sm'} aria-label={`Post details: ${title}`}
        aria-haspopup="dialog" onClick={() => setKind('details')}
        className={shared ? 'h-auto min-h-8 max-w-full flex-wrap justify-start gap-1.5 px-2 py-1 text-xs @xl/main:text-[13px]'
          : 'text-muted-foreground @max-[820px]/main:after:absolute @max-[820px]/main:after:inset-0'}>
        {shared ? <>
          <PlatformIcon identifier={item.channel.identifier} size={18} />
          <span className="truncate">{network}{!shared.account && ` · ${item.channel.name}`}</span>
          {!shared.date && <span className="whitespace-normal text-muted-foreground"><When value={item.date} time={time} /></span>}
          {!shared.status && <Status tone={item.status[1]}>{item.status[0]}</Status>}
        </> : <><ChevronRight className="@min-[820px]/main:hidden" /><Ellipsis className="hidden @min-[820px]/main:block" /></>}
      </Button>
      {notice && <p role="status" className="absolute right-0 bottom-0 text-xs text-success">{notice}</p>}
      {kind === 'details' && <Dialog open onOpenChange={next => { if (!next) setKind(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
          <DialogHeader><DialogTitle>Post details</DialogTitle></DialogHeader>
          <PostPreview item={item} />
          <div className="flex flex-wrap justify-end gap-2">
            {item.busy && <Status tone="warning">Updating · {item.busy}</Status>}
            {open && !item.busy && item.state === 'QUEUE' && <>{button('draft', 'Move to drafts')}{button('cancel', 'Cancel post')}</>}
            {open && !item.busy && item.state === 'DRAFT' && button('cancel', 'Delete')}
            {primary}
          </div>
        </DialogContent>
      </Dialog>}
      {kind && kind !== 'details' && <Confirm kind={kind} item={item} onDone={message => { setKind(null); setNotice(message ?? ''); }} />}
    </>
  );
}

function PostPreview({ item }: { item: Item }) {
  return <div className="flex flex-col gap-3 rounded-lg border p-3 wrap-anywhere">
    <div className="flex items-center justify-between gap-3">
      <ChannelCell name={item.channel.name} picture={item.channel.picture} identifier={item.channel.identifier} />
      <Status tone={item.status[1]}>{item.status[0]}</Status>
    </div>
    <p className="text-[13px] text-muted-foreground"><When value={item.date} /></p>
    {item.video && <Link href={`/videos/${item.video.id}`} className="font-[570] text-primary">{item.video.title}</Link>}
    {item.preview && <video src={item.preview} controls preload="metadata" playsInline className="max-h-72 w-full rounded-lg bg-black" />}
    <p className="max-h-40 overflow-y-auto text-[13px] whitespace-pre-line">{item.caption || item.text || 'No caption'}</p>
    {item.error && <p className="text-[13px] text-destructive">{item.error}</p>}
  </div>;
}

function Confirm({ kind, item, onDone }: { kind: Kind; item: Item; onDone: (message?: string) => void }) {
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

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onDone(); }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto text-left sm:max-w-[520px]">
      <form action={run} className="contents">
        <DialogHeader>
          <DialogTitle className="text-[17px] font-[610] tracking-[-0.026em]">{copy.title}</DialogTitle>
          <DialogDescription>{copy.body(item)}</DialogDescription>
        </DialogHeader>
        <PostPreview item={item} />
        {kind === 'approve' && (
          <FieldSet className="gap-2">
            <FieldLegend variant="label">When</FieldLegend>
            <RadioGroup name="when" value={now ? 'now' : 'schedule'} onValueChange={value => setNow(value === 'now')}>
              <Label className="font-normal"><RadioGroupItem value="now" /> Publish now</Label>
              <Label className="font-normal"><RadioGroupItem value="schedule" /> Schedule</Label>
            </RadioGroup>
          </FieldSet>
        )}
        {(kind === 'reschedule' || (kind === 'approve' && !now)) && (
          <Field>
            <FieldLabel htmlFor={`${item.id}-at`}>Publish at</FieldLabel>
            <Input id={`${item.id}-at`} type="datetime-local" name="at" required min={local(Date.now())} max={local(Date.now() + YEAR)}
              defaultValue={local(future ? Date.parse(item.date) : Math.ceil(Date.now() / 3_600_000 + 1) * 3_600_000)} />
            <FieldDescription className="text-xs">Your timezone: {zone}</FieldDescription>
          </Field>
        )}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[13px] text-destructive">{error}</p>}
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="outline" />}>Keep as is</DialogClose>
          <Button type="submit" variant={kind === 'cancel' ? 'destructive' : 'default'} disabled={pending} aria-busy={pending}>
            {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
            {kind === 'approve' && now ? 'Publish now' : copy.confirm}
          </Button>
        </DialogFooter>
      </form>
      </DialogContent>
    </Dialog>
  );
}

/** Busts the Postiz cache, then re-renders. Unlocked sessions only. */
export function RefreshButton({ label }: { label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState('');
  return (
    <>
      <Button variant="ghost" className="text-xs text-muted-foreground" aria-label={`Refresh · ${label}`} disabled={pending} aria-busy={pending} onClick={() => start(async () => {
        try {
          await refreshPublishing();
          setError('');
          router.refresh();
        } catch {
          setError('Refresh failed. Try again in a minute.');
        }
      })}>
        <RefreshCw size={15} className={cn(pending && 'animate-spin')} aria-hidden />
        <span className="hidden md:inline">{pending ? 'Refreshing' : label}</span>
      </Button>
      {error && <p role="alert" className="text-[13px] text-destructive">{error}</p>}
    </>
  );
}
