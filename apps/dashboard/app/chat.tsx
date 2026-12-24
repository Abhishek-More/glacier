'use client';

import { ArrowDown, ArrowUp, Check, ChevronRight, CircleAlert, Copy, History, Plus, RotateCcw, Search, Square, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createContext, memo, use, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Markdown } from '../components/markdown';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { Separator } from '../components/ui/separator';
import { SidebarTrigger } from '../components/ui/sidebar';
import { append, MAX_MESSAGE, WAITING, type Decision, type Decisions, type Event, type Message, type Part, type Reply, type Upload } from '../lib/chat';
import { cn } from '../lib/utils';
import { ChangeCard } from './chat-change';
import { Items } from './chat-items';
import { Attachments, useUploads } from './chat-uploads';

type Draft = { text: string; videos: Upload[] };
const EMPTY: Reply = { role: 'assistant', steps: [], parts: [] };
const DROPPED = 'The connection dropped.';

const Sending = createContext<(words: string) => void>(() => {});
/** A button on the start screen that asks something. */
export function Ask({ words, className, children }: { words: string; className?: string; children: ReactNode }) {
  const send = use(Sending);
  return <button type="button" className={className} onClick={() => send(words)}>{children}</button>;
}

/**
 * The address decides which chat is open. Starting one adds its id to the address without remounting; the Overview link,
 * the back button and the chat list change the address first, so those open a fresh conversation.
 */
export function Chat({ sample, connect, children }: { sample: Message[] | null; connect: ReactNode; children?: ReactNode }) {
  const wanted = useSearchParams().get('chat');
  const [seen, setSeen] = useState(wanted);
  const [open, setOpen] = useState({ id: wanted, key: 0 });
  if (wanted !== seen) {
    setSeen(wanted);
    if (wanted !== open.id) setOpen({ id: wanted, key: open.key + 1 });
  }
  const start = useCallback((id: string) => {
    setOpen(now => ({ ...now, id }));
    window.history.pushState(null, '', `/?chat=${id}`);
  }, []);
  return <Conversation key={open.key} id={sample ? null : open.id} sample={sample} connect={connect} onStart={start}>{children}</Conversation>;
}

/** Reads the reply stream one event at a time. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<Event> {
  const reader = body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    const lines = (buffer + value).split('\n');
    buffer = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line);
  }
}

function Conversation({ id: opened, sample, connect, onStart, children }: { id: string | null; sample: Message[] | null; connect: ReactNode; onStart: (id: string) => void; children?: ReactNode }) {
  const [messages, setMessages] = useState<Message[]>(sample ?? []);
  const [title, setTitle] = useState('');
  /** waiting: the server is still writing a reply this page isn't reading. */
  const [status, setStatus] = useState<'idle' | 'loading' | 'working' | 'waiting'>(opened ? 'loading' : 'idle');
  const [live, setLive] = useState<Reply>(EMPTY);
  /** What came of each card. One that isn't here is still waiting. */
  const [decisions, setDecisions] = useState<Decisions>({});
  const [doing, setDoing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [queued, setQueued] = useState<Draft | null>(null);
  const uploads = useUploads();
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [away, setAway] = useState(false);
  const id = useRef(opened);
  const request = useRef<AbortController | null>(null);
  const stopping = useRef<Promise<unknown> | null>(null);
  /** Everything received, and the pieces of it not shown yet. */
  const reply = useRef<Reply>(EMPTY);
  const pending = useRef<Part[]>([]);
  const finished = useRef<(() => void) | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(!sample);

  const started = messages.length > 0 || status !== 'idle';
  const busy = status === 'working' || status === 'waiting';

  const load = useCallback(async () => {
    const response = await fetch(`/chat?id=${id.current}`);
    if (response.status === 404) return setProblem('This chat no longer exists.'), setStatus('idle');
    if (!response.ok) throw new Error((await response.json()).error);
    const chat = await response.json() as { title: string; messages: Message[]; running: boolean; changes: Decisions };
    setMessages(chat.messages);
    setDecisions(chat.changes);
    setTitle(chat.title);
    setStatus(chat.running ? 'waiting' : 'idle');
    setProblem(!chat.running && chat.messages.at(-1)?.role === 'user' ? 'The reply was interrupted.' : null);
  }, []);

  useEffect(() => {
    if (opened && !sample) load().catch(() => { setProblem("This chat couldn't be loaded."); setStatus('idle'); });
    // On a phone, focusing would open the keyboard over the page.
    if (matchMedia('(pointer: fine)').matches) box.current?.focus({ preventScroll: true });
    // Leaving stops reading, not writing: the server finishes and saves the reply.
    return () => request.current?.abort();
    // Only on open: a chat that starts here already has its messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status !== 'waiting') return;
    let failures = 0;
    const timer = setInterval(() => load().then(() => { failures = 0; }, () => {
      if (++failures < 4) return;
      setProblem(DROPPED);
      setStatus('idle');
    }), 1500);
    return () => clearInterval(timer);
  }, [status, load]);

  // A change confirmed before a reload may still be running.
  const unfinished = status === 'idle' && Object.values(decisions).some(d => d.state === 'working');
  useEffect(() => {
    if (!unfinished) return;
    const timer = setInterval(() => load().catch(() => {}), 2000);
    return () => clearInterval(timer);
  }, [unfinished, load]);
  const onDecided = useCallback((id: string, decision: Decision) => setDecisions(now => ({ ...now, [id]: decision })), []);

  // Text arrives in bursts. Show it a few words per frame, faster the further behind it is.
  useEffect(() => {
    if (status !== 'working') return;
    let frame = 0, owed = 0;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const tick = () => {
      const waiting = pending.current.length;
      if (waiting) {
        owed += still || document.hidden ? waiting : Math.max(0.6, waiting / 18);
        const count = Math.min(waiting, Math.floor(owed));
        if (count) {
          owed -= count;
          const next = pending.current.splice(0, count);
          setLive(now => ({ ...now, parts: next.reduce(append, now.parts) }));
        }
      } else {
        owed = 0;
        if (finished.current) return finished.current();
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    // Frames stop in a hidden tab; don't leave the reply unfinished there.
    const hidden = setInterval(() => { if (document.hidden) { cancelAnimationFrame(frame); tick(); } }, 1000);
    return () => { cancelAnimationFrame(frame); clearInterval(hidden); };
  }, [status]);

  const send = useCallback(async ({ text: words, videos }: Draft, keep: number) => {
    const first = !id.current;
    const chat = id.current ??= crypto.randomUUID();
    const controller = request.current = new AbortController();
    stick.current = true;
    reply.current = EMPTY;
    pending.current = [];
    finished.current = null;
    setMessages(now => [...now.slice(0, keep), { role: 'user', text: words, ...(videos.length && { videos }) }]);
    setLive(EMPTY);
    setDoing(null);
    setProblem(null);
    setStatus('working');
    if (first) {
      setTitle((words || videos[0].name).slice(0, 60));
      onStart(chat);
    }
    const end = (extra: Partial<Reply> = {}) => {
      finished.current = () => {
        finished.current = null;
        setMessages(now => [...now, { ...reply.current, ...extra }]);
        setStatus('idle');
      };
    };
    try {
      await stopping.current;
      const response = await fetch('/chat', {
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: chat, text: words, keep, videos }),
      });
      if (!response.ok || !response.body) return end({ error: (await response.json().catch(() => null))?.error ?? "Glacier didn't answer. Try again." });
      let ended = false;
      for await (const event of events(response.body)) {
        if (controller.signal.aborted) return;
        if ('text' in event) {
          reply.current = { ...reply.current, parts: append(reply.current.parts, { type: 'text', text: event.text }) };
          setDoing(null);
          // Whole words, so each fades in once.
          for (const word of event.text.split(/(?<=\s)/)) {
            const last = pending.current.at(-1);
            if (last?.type === 'text' && !/\s$/.test(last.text)) last.text += word;
            else pending.current.push({ type: 'text', text: word });
          }
        } else if ('block' in event) {
          reply.current = { ...reply.current, parts: append(reply.current.parts, event.block) };
          pending.current.push(event.block);
        } else if ('changes' in event) {
          setDecisions(now => ({ ...now, ...event.changes }));
        } else if ('step' in event) {
          reply.current = { ...reply.current, steps: [...reply.current.steps, event.did] };
          setLive(now => ({ ...now, steps: [...now.steps, event.did] }));
          setDoing(event.step);
        } else if ('title' in event) setTitle(event.title);
        else if ('error' in event) { ended = true; end({ error: event.error }); }
        else if (!ended) { ended = true; end(); }
      }
      if (!ended) throw new Error(DROPPED);
    } catch {
      if (controller.signal.aborted) return;
      // The server may still be writing. Fetch the finished reply instead of asking twice.
      setStatus('waiting');
    }
  }, [onStart]);

  function putBack(draft: Draft) {
    setText(draft.text);
    uploads.restore(draft.videos);
  }
  function stop() {
    request.current?.abort();
    const shown = status === 'working' ? { ...live, stopped: true } : { ...EMPTY, stopped: true };
    stopping.current = fetch('/chat', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: id.current, reply: { role: 'assistant', steps: shown.steps, parts: shown.parts } }),
    }).catch(() => {});
    setMessages(now => [...now, shown]);
    // Stopping also holds the message that was waiting its turn.
    if (queued) putBack(queued);
    setQueued(null);
    setStatus('idle');
  }
  function cancelEdit() {
    setEditing(false);
    setText('');
    uploads.take();
  }

  // A message typed while a reply was being written goes out when it ends.
  useEffect(() => {
    if (status !== 'idle' || !queued) return;
    setQueued(null);
    send(queued, messages.length);
  }, [status, queued, messages.length, send]);

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('[data-slot=popover-content]')) return;
      if (busy) stop();
      else if (editing) cancelEdit();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Follow new text until the reader scrolls up.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (view && stick.current) view.scrollTop = view.scrollHeight;
  }, [messages, live, doing, status, queued, problem]);
  function onScroll() {
    const view = scroller.current!;
    stick.current = view.scrollHeight - view.scrollTop - view.clientHeight < 48;
    setAway(!stick.current);
  }

  const lastQuestion = messages.findLastIndex(m => m.role === 'user');
  const asked = messages.findLast(m => m.role === 'user');
  const question: Draft | undefined = asked && { text: asked.text, videos: asked.videos ?? [] };
  const sendable = (!!text.trim() || !!uploads.list.length) && uploads.ready;
  function submit() {
    if (!sendable || text.length > MAX_MESSAGE || status === 'loading') return;
    const draft = { text: text.trim(), videos: uploads.take() };
    setText('');
    if (busy) return setQueued(queued ? { text: `${queued.text}\n${draft.text}`.trim(), videos: [...queued.videos, ...draft.videos] } : draft);
    setEditing(false);
    send(draft, editing ? lastQuestion : messages.length);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
    if (event.key === 'ArrowUp' && !text && !uploads.list.length && !busy && question) {
      event.preventDefault();
      setEditing(true);
      putBack(question);
    }
  }
  const retry = question ? () => send(question, lastQuestion) : undefined;

  const spoken = messages.at(-1);
  return <div className="@container/main relative flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl"
    onDragOver={event => { if (!sample && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setOver(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={event => {
      if (sample || !event.dataTransfer.files.length) return;
      event.preventDefault();
      setOver(false);
      uploads.add([...event.dataTransfer.files]);
      box.current?.focus();
    }}>
    {over && <div className="fade pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-2xl border-2 border-dashed border-primary bg-background/90 text-lg font-semibold">Drop videos to attach them</div>}
    <header className="flex h-(--header-height) shrink-0 items-center gap-1 px-4 lg:gap-2 lg:px-6">
      <SidebarTrigger className="-ml-1" />
      <Separator orientation="vertical" className="mx-2 h-4 data-vertical:self-auto" />
      <h1 className="truncate text-base font-medium">{title || 'Overview'}</h1>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {connect}
        {!sample && <>
          <Chats current={opened} />
          <Button variant="ghost" size="lg" nativeButton={false} render={<Link href="/" />} aria-label="New chat"><Plus /><span className="max-sm:hidden">New chat</span></Button>
        </>}
      </div>
    </header>
    <div className="chat-rows relative grid min-h-0 flex-1 px-4" data-started={started || undefined}>
      <div className="relative min-h-0">
        {!started && <h2 className="absolute inset-x-0 bottom-7 text-center text-[26px] leading-8 font-semibold tracking-tight text-balance sm:text-[30px]">What would you like to do?</h2>}
        {started && <div ref={scroller} onScroll={onScroll} className="absolute -inset-x-4 inset-y-0 overflow-y-auto overscroll-y-none px-4 [scrollbar-gutter:stable_both-edges]">
          <div className="mx-auto flex max-w-180 flex-col gap-6.5 pt-6 pb-8 text-base leading-6.5">
            {/* The reply being written keeps its place in the list when it finishes, so nothing animates twice. */}
            {(status === 'working' ? [...messages, live] : messages).map((message, i) => message.role === 'user' ? <Question key={i} text={message.text} videos={message.videos} />
              : <Answer key={i} reply={message} decisions={decisions} onDecided={onDecided} live={i === messages.length} doing={i === messages.length ? doing : null}
                onRetry={i === messages.length - 1 && !busy && !sample ? retry : undefined} />)}
            {status === 'waiting' && <Working label="Writing the reply" />}
            {status === 'loading' && <Working label="Opening the chat" />}
            {problem && <Problem text={problem} onRetry={retry} />}
            {queued && <div className="flex items-center justify-end gap-2 opacity-60">
              <Button variant="ghost" size="icon-sm" aria-label="Don't send this" onClick={() => { putBack(queued); setQueued(null); box.current?.focus(); }}><X /></Button>
              <p className="max-w-[80%] rounded-[20px] bg-muted px-4 py-2 leading-6 wrap-anywhere whitespace-pre-wrap">{[...queued.videos.map(v => v.name), queued.text].filter(Boolean).join('\n')}<span className="sr-only"> (sends when the reply is done)</span></p>
            </div>}
          </div>
        </div>}
        {started && away && <Button variant="outline" size="icon" aria-label="Jump to the latest" className="fade absolute bottom-3 left-1/2 size-9 -translate-x-1/2 rounded-full bg-background shadow-md dark:bg-card"
          onClick={() => { stick.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }}><ArrowDown /></Button>}
      </div>
      <form className="relative mx-auto w-full max-w-180" onSubmit={event => { event.preventDefault(); submit(); }}>
        {editing && <p className="fade flex items-center gap-2 px-4 pb-2 text-[13px] text-muted-foreground">Editing your last message
          <button type="button" className="font-medium text-primary" onClick={cancelEdit}>Cancel</button></p>}
        <div className={cn('grid grid-cols-[auto_minmax(0,1fr)_auto] items-end rounded-[24px] border border-input bg-background shadow-[0_1px_2px_#17191d0a,0_10px_28px_#17191d12] transition-[padding] duration-300 focus-within:border-primary/50 dark:bg-card',
          started ? 'gap-x-1.5 p-1.5' : 'p-3')}>
          {sample ? <p className="col-span-3 flex min-h-10 items-center px-3.5 text-base text-muted-foreground"><span><a href="/auth/login" className="font-medium text-primary">Sign in</a> to chat with Glacier.</span></p>
            : <>
              <Attachments uploads={uploads} />
              <textarea ref={box} rows={1} value={text} onChange={event => setText(event.target.value)} onKeyDown={onKeyDown} maxLength={MAX_MESSAGE}
                aria-label="Message" placeholder={started ? 'Reply to Glacier' : 'Ask Glacier anything'}
                className={cn('field-sizing-content max-h-[40dvh] w-full min-w-0 resize-none bg-transparent text-base leading-6.5 outline-none placeholder:text-muted-foreground', started ? 'col-start-2 row-start-2 py-[7px]' : 'col-span-3 row-start-2 mb-1 min-h-7 px-2 pt-1')} />
              <label title="Attach videos" className={cn('col-start-1 grid size-10 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground focus-within:ring-3 focus-within:ring-ring/50', started ? 'row-start-2' : 'row-start-3')}>
                <Plus size={20} aria-hidden /><input type="file" multiple accept="video/mp4,.mp4" aria-label="Attach videos" className="sr-only"
                  onChange={event => { uploads.add([...event.target.files ?? []]); event.target.value = ''; box.current?.focus(); }} /></label>
              {busy && !text.trim() && !uploads.list.length
                ? <button type="button" onClick={stop} aria-label="Stop" className="col-start-3 row-start-2 grid size-10 shrink-0 place-items-center rounded-full bg-foreground text-background transition-transform active:scale-95"><Square size={13} fill="currentColor" /></button>
                : <button type="submit" disabled={!sendable} aria-label={busy ? 'Send next' : 'Send'}
                  className={cn('col-start-3 grid size-10 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition-[background-color,color,transform] duration-150 active:scale-95 disabled:bg-muted disabled:text-muted-foreground', started ? 'row-start-2' : 'row-start-3')}><ArrowUp size={19} strokeWidth={2.2} /></button>}
            </>}
        </div>
      </form>
      <div className="min-h-0 overflow-y-auto overscroll-y-none">
        {!started && <div className="fade mx-auto max-w-180 pt-6.5"><Sending value={words => send({ text: words, videos: [] }, 0)}>{children}</Sending></div>}
      </div>
    </div>
    {/* Finished replies are announced once, not word by word. */}
    <p role="status" className="sr-only">{sample ? '' : busy ? 'Working' : spoken?.role === 'assistant'
      ? spoken.error ?? spoken.parts.map(p => p.type === 'text' ? p.text.replace(/\]\([^)]*\)|[*`|[]|-{3,}/g, ' ') : p.type === 'change' ? `Needs your answer: ${p.view.confirm}.` : `${p.items.length} ${p.type}`).join(' ') : ''}</p>
  </div>;
}

const Question = memo(({ text, videos }: { text: string; videos?: Upload[] }) => <div className="rise flex flex-col items-end gap-2">
  {videos && <ul className="flex flex-wrap justify-end gap-2">{videos.map(v => <li key={v.id}>
    <video src={`${v.url}#t=0.5`} controls playsInline preload="metadata" aria-label={v.name} title={v.name} className="aspect-[9/16] h-64 rounded-2xl bg-black object-contain" /></li>)}</ul>}
  {text && <p className="max-w-[85%] rounded-[20px] bg-muted px-4 py-2 leading-6 wrap-anywhere whitespace-pre-wrap">{text}</p>}
</div>);
Question.displayName = 'Question';

const Working = ({ label }: { label: string }) => <p className="fade flex items-center gap-2.5 text-sm font-medium">
  <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-border border-t-primary" /><span className="shimmer">{label}</span></p>;

const Problem = ({ text, onRetry }: { text: string; onRetry?: () => void }) => <div className="fade flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-medium">
  <CircleAlert size={18} className="text-warning" aria-hidden />{text}{onRetry && <Button variant="outline" onClick={onRetry}>Try again</Button>}</div>;

type AnswerProps = {
  reply: Reply; decisions: Decisions; onDecided: (id: string, decision: Decision) => void; live?: boolean; doing?: string | null; onRetry?: () => void;
};
const Answer = memo(({ reply, decisions, onDecided, live = false, doing, onRetry }: AnswerProps) => {
  const { steps, parts, error, stopped } = reply;
  // While a check is running its name is in the working line, so it isn't done yet.
  const done = live && doing ? steps.slice(0, -1) : steps;
  const words = parts.map(p => p.type === 'text' ? p.text : p.type === 'change' ? p.view.reply ?? p.view.text ?? '' : p.items.map(i => i.title).join('\n')).join('\n').trim();
  return <div className={cn('min-w-0 space-y-4', live && 'live')}>
    {!!done.length && <details className="group text-sm font-medium text-muted-foreground">
      <summary className={cn('flex w-fit list-none items-center gap-2 [&::-webkit-details-marker]:hidden', done.length > 1 ? 'cursor-pointer hover:text-foreground' : 'pointer-events-none')}>
        <Check size={16} aria-hidden />{done.length === 1 ? done[0] : `Checked ${done.length} things`}
        {done.length > 1 && <ChevronRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />}
      </summary>
      <ul className="mt-2 space-y-1 pl-6">{done.map(step => <li key={step}>{step}</li>)}</ul>
    </details>}
    {parts.map((part, i) => part.type === 'text' ? <Markdown key={i} text={part.text} live={live} />
      : part.type === 'change' ? <ChangeCard key={part.id} id={part.id} view={part.view} decision={decisions[part.id] ?? WAITING} onDecided={decision => onDecided(part.id, decision)} />
      : <Items key={i} block={part} />)}
    {live && (doing || !parts.length) && <Working label={doing ?? 'Thinking'} />}
    {stopped && <p className="text-sm text-muted-foreground">You stopped this reply.</p>}
    {error && <Problem text={error} onRetry={onRetry} />}
    {!live && !error && <div className="-ml-2 flex gap-0.5 text-muted-foreground">
      {words && <CopyButton text={words} />}
      {onRetry && <Button variant="ghost" size="icon-sm" aria-label="Try again" title="Try again" onClick={onRetry}><RotateCcw /></Button>}
    </div>}
  </div>;
});
Answer.displayName = 'Answer';

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  return <Button variant="ghost" size="icon-sm" aria-label={copied ? 'Copied' : 'Copy'} title="Copy"
    onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => {})}>{copied ? <Check /> : <Copy />}</Button>;
}

type Listed = { id: string; title: string; updated_at: string };
function age(date: string) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const days = Math.ceil((midnight - Date.parse(date)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days <= 7 ? 'Last 7 days' : 'Older';
}

function Chats({ current }: { current: string | null }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Listed[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  function change(next: boolean) {
    setOpen(next);
    if (!next) return setQuery('');
    setFailed(false);
    fetch('/chat').then(r => r.ok ? r.json() : Promise.reject()).then(setList, () => setFailed(true));
  }
  const found = list?.filter(c => c.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <Popover open={open} onOpenChange={change}>
    <PopoverTrigger render={<Button variant="ghost" size="lg" aria-label="Chats" />}><History /><span className="max-sm:hidden">Chats</span></PopoverTrigger>
    <PopoverContent align="end" className="max-h-[min(30rem,70dvh)] w-85 max-w-[calc(100vw-2rem)] gap-0 rounded-2xl p-2">
      <label className="flex h-10 shrink-0 items-center gap-2.5 border-b px-3 text-muted-foreground"><Search size={16} aria-hidden />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search chats" placeholder="Search chats"
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" /></label>
      <div className="min-h-0 overflow-y-auto overscroll-y-none">
        {[...Map.groupBy(found ?? [], c => age(c.updated_at))].map(([group, chats]) => <section key={group}>
          <h3 className="px-3 pt-3 pb-1 text-[13px] font-medium text-muted-foreground">{group}</h3>
          <ul>{chats.map(c => <li key={c.id}><Link href={`/?chat=${c.id}`} onClick={() => setOpen(false)} aria-current={c.id === current ? 'page' : undefined}
            className="block truncate rounded-lg px-3 py-2 hover:bg-muted aria-[current=page]:font-medium aria-[current=page]:text-primary">{c.title}</Link></li>)}</ul>
        </section>)}
        {!found?.length && <p className="px-3 py-6 text-center text-muted-foreground">{failed ? "Chats couldn't be loaded." : !list ? 'Loading…' : query ? 'No chats match.' : 'Your chats will show up here.'}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
