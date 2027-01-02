'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Check, ChevronRight, CircleAlert, History, Plus, Search, Square, X } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createContext, memo, Suspense, use, useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { CopyButton } from '../components/client';
import { Loading } from '../components/loading';
import { Markdown } from '../components/markdown';
import { getJson, refused } from '../components/query';
import { PageHeader } from '../components/nav';
import { Button } from '../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { ZoneProvider } from '../components/zone';
import { append, MAX_MENTIONS, MAX_MESSAGE, WAITING, type Decision, type Decisions, type Event, type Mention, type Message, type Part, type Reply, type Upload } from '../lib/chat';
import { DEFAULT_ZONE } from '../lib/format';
import { cn } from '../lib/utils';
import { ChangeCard } from './chat-change';
import { Items } from './chat-items';
import { Named, stillNamed, useMentions } from './chat-mentions';
import { blank, followAddress, nameOpenChat, openChat, useOpenChat, type Draft, type Kept } from './chat-session';
import { Snow } from './chat-snow';
import { Attachments, useUploads } from './chat-uploads';
const EMPTY: Reply = { role: 'assistant', steps: [], parts: [] };
const DROPPED = 'The connection dropped.';
/** Milliseconds between reads of a chat the server is still working on. */
const POLL = 1500;

const Sending = createContext<(words: string) => void>(() => {});
/** A button that says something for the person. */
export function Ask({ words, ...props }: { words: string } & ComponentProps<'button'>) {
  const send = use(Sending);
  return <button type="button" {...props} onClick={() => send(words)} />;
}

/** Who is looking. `sample` is the finished conversation signed-out visitors see, once it's there. */
type Visitor = { demo: boolean; zone: string; sample: Kept | null };
/** Kept between visits to the page, so only the first one waits for it. */
let visitor: Visitor = { demo: false, zone: DEFAULT_ZONE, sample: null };
const Telling = createContext<(news: Partial<Visitor>) => void>(() => {});
const NOTHING = blank();

/** Tells the chat around it what the server found out about the visitor. */
export function About({ demo, zone }: Pick<Visitor, 'demo' | 'zone'>) {
  const tell = use(Telling);
  useLayoutEffect(() => tell({ demo, zone }), [tell, demo, zone]);
  return null;
}
export function Sample({ messages }: { messages: Message[] }) {
  const tell = use(Telling);
  useLayoutEffect(() => tell({ sample: { ...blank(), messages } }), [tell, messages]);
  return null;
}

/** On its own because the address isn't known when the page is built. */
function Address() {
  const wanted = useSearchParams().get('chat');
  useLayoutEffect(() => followAddress(wanted), [wanted]);
  return null;
}

/** Shows the tab's open chat, which stays open until New chat. A chat in the address, from the list or the back button, takes over. */
export function Chat({ about, connect, children }: { about: ReactNode; connect: ReactNode; children: ReactNode }) {
  const open = useOpenChat();
  const [{ demo, zone, sample }, setKnown] = useState(visitor);
  const tell = useCallback((news: Partial<Visitor>) => { setKnown(visitor = { ...visitor, ...news }); }, []);
  useLayoutEffect(() => { delete document.documentElement.dataset.chat; }, []);
  const start = useCallback((id: string) => {
    nameOpenChat(id);
    window.history.replaceState(null, '', `/?chat=${id}`);
  }, []);
  return <ZoneProvider value={zone}>
    <Telling value={tell}>{about}</Telling>
    {!demo && <Suspense><Address /></Suspense>}
    {demo ? <Conversation key={sample ? 'sample' : 'demo'} demo id={null} kept={sample ?? NOTHING} connect={connect} onStart={start} />
      : <Conversation key={open.key} id={open.id} kept={open.kept} connect={connect} onStart={start}>{children}</Conversation>}
  </ZoneProvider>;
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

/** The message field with one line of text, in pixels, on phones. It is shorter on desktop, where two lines still pass this. */
const ONE_LINE = 40;
/**
 * Text that outgrows its line gets the full width, with the buttons in a row below, until the box is empty again.
 * Every change of height glides, and the buttons ride along on the bottom edge. `extras` is anything else that changes the height.
 */
function useRoom(area: RefObject<HTMLTextAreaElement | null>, text: string, extras: unknown) {
  const frame = useRef<HTMLDivElement>(null);
  const [roomy, setRoomy] = useState(false);
  const before = useRef({ height: 0, roomy: false });
  useLayoutEffect(() => {
    const box = frame.current, input = area.current;
    if (!box || !input) return;
    const wanted = !!text && (roomy || input.scrollHeight > ONE_LINE);
    if (wanted !== roomy) return setRoomy(wanted);
    const running = box.getAnimations();
    const from = running.length ? box.offsetHeight : before.current.height;
    for (const animation of running) animation.cancel();
    const to = box.offsetHeight, moved = before.current.roomy !== roomy;
    before.current = { height: to, roomy };
    if (!from || from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const glide = { duration: 240, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
    box.animate({ height: [`${from}px`, `${to}px`] }, glide);
    if (moved) input.animate({ transform: [`translateX(${roomy ? 26 : -26}px)`, 'none'] }, glide);
  }, [area, text, roomy, extras]);
  return [frame, roomy] as const;
}

function Conversation({ id: opened, kept, demo = false, connect, onStart, children }: {
  id: string | null; kept: Kept; demo?: boolean; connect: ReactNode; onStart: (id: string) => void; children?: ReactNode;
}) {
  const [messages, setMessages] = useState(kept.messages);
  const [title, setTitle] = useState(kept.title);
  /** waiting: the server is still writing a reply this page isn't reading. */
  const [status, setStatus] = useState<'idle' | 'loading' | 'working' | 'waiting'>(opened && !kept.messages.length ? 'loading' : kept.busy ? 'waiting' : 'idle');
  const [live, setLive] = useState<Reply>(EMPTY);
  /** What came of each card. One that isn't here is still waiting. */
  const [decisions, setDecisions] = useState(kept.decisions);
  const [doing, setDoing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [queued, setQueued] = useState(kept.queued);
  const uploads = useUploads(kept.videos);
  const [over, setOver] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(kept.text);
  /** Names picked after an @. Some may be gone from the text again. */
  const [named, setNamed] = useState(kept.mentions);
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
  const stick = useRef(!demo && kept.top === null);
  /** Where to scroll back to, once there is something to scroll. */
  const resume = useRef<number | null>(null);
  const [frame, roomy] = useRoom(box, text, `${uploads.list.length} ${uploads.problem}`);

  const mentions = useMentions(box, text, (next, { kind, id, name }) => {
    setText(next);
    setNamed(now => [...now.filter(m => m.kind !== kind || m.id !== id), { kind, id, name }]);
  });

  const started = demo || messages.length > 0 || status !== 'idle';
  /** Only an empty chat has snow, which blows away once it starts. */
  const [snowing] = useState(!started);
  const below = useRef<HTMLDivElement>(null);
  const busy = status === 'working' || status === 'waiting';
  useEffect(() => { Object.assign(kept, { messages, title, decisions, busy, queued, text, mentions: named, videos: uploads.list.flatMap(a => a.upload ?? []) } satisfies Partial<Kept>); });

  useEffect(() => {
    // On a phone, focusing would open the keyboard over the page.
    if (matchMedia('(pointer: fine)').matches) box.current?.focus({ preventScroll: true });
  }, []);

  // A change confirmed before a reload may still be running.
  const unfinished = status === 'idle' && Object.values(decisions).some(d => d.state === 'working');
  // Leaving doesn't stop a reply. It keeps arriving, or is read from the server on the way back.
  const reading = status === 'loading' || status === 'waiting' || unfinished;
  const { data: saved, error: unread, dataUpdatedAt, errorUpdatedAt } = useQuery({
    queryKey: ['chat', opened], enabled: !!opened && reading, gcTime: 0,
    async queryFn({ signal }) {
      // Until a stop is saved, the server says the reply is still running.
      await stopping.current;
      return getJson<{ title: string; messages: Message[]; running: boolean; changes: Decisions }>(`/chat?id=${opened}`, signal);
    },
    // Also in a hidden tab, where a queued message still has to go out. Offline counts as a failure instead of waiting forever.
    refetchInterval: POLL, refetchIntervalInBackground: true, networkMode: 'always',
    retry: (failures, error) => failures < (status === 'loading' ? 1 : 3) && !refused(error), retryDelay: POLL,
  });
  const answered = Math.max(dataUpdatedAt, errorUpdatedAt);
  /** The last answer used, so none is used twice. */
  const used = useRef(answered);
  useEffect(() => {
    if (used.current === answered) return;
    used.current = answered;
    if (!reading) return;
    if (unread) {
      const gone = unread.cause === 404;
      if (unfinished && !gone) return;
      setProblem(gone ? 'This chat no longer exists.' : status === 'loading' ? "This chat couldn't be loaded." : DROPPED);
      setStatus('idle');
      return;
    }
    if (!saved) return;
    setMessages(saved.messages);
    setDecisions(saved.changes);
    setTitle(saved.title);
    setStatus(saved.running ? 'waiting' : 'idle');
    setProblem(!saved.running && saved.messages.at(-1)?.role === 'user' ? 'The reply was interrupted.' : null);
  }, [answered, reading, unread, unfinished, status, saved]);

  const queries = useQueryClient();
  /** Drops a read that is under way: what it brings is older than what just happened here. */
  const dropRead = useCallback(() => { void queries.cancelQueries({ queryKey: ['chat'] }); }, [queries]);
  const onDecided = useCallback((id: string, decision: Decision) => {
    dropRead();
    setDecisions(now => ({ ...now, [id]: decision }));
  }, [dropRead]);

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

  const send = useCallback(async ({ text: words, videos, mentions }: Draft, keep: number) => {
    const first = !id.current;
    const chat = id.current ??= crypto.randomUUID();
    const controller = request.current = new AbortController();
    dropRead();
    stick.current = true;
    reply.current = EMPTY;
    pending.current = [];
    finished.current = null;
    setMessages(now => [...now.slice(0, keep), { role: 'user', text: words, ...(videos.length && { videos }), ...(mentions.length && { mentions }) }]);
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
        method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: chat, text: words, keep, videos, mentions }),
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
        else if ('next' in event) reply.current = { ...reply.current, next: event.next };
        else if ('error' in event) { ended = true; end({ error: event.error }); }
        else if (!ended) { ended = true; end(); }
      }
      if (!ended) throw new Error(DROPPED);
    } catch {
      // The server may still be writing, or only now be getting the message. Give it a moment, then read the reply instead of asking twice.
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, POLL);
      await promise;
      if (controller.signal.aborted || request.current !== controller) return;
      setStatus('waiting');
    }
  }, [onStart, dropRead]);

  function putBack(draft: Draft) {
    setText(draft.text);
    setNamed(draft.mentions);
    uploads.restore(draft.videos);
  }
  function stop() {
    request.current?.abort();
    dropRead();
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
    setNamed([]);
    uploads.take();
  }

  // A message typed while a reply was being written goes out when it ends.
  useEffect(() => {
    if (status !== 'idle' || !queued) return;
    setQueued(null);
    void send(queued, messages.length);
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

  useLayoutEffect(() => { resume.current = kept.top; }, [kept]);
  // Follow new text until the reader scrolls up.
  useLayoutEffect(() => {
    const view = scroller.current;
    if (!view) return;
    if (resume.current !== null && messages.length) {
      view.scrollTop = resume.current;
      resume.current = null;
    } else if (stick.current) view.scrollTop = view.scrollHeight;
  }, [messages, live, doing, status, queued, problem]);
  // A taller message box leaves less room above it.
  useEffect(() => {
    const view = scroller.current;
    if (!view) return;
    const resized = new ResizeObserver(() => { if (stick.current) view.scrollTop = view.scrollHeight; });
    resized.observe(view);
    return () => resized.disconnect();
  }, [started]);
  function onScroll() {
    const view = scroller.current!;
    stick.current = view.scrollHeight - view.scrollTop - view.clientHeight < 48;
    kept.top = stick.current ? null : view.scrollTop;
    setAway(!stick.current);
  }

  const lastQuestion = messages.findLastIndex(m => m.role === 'user');
  const asked = messages.findLast(m => m.role === 'user');
  const question: Draft | undefined = asked && { text: asked.text, videos: asked.videos ?? [], mentions: asked.mentions ?? [] };
  const sendable = (!!text.trim() || !!uploads.list.length) && uploads.ready;
  function submit() {
    if (!sendable || text.length > MAX_MESSAGE || status === 'loading') return;
    const draft = { text: text.trim(), videos: uploads.take(), mentions: stillNamed(text, named).slice(0, MAX_MENTIONS) };
    setText('');
    setNamed([]);
    if (busy) return setQueued(queued ? { text: `${queued.text}\n${draft.text}`.trim(), videos: [...queued.videos, ...draft.videos], mentions: [...queued.mentions, ...draft.mentions].slice(0, MAX_MENTIONS) } : draft);
    setEditing(false);
    void send(draft, editing ? lastQuestion : messages.length);
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.nativeEvent.isComposing || mentions.onKey(event)) return;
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
  const say = (words: string) => { void send({ text: words, videos: [], mentions: [] }, messages.length); };

  const spoken = messages.at(-1);
  return <div className="@container/main relative isolate flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl"
    onDragOver={event => { if (!demo && event.dataTransfer.types.includes('Files')) { event.preventDefault(); setOver(true); } }}
    onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false); }}
    onDrop={event => {
      if (demo || !event.dataTransfer.files.length) return;
      event.preventDefault();
      setOver(false);
      uploads.add([...event.dataTransfer.files]);
      box.current?.focus();
    }}>
    {over && <div className="fade pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-lg border-2 border-dashed border-muted-foreground bg-background/90 text-base font-semibold">Drop videos to attach them</div>}
    {snowing && <Snow above={below} typing={!!text} leaving={started} />}
    <PageHeader title={title || 'Overview'}>
      {connect}
      {!demo && <>
        <Chats current={opened} />
        <Button variant="ghost" aria-label="New chat" onClick={() => {
          uploads.take();
          openChat(null);
          if (opened) window.history.pushState(null, '', '/');
        }}><Plus /><span className="max-sm:hidden">New chat</span></Button>
      </>}
    </PageHeader>
    <div className="chat-rows relative grid min-h-0 flex-1 px-4" data-started={started || undefined}>
      <div className="relative min-h-0">
        {!started && <h2 className="absolute inset-x-0 bottom-5 text-center text-xl font-semibold tracking-tight text-balance">What would you like to do?</h2>}
        {started && <div ref={scroller} onScroll={onScroll} className="absolute -inset-x-4 inset-y-0 overflow-y-auto overscroll-y-none px-4 [scrollbar-gutter:stable_both-edges]">
          <div className="mx-auto flex max-w-180 flex-col gap-6 pt-6 pb-8 text-base">
            {/* The reply being written keeps its place in the list when it finishes, so nothing animates twice. */}
            {(status === 'working' ? [...messages, live] : messages).map((message, i) => message.role === 'user' ? <Question key={i} text={message.text} videos={message.videos} mentions={message.mentions} />
              : <Answer key={i} reply={message} decisions={decisions} onDecided={onDecided} live={i === messages.length} doing={i === messages.length ? doing : null}
                onRetry={i === messages.length - 1 && !busy && !demo ? retry : undefined} />)}
            {status === 'idle' && !demo && spoken?.role === 'assistant' && !!spoken.next?.length && <Sending value={say}>
              <ul aria-label="Suggestions" className="fade -mt-3 flex flex-wrap gap-2">{spoken.next.map(words => <li key={words}>
                <Ask words={words} className="rounded-2xl border px-3 py-1 text-left text-sm font-medium hover:bg-muted max-md:py-1.5">{words}</Ask></li>)}</ul>
            </Sending>}
            {demo && !messages.length && <Loading />}
            {status === 'waiting' && <Working label="Writing the reply" />}
            {status === 'loading' && <Working label="Opening the chat" />}
            {problem && <Problem text={problem} onRetry={retry} />}
            {queued && <div className="flex items-center justify-end gap-2 opacity-60">
              <Button variant="ghost" size="icon-sm" aria-label="Don't send this" onClick={() => { putBack(queued); setQueued(null); box.current?.focus(); }}><X /></Button>
              <p className="max-w-[80%] rounded-3xl bg-muted px-4 py-2 wrap-anywhere whitespace-pre-wrap">{[...queued.videos.map(v => v.name), queued.text].filter(Boolean).join('\n')}<span className="sr-only"> (sends when the reply is done)</span></p>
            </div>}
          </div>
        </div>}
        {started && away && <Button variant="outline" size="icon" aria-label="Jump to the latest" className="fade absolute bottom-3 left-1/2 -translate-x-1/2"
          onClick={() => { stick.current = true; scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }}><ArrowDown /></Button>}
      </div>
      <form className="relative mx-auto w-full max-w-180" onSubmit={event => { event.preventDefault(); submit(); }}>
        {mentions.menu}
        {editing && <p className="fade flex items-center gap-2 px-1 pb-2 text-muted-foreground">Editing your last message
          <button type="button" className="font-medium text-primary" onClick={cancelEdit}>Cancel</button></p>}
        <div ref={frame} className={cn('relative overflow-hidden rounded-3xl border border-input bg-card p-2 focus-within:border-muted-foreground/40 max-md:p-1', roomy && 'pb-10 max-md:pb-12')}>
          {demo ? <p className="flex min-h-7.5 items-center px-2 text-base text-muted-foreground max-md:min-h-10"><span><a href="/auth/login" className="font-medium text-primary">Sign in</a> to chat with Glacier.</span></p>
            : <>
              <Attachments uploads={uploads} />
              <textarea ref={box} rows={1} value={text} onChange={event => { setText(event.target.value); mentions.moved(event.target.selectionStart); }} onKeyDown={onKeyDown} maxLength={MAX_MESSAGE} {...mentions.props}
                aria-label="Message" placeholder={started ? 'Reply to Glacier' : 'Ask Glacier anything'}
                className={cn('block field-sizing-content max-h-[40dvh] w-full resize-none bg-transparent py-1 text-base outline-none placeholder:text-muted-foreground max-md:py-2', roomy ? 'px-2 max-md:px-4' : 'px-8.5 max-md:px-10.5')} />
              <label title="Attach videos" className="absolute bottom-2 left-2 grid size-7.5 cursor-pointer place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground has-focus-visible:ring-3 has-focus-visible:ring-ring/50 max-md:bottom-1 max-md:left-1 max-md:size-10">
                <Plus className="size-4 max-md:size-5" aria-hidden /><input type="file" multiple accept="video/mp4,.mp4" aria-label="Attach videos" className="sr-only"
                  onChange={event => { uploads.add([...event.target.files ?? []]); event.target.value = ''; box.current?.focus(); }} /></label>
              {busy && !text.trim() && !uploads.list.length
                ? <button type="button" onClick={stop} aria-label="Stop" className="absolute right-2 bottom-2 grid size-7.5 place-items-center rounded-full bg-foreground text-background transition-transform active:scale-95 max-md:right-1 max-md:bottom-1 max-md:size-10"><Square size={12} fill="currentColor" /></button>
                : <button type="submit" disabled={!sendable} aria-label={busy ? 'Send next' : 'Send'}
                  className="absolute right-2 bottom-2 grid size-7.5 place-items-center rounded-full bg-foreground text-background transition-[color,background-color,transform] duration-150 active:scale-95 disabled:bg-muted disabled:text-muted-foreground max-md:right-1 max-md:bottom-1 max-md:size-10"><ArrowUp className="size-4 max-md:size-5" /></button>}
            </>}
        </div>
      </form>
      <div className="min-h-0 overflow-y-auto overscroll-y-none">
        {!started && <div ref={below} className="fade mx-auto max-w-180 pt-4"><Sending value={say}>{children}</Sending></div>}
      </div>
    </div>
    {/* Finished replies are announced once, not word by word. */}
    <p role="status" className="sr-only">{demo ? '' : busy ? 'Working' : spoken?.role === 'assistant'
      ? spoken.error ?? spoken.parts.map(p => p.type === 'text' ? p.text.replace(/\]\([^)]*\)|[*`|[]|-{3,}/g, ' ') : p.type === 'change' ? `Needs your answer: ${p.view.confirm}.` : `${p.items.length} ${p.type}`).join(' ') : ''}</p>
  </div>;
}

const Question = memo(({ text, videos, mentions }: { text: string; videos?: Upload[]; mentions?: Mention[] }) => <div className="rise flex flex-col items-end gap-2">
  {videos && <ul className="flex flex-wrap justify-end gap-2">{videos.map(v => <li key={v.id}>
    <video src={`${v.url}#t=0.5`} controls playsInline preload="metadata" aria-label={v.name} title={v.name} className="aspect-[9/16] h-64 rounded-lg bg-black object-contain" /></li>)}</ul>}
  {text && <p className="max-w-[85%] rounded-3xl bg-muted px-4 py-2 wrap-anywhere whitespace-pre-wrap"><Named text={text} mentions={mentions} /></p>}
</div>);
Question.displayName = 'Question';

const Working = ({ label }: { label: string }) => <p className="fade flex items-center gap-2.5 text-sm font-medium">
  <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-border border-t-muted-foreground" /><span className="shimmer">{label}</span></p>;

const Problem = ({ text, onRetry }: { text: string; onRetry?: () => void }) => <div className="fade flex flex-wrap items-center gap-x-3 gap-y-2 text-sm font-medium">
  <CircleAlert size={16} className="text-warning" aria-hidden />{text}{onRetry && <Button variant="outline" onClick={onRetry}>Try again</Button>}</div>;

type AnswerProps = {
  reply: Reply; decisions: Decisions; onDecided: (id: string, decision: Decision) => void; live?: boolean; doing?: string | null; onRetry?: () => void;
};
const Answer = memo(({ reply, decisions, onDecided, live = false, doing, onRetry }: AnswerProps) => {
  const { steps, parts, error, stopped } = reply;
  // While a check is running its name is in the working line, so it isn't done yet.
  const done = live && doing ? steps.slice(0, -1) : steps;
  const words = parts.map(p => p.type === 'text' ? p.text : p.type === 'change' ? p.view.reply ?? p.view.text ?? '' : p.items.map(i => i.title).join('\n')).join('\n').trim();
  return <div className="min-w-0 space-y-4">
    {!!done.length && <details className="group text-sm font-medium text-muted-foreground">
      <summary className={cn('flex w-fit list-none items-center gap-2 [&::-webkit-details-marker]:hidden', done.length > 1 ? 'cursor-pointer hover:text-foreground' : 'pointer-events-none')}>
        <Check size={16} aria-hidden />{done.length === 1 ? done[0] : `Checked ${done.length} things`}
        {done.length > 1 && <ChevronRight size={14} aria-hidden className="transition-transform group-open:rotate-90" />}
      </summary>
      <ul className="mt-2 space-y-1 pl-6">{done.map(step => <li key={step}>{step}</li>)}</ul>
    </details>}
    {parts.map((part, i) => part.type === 'text' ? <Markdown key={i} text={part.text} live={live && i === parts.length - 1} />
      : part.type === 'change' ? <ChangeCard key={part.id} id={part.id} view={part.view} decision={decisions[part.id] ?? WAITING} onDecided={decision => onDecided(part.id, decision)} />
      : <Items key={i} block={part} />)}
    {live && (doing || !parts.length) && <Working label={doing ?? 'Thinking'} />}
    {stopped && <p className="text-sm text-muted-foreground">You stopped this reply.</p>}
    {error && <Problem text={error} onRetry={onRetry} />}
    {!live && !error && words && <div className="-ml-2 text-muted-foreground"><CopyButton text={words} /></div>}
  </div>;
});
Answer.displayName = 'Answer';

type Listed = { id: string; title: string; updated_at: string };
function age(date: string) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const days = Math.ceil((midnight - Date.parse(date)) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days <= 7 ? 'Last 7 days' : 'Older';
}

function Chats({ current }: { current: string | null }) {
  const [open, setOpen] = useState(false);
  const { data: list, isError: failed } = useQuery({ queryKey: ['chats'], queryFn: ({ signal }) => getJson<Listed[]>('/chat', signal), enabled: open });
  const [query, setQuery] = useState('');
  function change(next: boolean) {
    setOpen(next);
    if (!next) setQuery('');
  }
  const found = list?.filter(c => c.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <Popover open={open} onOpenChange={change}>
    <PopoverTrigger render={<Button variant="ghost" aria-label="Chats" />}><History /><span className="max-sm:hidden">Chats</span></PopoverTrigger>
    <PopoverContent align="end" className="max-h-[min(30rem,70dvh)] w-85 max-w-[calc(100vw-2rem)] gap-0 p-0">
      <label className="flex h-10 shrink-0 items-center gap-2 border-b px-3 text-muted-foreground"><Search size={16} aria-hidden />
        <input type="search" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search chats" placeholder="Search chats"
          className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground max-md:text-base" /></label>
      <div className="min-h-0 overflow-y-auto overscroll-y-none p-1">
        {[...Map.groupBy(found ?? [], c => age(c.updated_at))].map(([group, chats]) => <section key={group}>
          <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">{group}</h3>
          <ul>{chats.map(c => <li key={c.id}><Link href={`/?chat=${c.id}`} onClick={() => setOpen(false)} aria-current={c.id === current ? 'page' : undefined}
            className="block truncate rounded-md px-2 py-1.75 hover:bg-accent aria-[current=page]:bg-accent aria-[current=page]:font-medium max-md:py-2">{c.title}</Link></li>)}</ul>
        </section>)}
        {!list && !failed ? <Loading className="min-h-32" />
          : !found?.length && <p className="px-3 py-6 text-center text-muted-foreground">{failed ? "Chats couldn't be loaded." : query ? 'No chats match.' : 'Your chats will show up here.'}</p>}
      </div>
    </PopoverContent>
  </Popover>;
}
