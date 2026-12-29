'use client';

import { ArrowRight, Check, CircleAlert, Film, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { PlatformIcon } from '../components/platform-icon';
import { Button } from '../components/ui/button';
import { MAX_REPLY, type ChangeView, type Decision } from '../lib/chat';
import { platform } from '../lib/format';
import { cn } from '../lib/utils';
import { decide } from './chat-actions';

const BUTTON = 'max-md:h-10 max-md:px-4';

const Platforms = ({ list }: { list: string[] }) => <span className="flex shrink-0 items-center gap-2">{list.map((p, i) => <span key={i}>
  <PlatformIcon identifier={p} size={16} /><span className="sr-only">{platform(p).name}</span></span>)}</span>;

function Item({ item, only }: { item: NonNullable<ChangeView['items']>[number]; only: boolean }) {
  const change = item.to && <p className={cn('flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums', only && 'text-base')}>
    {item.from && <><s className="text-muted-foreground"><span className="sr-only">From </span>{item.from}</s><ArrowRight size={14} aria-label="to" className="text-muted-foreground" /></>}
    <strong className="font-semibold">{item.to}</strong>
    {item.day && <span className="text-sm text-muted-foreground">{item.day}</span>}
  </p>;
  return <div className={cn('text-sm', only ? 'space-y-3' : 'py-3')}>
    <div className="flex items-center gap-3">
      {item.preview !== undefined && <span className="grid h-11 w-15.5 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {item.preview ? <video src={`${item.preview}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" /> : <Film size={16} aria-hidden />}
      </span>}
      <div className="min-w-0 flex-1">
        <p className="font-medium">{item.title}</p>
        <div className="flex flex-wrap items-center gap-x-2.5 text-muted-foreground">{item.detail}{item.platforms && <Platforms list={item.platforms} />}</div>
        {!only && <div className="mt-0.5">{change}</div>}
      </div>
    </div>
    {only && change}
  </div>;
}

/** What happened, one line per result. Problems say why, and only what didn't work is tried again. */
function Receipt({ decision, onAgain, onUndo, busy }: { decision: Decision; onAgain?: () => void; onUndo?: () => void; busy: boolean }) {
  return <div className="divide-y rounded-lg border bg-card text-sm">
    {decision.results?.map((result, i) => <div key={i} className="flex min-h-11 items-center gap-3 px-4 py-2">
      {!result.ok && result.platforms ? <Platforms list={result.platforms} />
        : result.ok ? <Check size={16} aria-hidden className="shrink-0 text-muted-foreground" /> : <CircleAlert size={16} aria-hidden className="shrink-0 text-destructive" />}
      <p className="min-w-0 flex-1 wrap-anywhere"><span className={cn('font-medium', !result.ok && 'text-destructive')}>{result.text}</span>
        {result.detail && <span className="ml-2 text-muted-foreground">{result.detail}</span>}</p>
      {result.ok && result.platforms && <Platforms list={result.platforms} />}
      {result.href && <Link href={result.href} className="shrink-0 font-medium text-primary hover:underline">Open</Link>}
      {decision.undo && onUndo && <Button variant="ghost" className="-mr-2" disabled={busy} onClick={onUndo}>Undo</Button>}
    </div>)}
    {onAgain && <div className="px-4 py-2.5"><Button variant="outline" disabled={busy} aria-busy={busy} onClick={onAgain}>{busy && <LoaderCircle className="animate-spin" />}Try again</Button></div>}
  </div>;
}

/** One offered change. Nothing happens until its button is pressed. */
export function ChangeCard({ id, view, decision, onDecided }: { id: string; view: ChangeView; decision: Decision; onDecided: (decision: Decision) => void }) {
  const [pending, setPending] = useState<'confirm' | 'dismiss' | 'undo' | null>(null);
  const [problem, setProblem] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const { state } = decision;
  const busy = pending !== null || state === 'working';
  const reply = decision.reply ?? view.reply;

  // The pressed button is gone once the card changes, so keep the keyboard where it was.
  useEffect(() => {
    if (!pressed.current || pending) return;
    pressed.current = false;
    if (document.activeElement === document.body) card.current?.focus({ preventScroll: true });
  }, [pending, state]);

  async function choose(choice: 'confirm' | 'dismiss' | 'undo') {
    if (busy) return;
    pressed.current = true;
    setPending(choice);
    setProblem('');
    try {
      const next = await decide({ id, choice, ...(choice === 'confirm' && draft !== null && { reply: draft }) });
      if ('error' in next) return setProblem(next.error);
      setDraft(null);
      onDecided(next);
    } catch {
      setProblem('The connection dropped before this was confirmed. Reload the page to see what happened.');
    } finally {
      setPending(null);
    }
  }

  const name = view.comment?.body ?? view.items?.map(i => i.title).join(', ') ?? view.rows?.map(r => r.label).join(', ');
  if (state === 'dismissed' || state === 'replaced') {
    return <div ref={card} tabIndex={-1} className="fade truncate text-sm text-muted-foreground outline-none">{state === 'dismissed' ? 'Left as is' : 'Replaced by a newer card'}: {name}</div>;
  }
  if (state === 'done' || (state === 'failed' && decision.results)) {
    return <div ref={card} tabIndex={-1} role="status" className="rise outline-none">
      <Receipt decision={decision} busy={busy} onUndo={() => choose('undo')} onAgain={state === 'failed' ? () => choose('confirm') : undefined} />
      {problem && <p role="alert" className="mt-2 text-sm text-destructive">{problem}</p>}
    </div>;
  }
  const { items = [], rows, comment, text, note } = view;
  return <div ref={card} tabIndex={-1} role="group" aria-label={view.confirm} className="rise rounded-lg border bg-card outline-none">
    <div className="space-y-3 p-4">
      {comment && <div className="flex items-start gap-3">
        <PlatformIcon identifier={comment.platform} size={16} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm text-muted-foreground">{comment.title}</p>
          <p className="font-medium wrap-anywhere whitespace-pre-wrap">{comment.body}</p>
          {reply !== undefined && <div className="mt-3">
            <p className="text-xs font-medium text-muted-foreground">Your reply</p>
            {draft === null ? <p className="wrap-anywhere whitespace-pre-wrap">{reply}</p>
              : <textarea autoFocus value={draft} maxLength={MAX_REPLY} aria-label="Your reply" onChange={e => setDraft(e.target.value)} disabled={busy}
                onFocus={e => e.target.setSelectionRange(draft.length, draft.length)}
                onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); setDraft(null); } }}
                className="mt-1 field-sizing-content min-h-16 w-full resize-none rounded-lg border border-input bg-background px-3 py-2 outline-none focus:border-ring" />}
          </div>}
        </div>
      </div>}
      {items.length > 1 ? <div className="-my-3 divide-y">{items.map((item, i) => <Item key={i} item={item} only={false} />)}</div> : items.map(item => <Item key={item.title} item={item} only />)}
      {rows && <dl className="space-y-2 text-sm">{rows.map(row => <div key={row.label} className="grid gap-x-4 @xl/main:grid-cols-[11rem_1fr]">
        <dt className="text-muted-foreground">{row.label}</dt>
        <dd className="wrap-anywhere">{row.from && <><s className="text-muted-foreground"><span className="sr-only">From </span>{row.from}</s><ArrowRight size={14} aria-label="to" className="mx-2 inline text-muted-foreground" /></>}
          <strong className="font-semibold">{row.to}</strong></dd>
      </div>)}</dl>}
      {text && <p tabIndex={0} className="max-h-56 overflow-y-auto overscroll-y-contain wrap-anywhere whitespace-pre-wrap text-muted-foreground">{text}</p>}
      {note && <p className="text-sm text-muted-foreground">{note}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2 border-t px-4 py-3">
      <Button className={BUTTON} variant={view.danger ? 'destructive' : 'default'} disabled={busy || draft?.trim() === ''} aria-busy={busy} onClick={() => choose('confirm')}>
        {(pending === 'confirm' || state === 'working') && <LoaderCircle className="animate-spin" aria-hidden />}{view.confirm}</Button>
      {reply !== undefined && draft === null && <Button className={BUTTON} variant="outline" disabled={busy} onClick={() => setDraft(reply)}>Edit</Button>}
      <Button className={BUTTON} variant="ghost" disabled={busy} onClick={() => draft === null ? choose('dismiss') : setDraft(null)}>{draft === null ? view.dismiss : 'Cancel'}</Button>
      {problem && <p role="alert" className="w-full text-sm text-destructive">{problem}</p>}
    </div>
  </div>;
}
