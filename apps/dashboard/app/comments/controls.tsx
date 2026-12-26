'use client';

import { Archive, ArrowLeft, ArrowRight, Check, Clock, Globe, Pause, Play, Reply, Send, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState } from 'react';
import { LocalTime, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import type { Account, Mode, State } from '../../lib/comments';
import { cn } from '../../lib/utils';
import { ago, platform } from '../../lib/format';
import { moderate, saveSettings, setCommentsPaused, type Result } from './actions';

export function Note({ result }: { result: Result }) {
  return result && <p role="status" className={result.ok ? 'text-success' : 'text-destructive'}>{result.text}</p>;
}

export function PauseComments({ paused }: { paused: boolean }) {
  const [result, run, pending] = useActionState(setCommentsPaused, null);
  return <form action={run} className="flex flex-wrap items-center justify-end gap-2">
    <input type="hidden" name="paused" value={String(!paused)} />
    {result && !result.ok && <span role="alert" className="text-[13px] text-destructive">{result.text}</span>}
    <Button type="submit" size="lg" variant={paused ? 'default' : 'outline'} disabled={pending} aria-busy={pending}>
      {paused ? <Play /> : <Pause />}{paused ? 'Resume comments' : 'Pause comments'}
    </Button>
  </form>;
}

/** Loads the next page once the end of the scrolling list is near. Still a link, for keyboards and retries. */
export function LoadMore({ href }: { href: string }) {
  const router = useRouter();
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const link = ref.current!;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) router.replace(href, { scroll: false });
    }, { root: link.parentElement, rootMargin: '600px' });
    observer.observe(link);
    return () => observer.disconnect();
  }, [router, href]);
  return <Link ref={ref} href={href} replace scroll={false} prefetch={false} className="flex h-14 items-center justify-center text-[13px] text-muted-foreground hover:text-foreground">Load more</Link>;
}

type Selection = { id: string; state: State; draft: string; answered: boolean; account: string; platform: string; channel: string; live: boolean; restore: string };
type Notice = { text: string; error?: boolean; undo?: { id: string; version: string; restore: string } };
type Saved = { topic: string; text: string };

/** The open comment. Everyone can read it; only an `editor` can answer or move it. `saved` is what they can start a reply from. */
export function CommentActions({ selected, open, editor, saved, back, label, advance, pager, children }: {
  selected?: Selection; open: boolean; editor: boolean; saved: Saved[]; back: string; label: string; advance: string; pager: React.ReactNode; children: React.ReactNode;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [, run, pending] = useActionState(async (_: void, data: FormData) => {
    const result = await moderate(data);
    if (!result?.ok) {
      setNotice({ text: result?.text ?? 'Could not update comment.', error: true });
      return;
    }
    if (selected && result.version) {
      setNotice({ text: `${selected.account} reply queued`, undo: { id: selected.id, version: result.version, restore: selected.restore } });
      router.replace(advance, { scroll: false });
      return;
    }
    setNotice({ text: result.text });
    if (data.get('move') === 'undo' && notice?.undo) router.replace(notice.undo.restore, { scroll: false });
    if (data.get('move') === 'ignore') router.replace(advance, { scroll: false });
  }, undefined);
  useEffect(() => {
    if (!notice || notice.error || pending) return;
    const timer = setTimeout(() => setNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [notice, pending]);

  // Stepping through comments can move past the visible part of the list.
  const selectedId = open ? selected?.id : undefined;
  useEffect(() => {
    if (selectedId) document.getElementById(`comment-${selectedId}`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const toast = notice && <form action={run} role={notice.error ? 'alert' : 'status'}
    className="z-10 mx-auto flex w-fit max-w-[94%] shrink-0 items-center gap-3 rounded-lg bg-foreground px-4 py-2 text-background shadow-lg">
    {notice.undo && <Clock size={16} className="shrink-0" />}
    <span className="wrap-anywhere">{notice.text}</span>
    {notice.undo && <>
      <input type="hidden" name="id" value={notice.undo.id} />
      <input type="hidden" name="version" value={notice.undo.version} />
      <button type="submit" name="move" value="undo" disabled={pending} className="flex items-center gap-1.5 border-l border-white/30 py-1 pl-3 font-medium"><Undo2 size={16} />Undo</button>
    </>}
    {notice.error && <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)}><X size={16} /></button>}
  </form>;
  if (!selected) return <div className="absolute inset-x-0 bottom-4">{toast}</div>;
  const { id, state, answered } = selected;
  const move = (name: string, text: string) => <Button type="submit" name="move" value={name} variant="outline" className="h-11 px-4" disabled={pending}>{text}</Button>;
  return <>
    <section data-detail-open={open || undefined} className={cn('flex min-w-0 flex-col wrap-anywhere', !open && '@max-3xl/main:hidden')}>
      <form id="moderate" action={run} className="flex min-h-0 flex-1 flex-col">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="seen" value={state} />
        <div className="flex h-14 shrink-0 items-center gap-1 border-b px-3 @3xl/main:h-16 @3xl/main:px-7">
          <Link href={back} className="mr-auto flex min-w-0 items-center gap-2 py-2 text-base font-semibold @3xl/main:hidden"><ArrowLeft size={18} className="shrink-0" /><span className="truncate">{label}</span></Link>
          {editor && (state === 'review' || state === 'quarantined') && <Button type="submit" name="move" value="ignore" variant="ghost" className="px-1.5" disabled={pending}><Archive />{answered ? 'Discard draft' : 'Ignore'}</Button>}
          {pager}
        </div>
        <div key={id} className="flex-1 overflow-y-auto overscroll-y-none px-5 @3xl/main:px-8">{children}</div>
      </form>
      {toast}
      {editor && (state === 'review' || state === 'replied') && <Composer key={`${id}-${state}`} selected={selected} saved={saved} pending={pending} />}
      {editor && ['unknown', 'ready', 'failed'].includes(state) && <form action={run} className="space-y-3 border-t px-5 py-4 @3xl/main:px-8">
        <input type="hidden" name="id" value={id} />
        {state === 'unknown' && <>
          <p className="text-base font-semibold">Did the reply appear?</p>
          <div className="grid grid-cols-2 gap-3">{move('unsent', 'Not sent')}{move('sent', 'Sent')}</div>
          <p className="text-muted-foreground">This only updates the record. It won’t send a reply.</p>
        </>}
        {state === 'ready' && move('cancel', 'Cancel reply')}
        {state === 'failed' && move('review', 'Move to review')}
      </form>}
    </section>
    {!open && notice && <div className="absolute inset-x-0 bottom-4 @3xl/main:hidden">{toast}</div>}
  </>;
}

function Composer({ selected: { draft, answered, account, platform, channel, live }, saved, pending }: { selected: Selection; saved: Saved[]; pending: boolean }) {
  // Until the operator types, the box follows the saved draft: a suggestion can arrive while it is open.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? draft;
  const box = useRef<HTMLTextAreaElement>(null);
  // After what they wrote, or instead of a suggestion they left alone.
  function insert(reply: string) {
    setTyped(typed?.trim() ? `${typed.trimEnd()} ${reply}` : reply);
    box.current?.focus();
  }
  return <div className="shrink-0 space-y-3 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] @3xl/main:px-8 @3xl/main:pb-6">
    {!typed && <Refresh />}
    {!live && <p className="text-muted-foreground">Replies need a live account and an active brand, and comments can’t be paused. <Link className="text-primary" href={`/settings?view=comments&edit=${channel}`}>Check account</Link></p>}
    <div className="flex items-center gap-2.5 text-muted-foreground">
      <Reply size={18} /><span className="shrink-0">Reply as</span>
      <PlatformIcon identifier={platform} size={20} /><span className="truncate font-semibold text-foreground">{account}</span>
      <span className="ml-auto flex items-center gap-1.5 text-[13px]"><Globe size={15} />Public</span>
    </div>
    <div className="rounded-[20px] border border-input p-2.5 shadow-xs focus-within:border-primary/60 focus-within:ring-3 focus-within:ring-primary/10">
      <textarea ref={box} form="moderate" name="text" value={text} onChange={e => setTyped(e.target.value)} maxLength={500}
        aria-label="Reply" placeholder={answered ? 'Write another public reply…' : 'Write a public reply…'} rows={3} disabled={!live || pending}
        className={cn('block max-h-[24dvh] w-full resize-none px-1 pt-1 text-base leading-6 outline-none placeholder:text-muted-foreground @3xl/main:field-sizing-content @3xl/main:min-h-12 @3xl/main:px-2', typed === null && 'text-muted-foreground')} />
      <div className="mt-2 flex items-center gap-2 pl-2">
        <span className={cn('mr-auto shrink-0 text-[13px] tabular-nums', text.length > 500 ? 'text-destructive' : 'text-muted-foreground')}>{typed === null && draft && 'Draft · '}{text.length} / 500</span>
        {!!saved.length && <NativeSelect aria-label="Insert a saved reply" className="w-38 min-w-0 shrink" value="" disabled={!live || pending} onChange={e => insert(saved[Number(e.target.value)].text)}>
          <NativeSelectOption value="" disabled>Saved replies</NativeSelectOption>
          {[...Map.groupBy(saved.map((reply, i) => ({ ...reply, i })), r => r.topic)].map(([topic, replies]) => <NativeSelectOptGroup key={topic} label={topic}>
            {replies.map(r => <NativeSelectOption key={r.i} value={r.i}>{r.text.length > 80 ? `${r.text.slice(0, 80)}…` : r.text}</NativeSelectOption>)}
          </NativeSelectOptGroup>)}
        </NativeSelect>}
        <Button form="moderate" type="submit" name="move" value="reply" className="h-10 rounded-full px-4" disabled={!live || !text.trim() || text.length > 500 || pending}><Send />Queue &amp; next</Button>
      </div>
    </div>
  </div>;
}

const setting = 'flex flex-wrap items-center justify-between gap-3 border-b py-5';
export function AccountSettings({ account, name, defaults, modes, editor, children }: {
  account: Account; name: string; defaults: string; modes: Record<Mode, string>; editor: boolean; children: React.ReactNode;
}) {
  const [result, run, pending] = useActionState(saveSettings, null);
  const [mode, setMode] = useState(account.mode);
  const [first, setFirst] = useState(account.first_enabled);
  const [replies, setReplies] = useState(account.replies_enabled);
  const [limit, setLimit] = useState(String(account.daily_limit));
  const goingLive = mode === 'live' && account.mode !== 'live';
  const dirty = mode !== account.mode || first !== account.first_enabled || replies !== account.replies_enabled || limit !== String(account.daily_limit);
  return <form action={run}>
    <input type="hidden" name="channel" value={account.channel_id} />
    <input type="hidden" name="seen_account" value={account.account_id} />
    <input type="hidden" name="seen_mode" value={account.mode} />
    <input type="hidden" name="seen_first" value={String(account.first_enabled)} />
    <input type="hidden" name="seen_replies" value={String(account.replies_enabled)} />
    <input type="hidden" name="seen_limit" value={account.daily_limit} />
    <div className={setting}>
      <div><h2 className="text-2xl font-semibold tracking-tight">{name}</h2>
        <p className="mt-1 text-muted-foreground">{account.brand !== name && `${account.brand} · `}{platform(account.platform).name} · {account.account_id}</p></div>
      <span className="rounded-md bg-tint px-2 py-1 text-[13px] font-medium text-primary">Currently {account.mode === 'shadow' ? 'in preview' : modes[account.mode].toLowerCase()}</span>
    </div>
    {!editor && <p className="border-b py-4 text-muted-foreground">Only an editor or the owner can change these.</p>}
    <fieldset disabled={pending || !editor}>
      <div className={setting}>
        <div><h3 className="text-base font-[570]">Sending mode</h3><p className="mt-1 text-muted-foreground">Live posts publicly. Preview only records drafts.</p></div>
        <RadioGroup variant="pills" name="mode" disabled={!editor} value={mode} onValueChange={value => setMode(value as Mode)} aria-label="Sending mode" className="w-fit rounded-full">
          {(['off', 'shadow', 'live'] as const).map(m => <RadioGroupPill key={m} value={m} className="min-w-[78px] rounded-full">{modes[m]}</RadioGroupPill>)}
        </RadioGroup>
      </div>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">First comment
        <span className="mt-1 block text-sm font-normal text-muted-foreground">Post the approved opener on each new post.</span></span>
        <Switch name="first" disabled={!editor} checked={first} onCheckedChange={setFirst} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">Automatic replies
        <span className="mt-1 block text-sm font-normal text-muted-foreground">Use approved replies for new comments. When off, comments wait for you in the inbox.</span></span>
        <Switch name="replies" disabled={!editor} checked={replies} onCheckedChange={setReplies} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">Daily limit
        <span className="mt-1 block text-sm font-normal text-muted-foreground">{account.sent} used in the last 24 hours</span></span>
        <Input type="number" name="limit" className="h-10 w-24" required min={1} max={500} step={1} value={limit} onChange={e => setLimit(e.target.value)} /></Label>
      <div className={setting}>
        <div><h3 className="text-base font-[570]">Brand defaults</h3>
          {account.defaults_approved ? <p className="mt-1 flex items-center gap-2 text-success"><Check size={16} />Approved for all {account.brand} accounts</p>
            : <p className="mt-1 text-muted-foreground">No approved defaults for {account.brand}.</p>}
        </div>
        <Link className="flex items-center gap-2 font-medium text-primary" href={defaults}>{editor ? 'Edit' : 'See'} defaults <ArrowRight size={16} /></Link>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        <div><h3 className="text-base font-[570]">Video overrides</h3>
          <p className="mt-1 text-muted-foreground">Change the first comment or replies for one video.</p></div>
        <div className="w-36 text-primary [&_select]:border-0 [&_select]:text-right [&_select]:font-medium [&_svg]:text-primary [&>div]:w-full">{children}</div>
      </div>
      {goingLive && <Label className="items-start rounded-xl bg-muted p-5 leading-5"><Checkbox name="authorize" required value={account.account_id} />
        <span>I authorize public comments from {name} on {platform(account.platform).name} ({account.account_id}).
          <span className="mt-1 block font-normal text-muted-foreground">Only new comments and posts are eligible. Preview drafts will never be sent.</span></span>
      </Label>}
      {dirty && <div className="flex flex-wrap justify-end gap-3 py-5">
        <Button type="button" variant="outline" size="lg" onClick={() => {
          setMode(account.mode); setFirst(account.first_enabled); setReplies(account.replies_enabled); setLimit(String(account.daily_limit));
        }}>Discard changes</Button>
        <Button type="submit" size="lg" aria-busy={pending}>{pending ? 'Saving…' : goingLive ? 'Enable live replies' : 'Save changes'}</Button>
      </div>}
    </fieldset>
    <Note result={result} />
    {account.error && <p className="text-destructive">{account.error}</p>}
    <p className="mt-2 text-[13px] text-muted-foreground" suppressHydrationWarning>
      {account.platform === 'youtube' && (account.last_poll_at ? `Checked ${ago(account.last_poll_at)}. ` : 'Not checked yet. ')}
      {account.enabled_at && account.mode !== 'off' && <>On since <LocalTime value={account.enabled_at} /></>}
    </p>
  </form>;
}
