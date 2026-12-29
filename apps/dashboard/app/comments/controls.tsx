'use client';

import { Archive, ArrowLeft, ArrowRight, Check, Clock, Pause, Play, Search, Undo2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useActionState, useContext, useEffect, useReducer, useRef, useState } from 'react';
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
  return result && <p role="status" className={result.ok ? 'text-muted-foreground' : 'text-destructive'}>{result.text}</p>;
}

export function PauseComments({ paused }: { paused: boolean }) {
  const [result, run, pending] = useActionState(setCommentsPaused, null);
  return <form action={run} className="flex flex-wrap items-center justify-end gap-2">
    <input type="hidden" name="paused" value={String(!paused)} />
    {result && !result.ok && <span role="alert" className="text-destructive">{result.text}</span>}
    <Button type="submit" variant={paused ? 'default' : 'outline'} disabled={pending} aria-busy={pending}>
      {paused ? <Play /> : <Pause />}{paused ? 'Resume comments' : 'Pause comments'}
    </Button>
  </form>;
}

type Step = 'sent' | 'saved' | 'failed';
const Answered = createContext<{ answered: (id: string) => boolean; mark: (change: [id: string, step: Step]) => void }>({ answered: () => false, mark: () => {} });

/** Knows which comments were just answered or ignored, ahead of the server. `at` is when the server rendered the page. */
export function AnsweredProvider({ at, children }: { at: number; children: React.ReactNode }) {
  // Counts for pages rendered up to this time. Once a move is saved, that's the page on screen: Next can show the update
  // well after the action's result, and the comment must not look open again in between.
  const [until, mark] = useReducer((all: Record<string, number>, [id, step]: [id: string, step: Step]) =>
    ({ ...all, [id]: { sent: Infinity, saved: at, failed: 0 }[step] }), {});
  return <Answered value={{ answered: id => (until[id] ?? 0) >= at, mark }}>{children}</Answered>;
}

/** A comment in the inbox list. Looks done as soon as it's answered. */
export function CommentRow({ comment, done, className, ...props }: React.ComponentProps<typeof Link> & { comment: string; done: boolean }) {
  const { answered } = useContext(Answered);
  return <Link {...props} data-done={done || answered(comment) || undefined} className={cn('group/row data-done:text-muted-foreground', className)} />;
}

/** A button that turns into a search field, and stays one while there is a search. `keep` is the other filters. */
export function SearchComments({ q, keep, clear }: { q?: string; keep: Record<string, string | undefined>; clear: string }) {
  const router = useRouter();
  // False once closed by hand: only then does the button take the focus back.
  const [open, setOpen] = useState<boolean>();
  if (!open && !q) return <Button variant="ghost" size="icon" autoFocus={open === false} aria-label="Search comments or posts" title="Search comments or posts" onClick={() => setOpen(true)}><Search /></Button>;
  function close() {
    setOpen(false);
    if (q) router.push(clear, { scroll: false });
  }
  // On phones it needs the room of the settings link, which the sidebar has too.
  return <form action="/comments" role="search" onKeyDown={e => { if (e.key === 'Escape') close(); }} className="relative w-60 max-md:w-[calc(100vw-10.5rem)] max-md:[&~a]:hidden">
    <Button type="submit" variant="ghost" size="icon" aria-label="Search" className="absolute inset-y-0 left-0 my-auto"><Search /></Button>
    <Input key={q} type="search" name="q" defaultValue={q} autoFocus={open} maxLength={100} enterKeyHint="search" aria-label="Search comments or posts" placeholder="Search comments or posts"
      className="px-8 max-md:h-10 [&::-webkit-search-cancel-button]:appearance-none" />
    <Button variant="ghost" size="icon" aria-label={q ? 'Clear search' : 'Close search'} className="absolute inset-y-0 right-0 my-auto" onClick={close}><X /></Button>
    {Object.entries(keep).map(([name, value]) => value && <input key={name} type="hidden" name={name} value={value} />)}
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
  return <Link ref={ref} href={href} replace scroll={false} prefetch={false} className="flex h-14 items-center justify-center text-muted-foreground hover:text-foreground @3xl/main:h-11">Load more</Link>;
}

type Selection = {
  id: string; state: State; draft: string; answered: boolean; account: string; brand: string; platform: string; channel: string; restore: string;
  /** What stops replies from going out. */
  blocked: 'comments' | 'account' | 'brand' | null;
};
type Notice = { text: string; error?: boolean; undo?: { id: string; version: string; restore: string } };
type Saved = { topic: string; text: string };
/** A notice about one comment, and the address that opens it. */
type Toast = Notice & { id: string; restore: string };
type Typing = { id: string; text: string } | null;

/** A dropped connection reads like any other refusal, but the move may have gone through. */
const send = (data: FormData) => moderate(data).catch((): Result => ({ ok: false, text: 'The connection dropped. Check this comment before trying again.' }));

/** The open comment. Everyone can read it; only an `editor` can answer or move it. `saved` is what they can start a reply from. */
export function CommentActions({ selected, open, editor, saved, back, label, advance, pager, children }: {
  selected?: Selection; open: boolean; editor: boolean; saved: Saved[]; back: string; label: string; advance: string; pager: React.ReactNode; children: React.ReactNode;
}) {
  const router = useRouter();
  const { answered, mark } = useContext(Answered);
  const [notices, setNotices] = useState<Toast[]>([]);
  // Replies that aren't saved yet, by comment, for when that comment opens again.
  const [kept, setKept] = useState<Record<string, string | undefined>>({});
  const keep = (id: string, text?: string) => setKept(all => ({ ...all, [id]: text }));
  const typing = useRef<Typing>(null);
  // One plain notice at a time. Errors stay until they're dismissed or that comment is tried again.
  const show = (notice: Toast) => setNotices(all => [...all.filter(n => n.id !== notice.id && (n.error || notice.error)), notice]);
  // The latest move to another comment, resolved once it's on screen.
  const moving = useRef<PromiseWithResolvers<void> | null>(null);
  useEffect(() => () => moving.current?.resolve(), [selected?.id]);
  function go(href: string) {
    // Offline, Next would reload a page it can't fetch, and lose what was typed. So stay put.
    if (!navigator.onLine) return;
    router.replace(href, { scroll: false });
    // The bare list only comes up when there's no other comment to show.
    if (href === back) return;
    const move = moving.current = Promise.withResolvers<void>();
    // A comment that wasn't preloaded must not hold back a save.
    setTimeout(move.resolve, 300);
  }

  const [, run, pending] = useActionState(async (_: void, data: FormData) => {
    const undo = data.get('move') === 'undo' ? notices.find(n => n.undo)?.undo : undefined;
    const from = undo ?? selected;
    if (!from) return;
    const result = await send(data);
    show({ id: from.id, restore: from.restore, text: result?.text ?? 'Could not update comment.', error: !result?.ok });
    if (result?.ok && undo) router.replace(undo.restore, { scroll: false });
  }, undefined);

  /** Replies or ignores: moves on at once and tells the server in the background, so several can be on their way. */
  async function answer(data: FormData) {
    if (!selected || answered(selected.id)) return;
    const { id, restore, account, draft } = selected;
    const { pathname } = location;
    const text = data.get('text');
    const notice: Toast = { id, restore, text: data.get('move') === 'reply' ? `${account} reply queued` : 'Nothing will be sent.' };
    mark([id, 'sent']);
    keep(id, typeof text === 'string' && text !== draft ? text : undefined);
    show(notice);
    go(advance);
    // An action sent before a move is on screen holds that move until the server answers. An earlier answer that failed may
    // have started another move in the meantime, so wait for the latest.
    for (let move; move !== moving.current;) {
      move = moving.current;
      await move?.promise;
    }
    const result = await send(data);
    if (result?.ok) {
      const { version } = result;
      mark([id, 'saved']);
      keep(id);
      // Only its own notice gets the Undo, if that's still showing.
      if (version) setNotices(all => all.map(n => n === notice ? { ...n, undo: { id, version, restore } } : n));
      return;
    }
    mark([id, 'failed']);
    show({ id, restore, text: result?.text ?? 'Could not update comment.', error: true });
    // Back to the comment, unless they left the page or are writing another reply.
    if (location.pathname === pathname && (!typing.current || typing.current.id === id)) go(restore);
  }

  const passing = notices.find(n => !n.error);
  const waiting = pending || (!!passing && answered(passing.id));
  useEffect(() => {
    if (!passing || waiting) return;
    const timer = setTimeout(() => setNotices(all => all.filter(n => n !== passing)), 8000);
    return () => clearTimeout(timer);
  }, [passing, waiting]);

  // Stepping through comments can move past the visible part of the list.
  const selectedId = open ? selected?.id : undefined;
  useEffect(() => {
    if (selectedId) document.getElementById(`comment-${selectedId}`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const writing = editor && (selected?.state === 'review' || selected?.state === 'replied') ? selected.id : undefined;
  const toast = !!notices.length && <div className="z-10 mx-auto flex w-fit max-w-[94%] shrink-0 flex-col items-center gap-2">
    {notices.map(notice => <form key={`${notice.id}-${!!notice.error}`} action={run} role={notice.error ? 'alert' : 'status'}
      className="flex max-w-full items-center gap-3 rounded-lg bg-foreground px-4 py-2 text-background shadow-lg">
      {notice.undo && <Clock size={16} className="shrink-0" />}
      <span className="min-w-0 wrap-anywhere">{notice.text}
        {/* The reply box has it once that comment is open, if it can still be answered. */}
        {notice.error && notice.id !== writing && kept[notice.id] && <span className="block opacity-70">Your reply: {kept[notice.id]}</span>}</span>
      {notice.undo && <>
        <input type="hidden" name="id" value={notice.undo.id} />
        <input type="hidden" name="version" value={notice.undo.version} />
        <button type="submit" name="move" value="undo" disabled={pending} className="flex items-center gap-1.5 border-l border-background/30 py-1 pl-3 font-medium"><Undo2 size={16} />Undo</button>
      </>}
      {notice.error && notice.id !== selectedId && <button type="button" className="shrink-0 border-l border-background/30 py-1 pl-3 font-medium" onClick={() => {
        if (typing.current) keep(typing.current.id, typing.current.text);
        go(notice.restore);
      }}>Open comment</button>}
      {notice.error && <button type="button" aria-label="Dismiss" onClick={() => setNotices(all => all.filter(n => n !== notice))}><X size={16} /></button>}
    </form>)}
  </div>;
  if (!selected) return <div className="absolute inset-x-0 bottom-4">{toast}</div>;
  const { id, state } = selected;
  const busy = pending || answered(id);
  const move = (name: string, text: string) => <Button type="submit" name="move" value={name} variant="outline" className="@max-3xl/main:h-11" disabled={busy}>{text}</Button>;
  return <>
    <section data-detail-open={open || undefined} className={cn('flex min-w-0 flex-col wrap-anywhere', !open && '@max-3xl/main:hidden')}>
      {/* The action only runs for a press before the page is ready. As an action, the move would wait for the next comment to load. */}
      <form id="moderate" action={data => { void answer(data); }} onSubmit={e => {
        e.preventDefault();
        void answer(new FormData(e.currentTarget, e.nativeEvent.submitter));
      }} className="flex min-h-0 flex-1 flex-col">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="seen" value={state} />
        <div className="flex h-14 shrink-0 items-center gap-1 border-b px-3 @3xl/main:h-11 @3xl/main:px-6">
          <Link href={back} className="mr-auto flex min-w-0 items-center gap-2 py-2.5 font-medium @3xl/main:hidden"><ArrowLeft size={16} className="shrink-0" /><span className="truncate">{label}</span></Link>
          {editor && (state === 'review' || state === 'quarantined') && <Button type="submit" name="move" value="ignore" variant="ghost" className="@max-3xl/main:h-10 @3xl/main:-ml-2.5" disabled={busy}><Archive />{selected.answered ? 'Discard draft' : 'Ignore'}</Button>}
          {pager}
        </div>
        <div key={id} className="flex-1 overflow-y-auto overscroll-y-none">{children}</div>
      </form>
      {toast}
      {writing && <Composer key={`${id}-${state}`} selected={selected} saved={saved} pending={busy} kept={kept[id]} typing={typing} />}
      {editor && ['unknown', 'ready', 'failed'].includes(state) && <form action={run} className="space-y-3 border-t px-4 py-4 @3xl/main:px-6">
        <input type="hidden" name="id" value={id} />
        {state === 'unknown' && <>
          <p className="text-base font-semibold">Did the reply appear?</p>
          <div className="grid grid-cols-2 gap-2 @3xl/main:flex">{move('unsent', 'Not sent')}{move('sent', 'Sent')}</div>
          <p className="text-muted-foreground">This only updates the record. It won’t send a reply.</p>
        </>}
        {state === 'ready' && move('cancel', 'Cancel reply')}
        {state === 'failed' && move('review', 'Move to review')}
      </form>}
    </section>
    {!open && toast && <div className="absolute inset-x-0 bottom-4 @3xl/main:hidden">{toast}</div>}
  </>;
}

function Composer({ selected: { id, draft, answered, account, brand, platform, channel, blocked }, saved, pending, kept, typing }: { selected: Selection; saved: Saved[]; pending: boolean; kept?: string; typing: React.RefObject<Typing> }) {
  // Until the operator types, the box follows the saved draft: a suggestion can arrive while it is open.
  const [typed, setTyped] = useState<string | null>(kept ?? null);
  const text = typed ?? draft;
  const box = useRef<HTMLTextAreaElement>(null);
  // So a failed reply to another comment doesn't take them away from this one.
  useEffect(() => {
    typing.current = typed?.trim() ? { id, text: typed } : null;
    return () => { typing.current = null; };
  }, [typing, id, typed]);
  // After what they wrote, or instead of a suggestion they left alone.
  function insert(reply: string) {
    setTyped(typed?.trim() ? `${typed.trimEnd()} ${reply}` : reply);
    box.current?.focus();
  }
  return <div className="shrink-0 space-y-3 px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] @3xl/main:px-6 @3xl/main:pb-6">
    {!typed && <Refresh />}
    {blocked === 'comments' && <p className="text-muted-foreground">Comments are paused for every account. Resume them to reply. <Link className="text-primary" href="/settings?view=comments">Open settings</Link></p>}
    {blocked === 'account' && <p className="text-muted-foreground">This account isn’t live. Set its sending mode to Live to reply. <Link className="text-primary" href={`/settings?view=comments&edit=${channel}`}>Open account</Link></p>}
    {blocked === 'brand' && <p className="text-muted-foreground">Comment replies are paused for {brand}. Edit the brand in Channels to turn them on. <Link className="text-primary" href="/channels#brands">Open Channels</Link></p>}
    <div className="rounded-lg border border-input bg-card transition-colors has-[textarea:focus-visible]:border-ring has-[textarea:focus-visible]:ring-3 has-[textarea:focus-visible]:ring-ring/50">
      <p className="flex items-center gap-1.5 px-3.5 pt-3 text-xs text-muted-foreground"><span className="shrink-0">Reply as</span>
        <PlatformIcon identifier={platform} size={14} /><span className="truncate font-medium text-foreground">{account}</span><span className="shrink-0">Public</span></p>
      <textarea ref={box} form="moderate" name="text" value={text} onChange={e => setTyped(e.target.value)} maxLength={500}
        aria-label="Reply" placeholder={answered ? 'Write another public reply…' : 'Write a public reply…'} rows={3} disabled={!!blocked || pending}
        className={cn('block max-h-[24dvh] w-full resize-none px-3.5 pt-2 text-base outline-none placeholder:text-muted-foreground @3xl/main:field-sizing-content @3xl/main:min-h-15', typed === null && 'text-muted-foreground')} />
      <div className="flex items-center gap-2 pt-2 pr-2.5 pb-2.5 pl-3.5">
        <span className={cn('mr-auto shrink-0 tabular-nums', text.length > 500 ? 'text-destructive' : 'text-muted-foreground')}>{typed === null && draft && 'Draft · '}{text.length} / 500</span>
        {!!saved.length && <NativeSelect aria-label="Insert a saved reply" value=""
          className="w-34 min-w-0 shrink @max-3xl/main:[&_select]:h-10 [&_select]:border-transparent [&_select]:font-medium [&_select]:text-muted-foreground [&_select]:hover:bg-muted dark:[&_select]:bg-transparent" disabled={!!blocked || pending} onChange={e => insert(saved[Number(e.target.value)].text)}>
          <NativeSelectOption value="" disabled>Saved replies</NativeSelectOption>
          {[...Map.groupBy(saved.map((reply, i) => ({ ...reply, i })), r => r.topic)].map(([topic, replies]) => <NativeSelectOptGroup key={topic} label={topic}>
            {replies.map(r => <NativeSelectOption key={r.i} value={r.i}>{r.text.length > 80 ? `${r.text.slice(0, 80)}…` : r.text}</NativeSelectOption>)}
          </NativeSelectOptGroup>)}
        </NativeSelect>}
        <Button form="moderate" type="submit" name="move" value="reply" className="@max-3xl/main:h-10" disabled={!!blocked || !text.trim() || text.length > 500 || pending}>Queue &amp; next</Button>
      </div>
    </div>
  </div>;
}

const setting = 'flex flex-wrap items-center justify-between gap-3 border-b py-4';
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
      <div><h2 className="text-xl font-semibold tracking-tight">{name}</h2>
        <p className="mt-0.5 text-muted-foreground">{account.brand !== name && `${account.brand} · `}{platform(account.platform).name} · {account.account_id}</p></div>
      <span className="text-muted-foreground">Currently {account.mode === 'shadow' ? 'in preview' : modes[account.mode].toLowerCase()}</span>
    </div>
    {!editor && <p className="border-b py-4 text-muted-foreground">Only an editor or the owner can change these.</p>}
    <fieldset disabled={pending || !editor}>
      <div className={setting}>
        <div><h3 className="font-medium">Sending mode</h3><p className="mt-0.5 text-muted-foreground">Live posts publicly. Preview only records drafts.</p></div>
        <RadioGroup variant="pills" name="mode" disabled={!editor} value={mode} onValueChange={value => setMode(value as Mode)} aria-label="Sending mode" className="w-fit">
          {(['off', 'shadow', 'live'] as const).map(m => <RadioGroupPill key={m} value={m}>{modes[m]}</RadioGroupPill>)}
        </RadioGroup>
      </div>
      <Label className={setting}><span className="min-w-0 flex-1 text-sm">First comment
        <span className="mt-0.5 block font-normal text-muted-foreground">Post the approved opener on each new post.</span></span>
        <Switch name="first" disabled={!editor} checked={first} onCheckedChange={setFirst} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-sm">Automatic replies
        <span className="mt-0.5 block font-normal text-muted-foreground">Use approved replies for new comments. When off, comments wait for you in the inbox.</span></span>
        <Switch name="replies" disabled={!editor} checked={replies} onCheckedChange={setReplies} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-sm">Daily limit
        <span className="mt-0.5 block font-normal text-muted-foreground">{account.sent} used in the last 24 hours</span></span>
        <Input type="number" name="limit" className="w-24 max-md:h-10" required min={1} max={500} step={1} value={limit} onChange={e => setLimit(e.target.value)} /></Label>
      <div className={setting}>
        <div><h3 className="font-medium">Brand defaults</h3>
          {account.defaults_approved ? <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground"><Check size={14} />Approved for all {account.brand} accounts</p>
            : <p className="mt-0.5 text-muted-foreground">No approved defaults for {account.brand}.</p>}
        </div>
        <Link className="flex items-center gap-1.5 font-medium text-primary" href={defaults}>{editor ? 'Edit' : 'See'} defaults <ArrowRight size={14} /></Link>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div><h3 className="font-medium">Video overrides</h3>
          <p className="mt-0.5 text-muted-foreground">Change the first comment or replies for one video.</p></div>
        <div className="max-w-60 min-w-0 [&>div]:max-w-full">{children}</div>
      </div>
      {goingLive && <Label className="items-start rounded-lg border bg-card p-4"><Checkbox name="authorize" required value={account.account_id} />
        <span className="text-sm">I authorize public comments from {name} on {platform(account.platform).name} ({account.account_id}).
          <span className="mt-0.5 block font-normal text-muted-foreground">Only new comments and posts are eligible. Preview drafts will never be sent.</span></span>
      </Label>}
      {dirty && <div className="flex flex-wrap justify-end gap-2 py-4">
        <Button type="button" variant="outline" onClick={() => {
          setMode(account.mode); setFirst(account.first_enabled); setReplies(account.replies_enabled); setLimit(String(account.daily_limit));
        }}>Discard changes</Button>
        <Button type="submit" aria-busy={pending}>{pending ? 'Saving…' : goingLive ? 'Enable live replies' : 'Save changes'}</Button>
      </div>}
    </fieldset>
    <Note result={result} />
    {account.error && <p className="text-destructive">{account.error}</p>}
    <p className="mt-2 text-xs text-muted-foreground" suppressHydrationWarning>
      {account.platform === 'youtube' && (account.last_poll_at ? `Checked ${ago(account.last_poll_at)}. ` : 'Not checked yet. ')}
      {account.enabled_at && account.mode !== 'off' && <>On since <LocalTime value={account.enabled_at} /></>}
    </p>
  </form>;
}
