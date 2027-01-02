'use client';

import { ChevronLeft, ChevronRight, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Message, TimerStopped } from '../../../components/bits';
import { PageHeader } from '../../../components/nav';
import { Button } from '@/components/ui/button';
import { YouTubeNotice } from '../../../components/youtube-notice';
import { useLeaveGuard } from '../../../hooks/use-leave-guard';
import { chartColor, count } from '../../../lib/format';
import type { PostingTimes } from '../../../lib/posting-times';
import type { PublishRequest } from '../../../lib/publish';
import { wall } from '../../../lib/slots';
import type { Tag } from '../../../lib/tags';
import { publishAll, writeCaption, type Published } from './actions';
import { Editor } from './editor';
import { dropped, picked, readSheet, sortOut, template, type Found, type LeftOut, type Line } from './files';
import { Notice, Notices, VideoList, Waiting } from './list';
import {
  byBrand, compose, defaults, fileId, fileRow, follow, freeTimes, merge, newRow, problemsOf, schedule, titled, toRequest, writeOver,
  type Composed, type Known, type List, type Plan, type Row,
} from './plan';
import { Start } from './start';
import { receipt, Success, type Delivered } from './success';
import { type Brand, type Destination, type Product, type Render, type Start as Beginning } from './types';
import { clear, load, save, type Unfinished } from './unfinished';
import { drawStills, useUploads, type Change } from './uploads';

type Props = {
  brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[]; tags: Tag[];
  /** Null when it couldn't be loaded, which leaves out suggested times. */
  times: Record<string, PostingTimes> | null;
  /** The viewer's, for every time shown or picked. */
  zone: string;
  /** The workspace's. Repeats and usual times keep the same time on its clocks. */
  home: string;
  /** A copy of another post, or a library video to start with. */
  copy: Beginning | null;
  /** The day and brand it was opened for. */
  day: string | null; brandId: string | null;
  /** The video asked for can't be posted from here. */
  missing: boolean;
  timerStopped: boolean;
  /** Contributors only send posts for approval. */
  canPublish: boolean;
  canRewrite: boolean;
  /** Where this browser keeps an unfinished post. */
  saveKey: string | null;
  /** The server's clock, so the first paint matches it. */
  opened: number;
};

// publishAll() takes 25. Fewer at a time show progress sooner.
const BATCH = 10;
const LOST = 'We couldn’t confirm this one. Send it again to check. It won’t post twice.';

/** Starts over with "New post", and after leaving the success screen, because Next keeps this page as it was left. */
export function Compose(props: Props) {
  const [round, setRound] = useState(0);
  const finished = useRef(false);
  const restart = useCallback(() => {
    finished.current = false;
    setRound(r => r + 1);
  }, []);
  useEffect(() => () => { if (finished.current) restart(); }, [restart]);
  return <Page key={round} {...props} copy={round ? null : props.copy} missing={!round && props.missing} finished={finished} onNew={restart} />;
}

function Page({ brands: base, destinations, products, renders, tags, times, zone, home, copy, day, brandId, missing, timerStopped, canPublish, canRewrite, saveKey, opened, finished, onNew }: Props & {
  /** Says whether everything was sent. */
  finished: React.RefObject<boolean>; onNew: () => void;
}) {
  /**
   * The videos on their way and how many of them are through, with the times and channels they were sent with. Sending
   * takes up free times and channels, which mustn't change what is still on screen.
   */
  const [sending, setSending] = useState<{ ids: Set<string>; type: PublishRequest['type']; done: number; at: Map<string, number>; known: Known } | null>(null);
  const latestKnown = useMemo<Known>(() => ({ brands: base.map((b, i) => ({ ...b, color: chartColor(i % 6 + 1) })), destinations, products, renders }), [base, destinations, products, renders]);
  const known = sending?.known ?? latestKnown;
  const [now, setNow] = useState(opened);
  const today = wall(now, zone).slice(0, 10);
  const [{ rows, waiting }, setList] = useState<List>(() => ({ rows: copy ? [newRow(copy)] : [], waiting: [] }));
  // Stays a list, even with one video left in it.
  const [several, setSeveral] = useState(false);
  const [plan, setPlan] = useState<Plan>({ daily: null, from: day && day > today ? day : today });
  const [unfinished, setUnfinished] = useState<Unfinished | null>(null);
  const [leftOut, setLeftOut] = useState<LeftOut[]>([]);
  const [problem, setProblem] = useState(missing ? 'That video can’t be posted from here. Choose another one.' : '');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [opening, setOpening] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [writing, setWriting] = useState<Set<string>>(new Set());
  const [covering, setCovering] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Delivered[]>([]);
  const busy = useRef(false);
  const files = useRef<HTMLInputElement>(null), folder = useRef<HTMLInputElement>(null), swap = useRef<HTMLInputElement>(null);

  const change = useCallback<Change>((id, patch) =>
    setList(list => ({ ...list, rows: list.rows.map(row => row.id === id ? { ...row, failed: '', ...patch } : row) })), []);
  const remove = useCallback((ids: string[]) => {
    setList(list => ({ ...list, rows: list.rows.filter(row => !ids.includes(row.id)) }));
    setSelected(all => new Set([...all].filter(id => !ids.includes(id))));
  }, []);
  const { progress, retry } = useUploads(rows, change);

  // Times that come too close while this stays open move to the next free one.
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  const clock = useMemo(() => ({ plan, times, zone, home, now }), [plan, times, zone, home, now]);
  const planned = useMemo(() => schedule(rows, sent, clock), [rows, sent, clock]);
  const at = sending?.at ?? planned;
  // Kept for each row until it changes, so typing in one doesn't draw the others again.
  const composed = useMemo(() => {
    const made = new WeakMap<Row, Composed>();
    return (row: Row) => {
      const found = made.get(row) ?? compose(row, known);
      made.set(row, found);
      return found;
    };
  }, [known]);
  const problems = useMemo(() => new Map(rows.map(row => [row.id, problemsOf(row, composed(row), at.get(row.id), clock)])), [rows, composed, at, clock]);
  const latest = useRef({ rows, at, sent, clock });
  useEffect(() => { latest.current = { rows, at, sent, clock }; });
  const free = useCallback((id: string) => {
    const { rows, at, sent, clock } = latest.current, row = rows.find(row => row.id === id);
    return row ? freeTimes(row, rows, at, sent, clock) : [];
  }, []);

  const single = several ? undefined : rows[0];
  const open = single ?? rows.find(row => row.id === opening);
  const stored = (row: Row) => !!row.source;
  const uploaded = rows.filter(stored).length;
  const ready = rows.filter(row => stored(row) && !problems.get(row.id)!.length && !writing.has(row.id) && !covering.has(row.id));
  // A draft can go without a time.
  const draftable = rows.filter(row => stored(row) && problems.get(row.id)!.every(p => p.field === 'when') && !writing.has(row.id) && !covering.has(row.id));

  // One post is kept in this browser as it is written. A list isn't: it can be gigabytes of files.
  const start = single ? JSON.stringify(kept(single)) : '';
  const first = useRef(start);
  const written = !!single && (single.source?.kind === 'upload' || !!single.cover || !!single.tags.length || !!single.productIds.length || !!single.firstComment
    || Object.values(single.edits).some(edit => Object.keys(edit).length) || Object.values(single.options).some(value => value !== undefined));
  useEffect(() => {
    // Looking around isn't a post yet.
    if (saveKey && written && start && start !== first.current) save(saveKey, JSON.parse(start));
  }, [saveKey, written, start]);
  const offers = !!saveKey && !rows.length && !sent.length;
  useEffect(() => {
    if (!offers) return;
    let dropped = false;
    void load(saveKey!, { ...known, tags }).then(found => { if (!dropped) setUnfinished(found); });
    return () => { dropped = true; };
    // When Compose is empty. What changes on the page meanwhile doesn't matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offers]);

  const done = !rows.length && sent.length > 0;
  useEffect(() => { finished.current = done; }, [finished, done]);

  const uploading = rows.some(row => row.file && !row.source && !row.uploadError);
  useLeaveGuard(several && rows.length ? `${count(rows.length, 'video')} ${rows.length === 1 ? 'hasn’t' : 'haven’t'} been sent. Leave anyway?`
    : uploading ? 'Your video is still uploading. Leave anyway?' : null);

  // A video opened from the list is a step in the browser's history, so Back returns to the list instead of leaving it.
  useEffect(() => {
    const back = () => setOpening(null);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const show = useCallback((id: string) => {
    window.history.pushState(null, '', '#video');
    setOpening(id);
  }, []);
  const close = () => window.history.back();

  async function add(found: Found[], unread: LeftOut[] = []) {
    const { videos, sheets, leftOut } = sortOut(found);
    const already = new Set([...rows.flatMap(row => row.file ? fileId(row.file, row.path) : []), ...sent.map(s => s.file)]);
    const fallback = brandId ?? (base.length === 1 ? base[0].id : null);
    const news = videos.filter(v => !already.has(fileId(v.file, v.path)));
    const out = [...unread, ...leftOut, ...videos.filter(v => !news.includes(v)).map(v => ({ name: v.file.name, why: 'Already added' }))];
    const lines: Line[] = [];
    for (const sheet of sheets) {
      const read = await sheet.text().then(readSheet).catch(() => null);
      if (read) lines.push(...read);
      else out.push({ name: sheet.name, why: 'The first row of a sheet needs a “file” column, as in the template' });
    }
    setLeftOut(out);
    setProblem('');
    // A post whose video is gone gets this one.
    if (single && !single.source && !single.file && news.length === 1 && !lines.length) return replace(single, news[0]);
    const fresh = news.map(v => fileRow(v.file, v.path, known, fallback));
    const many = several || rows.length + fresh.length > 1 || (rows.length + fresh.length > 0 && lines.some(line => line.file) && waiting.length + lines.length > 1);
    setSeveral(many);
    setList(list => {
      const next = merge(list, fresh, lines, known, zone);
      return many ? { ...next, rows: next.rows.map(titled) } : next;
    });
    if (many) {
      if (saveKey && single) clear(saveKey);
      void drawStills([...rows, ...fresh].filter(row => row.thumb === undefined), change);
    }
  }
  const replace = (row: Row, { file, path }: Found) => change(row.id, { file, path, source: null, thumb: undefined, cover: null, uploadError: '', note: undefined });

  function changeTimes(first: number, all: boolean) {
    const next = all ? null : follow(rows, selected, first, sent, clock);
    setList(list => ({ ...list, rows: list.rows.map(row => !selected.has(row.id) || row.pending ? row
      : { ...row, at: next ? next.get(row.id) ?? null : first, notes: { ...row.notes, time: undefined }, failed: '' }) }));
  }
  const changeChosen = (patch: (row: Row) => Partial<Row>) =>
    setList(list => ({ ...list, rows: list.rows.map(row => selected.has(row.id) && !row.pending ? { ...row, failed: '', ...patch(row) } : row) }));

  async function write(some: Row[]) {
    const title = (row: Row) => composed(row).shared.title.trim();
    const targets = some.filter(row => title(row) && !row.pending);
    setProblem(targets.length < some.length ? 'Videos without a title were skipped. The title is what a caption is written from.' : '');
    setWriting(new Set(targets.map(row => row.id)));
    // Two in a row usually means the allowance or the connection is gone, so the rest would fail too.
    for (let misses = 0; targets.length && misses < 2;) {
      const row = targets.shift()!;
      const result = await writeCaption({ brandId: composed(row).brand?.id ?? null, title: title(row) })
        .catch(() => ({ ok: false as const, message: 'The connection dropped before the caption was written. Try again.' }));
      misses = result.ok ? 0 : misses + 1;
      if (!result.ok) setProblem(`${title(row)}: ${result.message}`);
      // Something typed meanwhile stays.
      else setList(list => ({ ...list, rows: list.rows.map(r => r.id === row.id && r.edits === row.edits && r.written === row.written ? { ...r, ...writeOver(r, result.text, true) } : r) }));
      setWriting(ids => new Set([...ids].filter(id => id !== row.id)));
    }
    setWriting(new Set());
  }

  async function send(type: PublishRequest['type'], some: Row[]) {
    if (busy.current || !some.length) return;
    busy.current = true;
    setProblem('');
    const batch = some.map(row => ({ row, input: row.pending ?? toRequest(row, composed(row), at.get(row.id), type) }));
    const through: typeof batch = [];
    setSending({ ids: new Set(some.map(row => row.id)), type, done: 0, at, known });
    for (let i = 0; i < batch.length; i += BATCH) {
      const part = batch.slice(i, i + BATCH);
      let outcome: Published;
      try {
        outcome = await publishAll(part.map(p => p.input), zone);
      } catch {
        for (const { row, input } of part) change(row.id, { pending: input, failed: LOST });
        if (several) setProblem('The connection dropped, so sending stopped. Try again when you’re back online.');
        break;
      }
      if (!outcome.ok) {
        setProblem(outcome.message);
        break;
      }
      const results = new Map(outcome.results.map(r => [r.requestId, r]));
      for (const p of part) {
        const result = results.get(p.row.id);
        if (result?.ok || result?.already) through.push(p);
        else change(p.row.id, { pending: null, failed: result?.message ?? LOST });
      }
      setSending(current => current && { ...current, done: i + part.length });
    }
    busy.current = false;
    const done = new Set(through.map(p => p.row.id));
    setSent(list => [...list, ...through.map(({ row, input }) => ({
      id: row.id, brandKey: row.brandKey, at: Date.parse(input.date), file: row.file ? fileId(row.file, row.path) : '', type: input.type,
      row, composed: composed(row), posts: input.destinations.length * (input.repeat?.times ?? 1),
    }))]);
    remove([...done]);
    setSending(null);
    if (through.length && saveKey && single) clear(saveKey);
  }

  const noun = (n: number) => single ? count(n, 'post') : count(n, 'video');
  const posts = single ? composed(single).posts.length * (single.repeat && !single.now && !composed(single).render ? single.repeat.times : 1) : ready.length;
  const type = single?.now && canPublish ? 'now' : 'schedule';
  const label = sending ? sending.ids.size > 1 ? `Sending ${sending.done} of ${sending.ids.size}…` : sending.type === 'draft' ? 'Saving…' : sending.type === 'now' ? 'Publishing…' : canPublish ? 'Scheduling…' : 'Sending…'
    : single?.pending ? 'Try again'
    : !canPublish ? posts ? `Send ${noun(posts)} for approval` : 'Send for approval'
    : type === 'now' ? posts ? `Publish ${noun(posts)} now` : 'Publish now' : posts ? `Schedule ${noun(posts)}` : 'Schedule';
  const locked = !!sending;
  const main = <Button aria-busy={!!sending} disabled={locked || !ready.length} className="tabular-nums max-md:h-(--control-lg) max-md:flex-1" onClick={() => void send(type, ready)}>
    {sending && sending.type !== 'draft' && <LoaderCircle className="animate-spin" />}{label}</Button>;
  const second = single?.pending ? <Button variant="outline" className="max-md:h-(--control-lg)" nativeButton={false} render={<Link href="/publishing" />}>Check Publishing</Button>
    : canPublish && <Button variant="outline" disabled={locked || !draftable.length} className="max-md:h-(--control-lg)" onClick={() => void send('draft', draftable)}>{single ? 'Save draft' : 'Save drafts'}</Button>;
  const todo = open ? problems.get(open.id)! : [], wrong = todo.filter(p => !p.missing);
  const status = locked || !rows.length ? null
    : !single && !open ? uploaded < rows.length ? `${uploaded} of ${rows.length} uploaded` : null
    : wrong.length ? <span className="text-destructive">{count(wrong.length, 'thing')} to fix</span>
    : open?.file && !open.source ? progress[open.id] === undefined ? 'Waiting to upload' : progress[open.id] === 1 ? 'Finishing upload' : `Uploading ${Math.round(progress[open.id] * 100)}%`
    : todo.length ? todo[0].text : single && saveKey && written ? 'Saved on this device' : null;

  const listed = open && several ? byBrand(rows, known.brands).flatMap(group => group.rows) : [], index = listed.indexOf(open!);
  const step = (by: number, name: string, icon: React.ReactNode) => <Button variant="ghost" size="icon" aria-label={name} disabled={!listed[index + by]} onClick={() => setOpening(listed[index + by].id)}>{icon}</Button>;
  const notices = <>
    {timerStopped && <TimerStopped />}
    <Notices leftOut={open && several ? [] : leftOut} problem={problem} onClose={() => { setLeftOut([]); setProblem(''); }} />
  </>;
  const missingFiles = waiting.length > 0 && <div className="overflow-hidden rounded-lg border [&_li:last-child]:border-b-0"><Waiting lines={waiting} onDismiss={() => setList(list => ({ ...list, waiting: [] }))} /></div>;
  const broken = rows.filter(row => row.uploadError);

  return <div className="@container/main relative flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl"
    onDragOver={e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      setOver(true);
    }}
    onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
    onDrop={e => {
      if (!e.dataTransfer.types.includes('Files')) return;
      e.preventDefault();
      setOver(false);
      if (!locked) void dropped(e.dataTransfer).then(({ found, unread }) => add(found, unread));
    }}>
    <input ref={files} type="file" multiple hidden accept="video/mp4,.mp4,text/csv,.csv" onChange={e => { void add(picked(e.target.files!)); e.target.value = ''; }} />
    <input ref={folder} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={e => { void add(picked(e.target.files!)); e.target.value = ''; }} />
    <input ref={swap} type="file" hidden accept="video/mp4,.mp4" onChange={e => {
      const { videos: [video], leftOut } = sortOut(picked(e.target.files!));
      setProblem(leftOut.length ? `${leftOut[0].name}: ${leftOut[0].why}` : '');
      if (video && open) replace(open, video);
      e.target.value = '';
    }} />

    <PageHeader title={open && several ? composed(open).shared.title || 'No title' : several ? 'New posts' : 'New post'}
      back={open && several ? { label: 'New posts', onClick: close } : { label: 'Publishing', href: '/publishing' }}>
      <div className="flex items-center gap-2">
        {status && <span role="status" className="mr-1 truncate text-muted-foreground tabular-nums max-md:hidden">{status}</span>}
        {open && several ? <>
          <span className="text-muted-foreground tabular-nums">{index + 1} of {rows.length}</span>
          <span className="flex">{step(-1, 'Previous video', <ChevronLeft />)}{step(1, 'Next video', <ChevronRight />)}</span>
          <Button variant="outline" className="max-md:hidden" onClick={close}>Back to list</Button>
        </> : rows.length > 0 && <div className="contents max-md:hidden">{second}{main}</div>}
      </div>
    </PageHeader>

    {open ? <Editor key={open.id} row={open} composed={composed(open)} problems={todo} known={known} tags={tags} at={at.get(open.id)} free={() => free(open.id)} zone={zone} home={home} now={now}
      instant={!several && canPublish} canRewrite={canRewrite} locked={!!open.pending || !!sending?.ids.has(open.id)}
      change={patch => change(open.id, patch)} onRetry={() => retry([open.id])} onReplace={() => swap.current?.click()}
      onCoverBusy={on => setCovering(ids => on ? new Set([...ids, open.id]) : new Set([...ids].filter(id => id !== open.id)))}>
      {notices}
      {open.pending ? !sending && <Message boxed><p className="font-medium">We couldn’t confirm what happened.</p><p className="text-foreground">It may have gone through. Trying again sends the same request, so it won’t post twice.</p></Message>
        : open.failed && <Message boxed>{open.failed}</Message>}
    </Editor>
      : rows.length ? <VideoList rows={rows} composed={composed} problems={problems} at={at} free={free} known={known} tags={tags} plan={plan} today={today} zone={zone} home={home} now={now}
        progress={progress} writing={writing} sending={sending?.ids ?? null} selected={selected} onSelect={setSelected} onPlan={setPlan} onChange={change} onChosen={changeChosen} onTimes={changeTimes}
        onWrite={canRewrite ? some => void write(some) : undefined} onOpen={show} onRemove={remove} onRetry={retry} onFiles={() => files.current?.click()} onFolder={() => folder.current?.click()}
        waiting={waiting} onDismiss={() => setList(list => ({ ...list, waiting: [] }))}>
        {notices}
        {rows.some(row => composed(row).posts.some(p => p.key === 'youtube')) && <YouTubeNotice />}
        {broken.length > 1 && <Notice><p className="flex-1">{count(broken.length, 'video')} couldn’t be uploaded.</p><Button variant="outline" onClick={() => retry(broken.map(row => row.id))}>Try all again</Button></Notice>}
        {sent.length > 0 && <Notice><p role="status" className="flex-1">{receipt(sent, canPublish)}. {rows.length === 1 ? 'This one is' : 'These are'} still here.</p></Notice>}
      </VideoList>
      : done ? <Success sent={sent} zone={zone} now={now} canPublish={canPublish} onNew={onNew}>
        <div className="mx-auto flex max-w-xl flex-col gap-2 px-4 pb-12 empty:hidden">{notices}{missingFiles}</div>
      </Success>
      : <Start over={over} unfinished={unfinished} onDiscard={() => { clear(saveKey!); setUnfinished(null); }}
        onResume={() => { setList(list => ({ ...list, rows: [newRow(unfinished!.start)] })); setUnfinished(null); }}
        onFiles={() => files.current?.click()} onFolder={() => folder.current?.click()} brands={base} renders={renders}
        onPick={render => { setProblem(''); setList(list => ({ ...list, rows: [libraryRow(render, destinations)] })); }}
        template={template(base[0]?.name ?? '', wall(opened + 86_400_000, zone).slice(0, 10))}>
        <div className="flex flex-col gap-2 empty:hidden">{notices}</div>
        {missingFiles}
      </Start>}

    {rows.length > 0 && !(open && several) && <footer className="shrink-0 border-t bg-background px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
      {status && <p role="status" className="pb-2 text-muted-foreground tabular-nums">{status}</p>}
      <div className="flex gap-2.5">{second}{main}</div>
    </footer>}
    {over && (rows.length > 0 || done) && <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-lg border border-dashed border-ring bg-muted/90 text-xl font-semibold tracking-tight">Drop to add them</div>}
  </div>;
}

const libraryRow = (render: Render, destinations: Destination[]) =>
  newRow({ source: { kind: 'video', id: render.id }, brandKey: render.brandId, selected: defaults(destinations, render.brandId) });

/** The part of a post to keep in the browser. */
const kept = ({ id, source, brandKey, selected, productIds, edits, written, ai, visibility, options, firstComment, tags, cover, at, now, repeat }: Row): Beginning =>
  ({ requestId: id, source, brandKey, selected, productIds, edits, written, ai, visibility, options, firstComment, tags, cover, at, now, repeat });
