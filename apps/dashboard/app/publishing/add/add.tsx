'use client';

import { CalendarDays, Check, ChevronDown, CircleDashed, FileSpreadsheet, FolderOpen, LayoutGrid, LoaderCircle, Play, Plus, X } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { clockTime, zoneLabel } from '../../../lib/format';
import type { PostingTimes } from '../../../lib/posting-times';
import type { PublishRequest } from '../../../lib/publish';
import { wall } from '../../../lib/slots';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import type { Brand as BaseBrand, Destination } from '../new/types';
import { MAX_UPLOAD_BYTES } from '../new/upload';
import { publishAll, writeCaption, type Published } from './actions';
import { BulkBar } from './bulk';
import { dropped, picked, readSheet, sortOut, template, type Found, type LeftOut, type Line } from './files';
import { fileId, follow, merge, newRow, problemOf, schedule, toRequest, type Brand, type List, type Plan, type Row, type Sent } from './plan';
import { Mark, toBrand, VideoEditor, VideoRow } from './row';
import { drawStills, useUploads, type Change } from './uploads';

type Props = {
  brands: BaseBrand[]; destinations: Destination[]; tags: Tag[]; times: Record<string, PostingTimes>; zone: string;
  /** Contributors only send videos for approval. */
  canPublish: boolean;
  canWrite: boolean;
  /** The server's clock, so the first paint matches it. */
  opened: number;
  day: string | null; brandId: string | null;
};

// publishAll() takes 25. Fewer at a time show progress sooner.
const BATCH = 10;
/** Stands in for a brand id where there is none. */
const NONE = 'none';
const LOST = 'We couldn’t confirm this one. Send it again to check. It won’t post twice.';

const count = (n: number, noun = 'video') => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** 'Mon, Jan 4' for a calendar day. */
const dayName = (day: string) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });

export function AddVideos({ brands: base, destinations, tags, times, zone, canPublish, canWrite, opened, day, brandId }: Props) {
  const brands = useMemo<Brand[]>(() => base.map((b, i) => ({ ...b, color: i % 6 + 1 })), [base]);
  const [now, setNow] = useState(opened);
  const today = wall(now, zone).slice(0, 10);
  const [{ rows, waiting }, setList] = useState<List>({ rows: [], waiting: [] });
  const [plan, setPlan] = useState<Plan>({ daily: null, from: day && day > today ? day : today });
  const [leftOut, setLeftOut] = useState<LeftOut[]>([]);
  const [problem, setProblem] = useState('');
  const [view, setView] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [opening, setOpening] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [writing, setWriting] = useState<Set<string>>(new Set());
  const [sent, setSent] = useState<Sent[]>([]);
  /** The videos on their way, and how many of them are through. */
  const [sending, setSending] = useState<{ ids: Set<string>; done: number } | null>(null);
  const busy = useRef(false);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);

  const change = useCallback<Change>((id, patch) =>
    setList(list => ({ ...list, rows: list.rows.map(row => row.id === id ? { ...row, failed: '', ...patch } : row) })), []);
  const remove = useCallback((ids: string[]) => {
    setList(list => ({ ...list, rows: list.rows.filter(row => !ids.includes(row.id)) }));
    setSelected(all => new Set([...all].filter(id => !ids.includes(id))));
  }, []);
  const removeOne = useCallback((id: string) => remove([id]), [remove]);
  const check = useCallback((id: string) => setSelected(all => {
    const next = new Set(all);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const { progress, retry } = useUploads(rows, change);

  // Times that come too close while this stays open move to the next free one.
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);
  const unsent = rows.length > 0;
  useEffect(() => {
    if (!unsent) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsent]);

  const clock = useMemo(() => ({ plan, times, zone, now }), [plan, times, zone, now]);
  const at = useMemo(() => schedule(rows, sent, clock), [rows, sent, clock]);
  const problems = useMemo(() => new Map(rows.map(row => [row.id, problemOf(row, brands.find(b => b.id === row.brandId), destinations, at.get(row.id), now)])),
    [rows, brands, destinations, at, now]);

  const uploaded = rows.filter(row => row.upload).length;
  const broken = rows.filter(row => row.uploadError);
  const ready = rows.filter(row => row.upload && !problems.get(row.id) && !writing.has(row.id));
  const lost = rows.filter(row => !row.brandId).length;
  const shown = view === NONE && !lost ? 'all' : view;
  const groups = [
    { id: NONE, brand: undefined, rows: rows.filter(row => !row.brandId) },
    ...brands.map(brand => ({ id: brand.id, brand, rows: rows.filter(row => row.brandId === brand.id) })),
  ];
  const visible = groups.filter(g => shown === 'all' || shown === g.id).flatMap(g => g.rows);
  const chosen = groups.flatMap(g => g.rows).filter(row => selected.has(row.id));
  const last = Math.max(0, ...at.values());
  const open = rows.find(row => row.id === opening);

  async function add(found: Found[], unread: LeftOut[] = []) {
    const { videos, sheets, leftOut } = sortOut(found);
    const known = new Set([...rows.map(row => fileId(row.file, row.path)), ...sent.map(s => s.file)]);
    const fallback = brandId ?? (brands.length === 1 ? brands[0].id : null);
    const fresh = videos.filter(v => !known.has(fileId(v.file, v.path))).map(v => newRow(v.file, v.path, brands, fallback));
    const out = [...unread, ...leftOut, ...videos.filter(v => known.has(fileId(v.file, v.path))).map(v => ({ name: v.file.name, why: 'Already added' }))];
    const lines: Line[] = [];
    for (const sheet of sheets) {
      const read = await sheet.text().then(readSheet).catch(() => null);
      if (read) lines.push(...read);
      else out.push({ name: sheet.name, why: 'The first row of a sheet needs a “file” column, as in the template' });
    }
    setLeftOut(out);
    setList(list => merge(list, fresh, lines, brands, zone));
    void drawStills(fresh, change);
  }

  function changeTimes(first: number, all: boolean) {
    const next = all ? null : follow(rows, selected, first, sent, clock);
    setList(list => ({ ...list, rows: list.rows.map(row => !selected.has(row.id) || row.pending ? row
      : { ...row, at: next ? next.get(row.id) ?? null : first, notes: { ...row.notes, time: undefined }, failed: '' }) }));
  }
  const changeChosen = (patch: (row: Row) => Partial<Row>) =>
    setList(list => ({ ...list, rows: list.rows.map(row => selected.has(row.id) && !row.pending ? { ...row, failed: '', ...patch(row) } : row) }));

  async function write(some: Row[]) {
    const targets = some.filter(row => row.title.trim() && !row.pending);
    setProblem(targets.length < some.length ? 'Videos without a title were skipped. The title is what a caption is written from.' : '');
    setWriting(new Set(targets.map(row => row.id)));
    // Two in a row usually means the allowance or the connection is gone, so the rest would fail too.
    for (let misses = 0; targets.length && misses < 2;) {
      const row = targets.shift()!;
      const result = await writeCaption({ brandId: row.brandId, title: row.title })
        .catch(() => ({ ok: false as const, message: 'The connection dropped before the caption was written. Try again.' }));
      misses = result.ok ? 0 : misses + 1;
      if (!result.ok) setProblem(`${row.title}: ${result.message}`);
      // Something typed meanwhile stays.
      else setList(list => ({ ...list, rows: list.rows.map(r => r.id === row.id && r.caption === row.caption && r.written === row.written
        ? { ...r, written: result.text, ai: true, caption: null } : r) }));
      setWriting(ids => new Set([...ids].filter(id => id !== row.id)));
    }
    setWriting(new Set());
  }

  async function send(type: 'schedule' | 'draft') {
    if (busy.current || !ready.length) return;
    busy.current = true;
    setProblem('');
    const batch = ready.map(row => ({ row, input: row.pending ?? toRequest(row, brands.find(b => b.id === row.brandId)!, destinations, at.get(row.id)!, type) }));
    setSending({ ids: new Set(ready.map(row => row.id)), done: 0 });
    for (let i = 0; i < batch.length; i += BATCH) {
      const part = batch.slice(i, i + BATCH);
      let outcome: Published;
      try {
        outcome = await publishAll(part.map(p => p.input));
      } catch {
        for (const { row, input } of part) change(row.id, { pending: input, failed: LOST });
        setProblem('The connection dropped, so sending stopped. Try again when you’re back online.');
        break;
      }
      if (!outcome.ok) {
        setProblem(outcome.message);
        break;
      }
      const results = new Map(outcome.results.map(r => [r.requestId, r]));
      const through = part.filter(p => results.get(p.row.id)?.ok || results.get(p.row.id)?.already);
      setSent(list => [...list, ...through.map(({ row, input }) =>
        ({ id: row.id, brandId: input.brandId, at: Date.parse(input.date), file: fileId(row.file, row.path), type: input.type }))]);
      remove(through.map(p => p.row.id));
      for (const { row } of part) if (!through.some(p => p.row.id === row.id)) change(row.id, { pending: null, failed: results.get(row.id)?.message ?? LOST });
      setSending(current => current && { ...current, done: i + part.length });
    }
    setSending(null);
    busy.current = false;
  }

  const done = !rows.length && sent.length > 0;
  const by = (type: PublishRequest['type']) => sent.filter(s => s.type === type).length;
  const receipt = !canPublish ? `${count(sent.length)} sent for approval`
    : [by('schedule') && `${count(by('schedule'))} scheduled`, by('draft') && `${count(by('draft'), 'draft')} saved`].filter(Boolean).join(', ');

  const inputs = <>
    <input ref={files} type="file" multiple hidden accept="video/mp4,.mp4,text/csv,.csv" onChange={e => { void add(picked(e.target.files!)); e.target.value = ''; }} />
    <input ref={folder} type="file" multiple hidden {...{ webkitdirectory: '' }} onChange={e => { void add(picked(e.target.files!)); e.target.value = ''; }} />
  </>;
  const notices = <Notices leftOut={leftOut} problem={problem} onClose={() => { setLeftOut([]); setProblem(''); }}>
    {broken.length > 1 && <Notice><p className="flex-1">{count(broken.length)} couldn’t be uploaded.</p><Button variant="outline" onClick={() => retry(broken.map(row => row.id))}>Retry all</Button></Notice>}
    {unsent && sent.length > 0 && <Notice><p role="status" className="flex-1">{receipt}. {rows.length === 1 ? 'This one is' : 'These are'} still here.</p></Notice>}
  </Notices>;
  const absent = waiting.length > 0 && <section aria-label="Waiting for a file">
    <div className="flex h-[42px] items-center gap-2.5 border-b bg-sidebar px-4 lg:h-11 lg:px-6">
      <FileSpreadsheet size={18} className="text-muted-foreground" aria-hidden />
      <h2 className="text-sm font-semibold">Waiting for a file</h2>
      <span className="truncate text-[13px] text-muted-foreground max-sm:hidden">In your sheet, but the video isn’t here yet</span>
      <Button variant="ghost" size="sm" className="ml-auto" onClick={() => setList(list => ({ ...list, waiting: [] }))}>Dismiss</Button>
    </div>
    <ul>{waiting.map(line => <li key={line.id} className="flex min-h-11 flex-wrap items-center gap-x-4 gap-y-0.5 border-b px-4 py-2 lg:px-6">
      <span className="font-medium wrap-anywhere">{line.file}</span>
      <span className="text-[13px] text-muted-foreground">{[line.title, line.brand, line.time].filter(Boolean).join(' · ')}</span>
    </li>)}</ul>
  </section>;

  const sendLabel = sending ? `Sending ${sending.done} of ${sending.ids.size}…` : !ready.length ? canPublish ? 'Schedule' : 'Send for approval'
    : canPublish ? `Schedule ${count(ready.length)}` : `Send ${ready.length} for approval`;
  const main = <>{sending ? <LoaderCircle className="animate-spin" /> : <CalendarDays className="max-lg:hidden" />}{sendLabel}</>;
  const from = { plan, today, onChange: setPlan };

  return <div className="flex min-h-[calc(100dvh-var(--demo-banner,0px))] flex-1 flex-col"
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
      void dropped(e.dataTransfer).then(({ found, unread }) => add(found, unread));
    }}>
    {inputs}
    <header className="z-20 flex h-14 shrink-0 items-center gap-3 border-b bg-background px-4 lg:sticky lg:top-0 lg:h-16 lg:px-6">
      <Link href="/publishing" aria-label="Close" className="-m-2 grid size-9 place-items-center rounded-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 lg:mr-0.5"
        onClick={e => { if (unsent && !window.confirm(`${count(rows.length)} ${rows.length === 1 ? 'hasn’t' : 'haven’t'} been sent. Leave anyway?`)) e.preventDefault(); }}><X size={20} /></Link>
      <h1 className="text-[17px] font-[650] tracking-[-0.02em] lg:text-lg">Add videos</h1>
      {unsent && <span role="status" className="text-sm whitespace-nowrap text-muted-foreground tabular-nums max-sm:hidden">{uploaded === rows.length ? `${uploaded} uploaded` : `${uploaded} of ${rows.length} uploaded`}</span>}
      {unsent && <div className="ml-auto flex items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="lg" className="max-lg:text-[15px] max-lg:font-semibold max-lg:text-primary" />}><Plus />Add more</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => files.current?.click()}>Choose files</DropdownMenuItem>
            <DropdownMenuItem onClick={() => folder.current?.click()}>Choose a folder</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {canPublish && <Button variant="outline" size="lg" className="px-3 max-lg:hidden" disabled={!ready.length || !!sending} onClick={() => void send('draft')}>Save as drafts</Button>}
        <Button size="lg" className="px-3 tabular-nums max-lg:hidden" aria-busy={!!sending} disabled={!ready.length || !!sending} onClick={() => void send('schedule')}>{main}</Button>
      </div>}
    </header>

    {done ? <div className="mx-auto flex w-full max-w-[820px] flex-1 flex-col items-center gap-3 px-5 pt-20 text-center lg:pt-28">
      <span className="grid size-[54px] place-items-center rounded-full bg-success/10 text-success"><Check size={30} /></span>
      <h2 role="status" className="mt-2 text-2xl font-[650] tracking-[-0.035em]">{receipt}</h2>
      <p className="text-[15px] text-muted-foreground">{canPublish ? 'You can still change each one in Publishing.' : 'An editor or the owner has to approve them before they go out.'}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2.5">
        <Button className="h-10 rounded-[10px] px-3" nativeButton={false} render={<Link href={`/publishing?day=${wall(Math.min(...sent.map(s => s.at)), zone).slice(0, 10)}`} />}>View calendar</Button>
        <Button variant="outline" className="h-10 rounded-[10px] px-3" onClick={() => files.current?.click()}>Add more videos</Button>
      </div>
      <div className="mt-8 w-full text-left">{notices}{absent}</div>
    </div>

    : !unsent ? <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-7 px-5 py-5 lg:pt-14">
      <div className={cn('flex min-h-[380px] flex-col items-center justify-center gap-3.5 rounded-[20px] border-2 border-dashed border-primary/30 bg-tint/40 p-6 text-center', over && 'border-primary bg-tint')}>
        <div aria-hidden className="flex items-center pb-3.5 text-white">
          {['h-[104px] w-[72px] -rotate-9 from-(--chart-5) to-(--chart-1)', 'z-10 h-[116px] w-20 from-(--chart-3) to-(--chart-5)', 'h-[104px] w-[72px] rotate-9 from-(--chart-4) to-(--chart-2)'].map(look =>
            <span key={look} className={cn('grid place-items-center rounded-xl bg-linear-to-b shadow-lg', look)}><Play size={20} className="fill-current opacity-90" /></span>)}
        </div>
        <h2 className="text-2xl font-[650] tracking-[-0.035em]">Drop your videos or folders here</h2>
        <p className="text-[15px] leading-[22px] text-balance text-muted-foreground">As many as you like. MP4, up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each.</p>
        <div className="flex flex-wrap justify-center gap-2.5 pt-2">
          <Button className="h-10 rounded-[10px] px-3" onClick={() => files.current?.click()}>Choose files</Button>
          <Button variant="outline" className="h-10 rounded-[10px] px-3" onClick={() => folder.current?.click()}>Choose a folder</Button>
        </div>
      </div>
      {notices}
      {absent && <div className="overflow-hidden rounded-xl border [&_li:last-child]:border-b-0">{absent}</div>}
      <div className="grid gap-6 sm:grid-cols-2 sm:gap-10">
        <div className="flex gap-3.5"><FolderOpen size={22} className="shrink-0 text-primary" aria-hidden />
          <div><h3 className="text-[15px] leading-[22px] font-semibold">One folder per brand</h3><p className="text-muted-foreground">Name each folder after a brand and we’ll sort the videos for you.</p></div></div>
        <div className="flex gap-3.5"><FileSpreadsheet size={22} className="shrink-0 text-primary" aria-hidden />
          <div><h3 className="text-[15px] leading-[22px] font-semibold">Already have the details in a sheet?</h3><p className="text-muted-foreground">Drop a CSV with titles, captions, brands and times.</p>
            <a href={template(brands[0]?.name ?? '', wall(opened + 86_400_000, zone).slice(0, 10))} download="glacier-videos.csv" className="mt-[3px] inline-block font-medium text-primary hover:underline">Download the template</a></div></div>
      </div>
    </div>

    : <div className="flex flex-1 max-lg:flex-col">
      <nav aria-label="Brands" className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-[248px] shrink-0 flex-col gap-0.5 overflow-y-auto border-r bg-sidebar px-3.5 py-4 lg:flex">
        <RailItem active={shown === 'all'} n={rows.length} onClick={() => setView('all')}><LayoutGrid size={18} aria-hidden />All videos</RailItem>
        {lost > 0 && <RailItem active={shown === NONE} n={lost} className="text-warning" onClick={() => setView(NONE)}><CircleDashed size={18} aria-hidden />Needs a brand</RailItem>}
        <span className="h-2.5 shrink-0" />
        {groups.map(g => g.brand && <RailItem key={g.id} active={shown === g.id} n={g.rows.length} onClick={() => setView(g.id)}><Mark brand={g.brand} /><span className="truncate">{g.brand.name}</span></RailItem>)}
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="hidden min-h-16 flex-wrap items-center gap-x-2.5 gap-y-2 border-b px-6 py-2.5 lg:flex">
          <Timing {...from} />
          {last > 0 && <p className="ml-auto text-muted-foreground">Everything is out by {dayName(wall(last, zone).slice(0, 10))} · {zoneLabel(zone)}</p>}
        </div>
        <div className="flex h-16 shrink-0 items-center gap-3 border-b px-4 lg:hidden">
          <CalendarDays size={19} className="shrink-0 text-primary" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] leading-[22px] font-semibold">{plan.daily ? `Every day at ${clockTime(plan.daily)}` : 'At each brand’s usual times'}</p>
            <p className="truncate text-[13px] leading-[18px] text-muted-foreground">Starting {dayName(plan.from)} · {zoneLabel(zone)}</p>
          </div>
          <Popover>
            <PopoverTrigger className="rounded-md text-[15px] font-semibold text-primary outline-none focus-visible:ring-3 focus-visible:ring-ring/50">Change</PopoverTrigger>
            <PopoverContent align="end" aria-label="When to post" className="items-start"><Timing {...from} /></PopoverContent>
          </Popover>
        </div>
        <div className="flex flex-col gap-2 p-3 empty:hidden lg:px-6">{notices}</div>

        <div className="flex-1 lg:pb-24">
          {groups.map(g => g.rows.length > 0 && <section key={g.id} aria-label={g.brand?.name ?? 'Needs a brand'} className={cn(shown !== 'all' && shown !== g.id && 'lg:hidden')}>
            <div className="flex h-[42px] items-center border-b bg-sidebar px-4 lg:h-11 lg:px-6">
              <span className="hidden w-9 lg:block">
                <Checkbox aria-label={`Select all in ${g.brand?.name ?? 'Needs a brand'}`} checked={g.rows.every(row => selected.has(row.id))}
                  onCheckedChange={on => setSelected(all => new Set(on ? [...all, ...g.rows.map(row => row.id)] : [...all].filter(id => !g.rows.some(row => row.id === id))))} />
              </span>
              {g.brand ? <Mark brand={g.brand} className="max-lg:size-[22px]" /> : <CircleDashed size={19} className="text-warning" aria-hidden />}
              <h2 className="ml-[9px] truncate text-sm font-semibold">{g.brand?.name ?? 'Needs a brand'}</h2>
              <span className="ml-2.5 text-[13px] whitespace-nowrap text-muted-foreground max-lg:hidden">{g.brand ? count(g.rows.length) : `${count(g.rows.length)} ${g.rows.length === 1 ? 'wasn’t' : 'weren’t'} in a brand’s folder`}</span>
              <span className="ml-auto text-[13px] font-medium text-muted-foreground lg:hidden">{g.rows.length}</span>
            </div>
            <ul>{g.rows.map(row => <VideoRow key={row.id} row={row} at={at.get(row.id)} problem={problems.get(row.id) ?? null} progress={progress[row.id]}
              brands={brands} destinations={destinations} tags={tags} zone={zone} now={now} writing={writing.has(row.id)} locked={!!row.pending || !!sending?.ids.has(row.id)}
              checked={selected.has(row.id)} onCheck={check} onOpen={setOpening} onChange={change} onRemove={removeOne} onRetry={retry} />)}</ul>
          </section>)}
          {!visible.length && <p className="px-6 py-16 text-center text-muted-foreground max-lg:hidden">No videos for {brands.find(b => b.id === shown)?.name} yet.</p>}
          {absent}
        </div>

        <footer className="sticky bottom-0 z-20 border-t bg-background px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
          {uploaded < rows.length && <p className="pb-2 text-[13px] text-muted-foreground tabular-nums sm:hidden">{uploaded} of {rows.length} uploaded</p>}
          <div className="flex gap-2.5">
            {canPublish && <Button variant="outline" className="h-12 rounded-xl px-4 text-base" disabled={!ready.length || !!sending} onClick={() => void send('draft')}>Save drafts</Button>}
            <Button className="h-12 min-w-0 flex-1 rounded-xl text-base font-semibold tabular-nums" aria-busy={!!sending} disabled={!ready.length || !!sending} onClick={() => void send('schedule')}>{main}</Button>
          </div>
        </footer>
      </div>
      {over && <div className="pointer-events-none fixed inset-3 z-40 grid place-items-center rounded-[20px] border-2 border-dashed border-primary bg-background/85 text-2xl font-[650] tracking-[-0.035em]">Drop to add them</div>}
      {chosen.length > 0 && !sending && <BulkBar rows={chosen} total={visible.length} first={at.get(chosen[0].id) ?? now + 86_400_000} brands={brands} tags={tags} zone={zone} writing={writing.size > 0}
        onAll={() => setSelected(new Set(visible.map(row => row.id)))} onTime={changeTimes} onBrand={id => changeChosen(row => toBrand(row, id))} onWrite={canWrite ? some => void write(some) : undefined}
        onTags={(added, removed) => changeChosen(row => ({ tags: [...new Set([...row.tags, ...added])].filter(id => !removed.includes(id)) }))}
        onRemove={() => { if (chosen.length === 1 || window.confirm(`Remove ${count(chosen.length)}?`)) remove(chosen.map(row => row.id)); }} onClear={() => setSelected(new Set())} />}
      {open && <VideoEditor row={open} at={at.get(open.id)} problem={problems.get(open.id) ?? null} progress={progress[open.id]} brands={brands} destinations={destinations} tags={tags} zone={zone} now={now}
        writing={writing.has(open.id)} locked={!!open.pending || !!sending?.ids.has(open.id)} onChange={change} onRemove={removeOne} onRetry={retry} onClose={() => setOpening(null)} />}
    </div>}
  </div>;
}

function RailItem({ active, n, className, onClick, children }: { active: boolean; n: number; className?: string; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick}
    className={cn('flex h-[38px] shrink-0 items-center gap-2.5 rounded-[9px] px-2.5 text-left text-sm font-medium outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50', className, active && 'bg-tint font-semibold hover:bg-tint', active && !className && 'text-primary')}>
    {children}<span className={cn('ml-auto text-[13px] font-medium', !active && !className && 'text-muted-foreground')}>{n}</span>
  </button>;
}

/** When videos nobody picked a time for go out. */
function Timing({ plan, today, onChange }: { plan: Plan; today: string; onChange: (plan: Plan) => void }) {
  return <>
    <span className="font-semibold">Post at</span>
    <NativeSelect aria-label="Post at" className="max-w-full" value={plan.daily === null ? 'usual' : 'daily'} onChange={e => onChange({ ...plan, daily: e.target.value === 'daily' ? '09:00' : null })}>
      <NativeSelectOption value="usual">Each brand’s usual times</NativeSelectOption>
      <NativeSelectOption value="daily">The same time every day</NativeSelectOption>
    </NativeSelect>
    {plan.daily !== null && <Input type="time" aria-label="Time" className="w-fit" value={plan.daily} onChange={e => { if (e.target.value) onChange({ ...plan, daily: e.target.value }); }} />}
    <span className="text-muted-foreground">starting</span>
    {/* The real field lies invisibly over the day it holds. */}
    <label className="relative flex h-8 items-center gap-2.5 rounded-lg border border-input px-2.5 has-focus-visible:ring-3 has-focus-visible:ring-ring/50 dark:bg-input/30">
      {dayName(plan.from)}<ChevronDown size={16} className="text-muted-foreground" aria-hidden />
      <input type="date" aria-label="Starting" min={today} value={plan.from} className="absolute inset-0 w-full cursor-pointer opacity-0" onClick={e => e.currentTarget.showPicker?.()}
        onChange={e => { if (e.target.value) onChange({ ...plan, from: e.target.value }); }} />
    </label>
  </>;
}

const Notice = ({ children }: { children: React.ReactNode }) => <div className="flex min-h-11 items-center gap-3 rounded-xl bg-muted py-1.5 pr-1.5 pl-4">{children}</div>;

function Notices({ leftOut, problem, onClose, children }: { leftOut: LeftOut[]; problem: string; onClose: () => void; children?: React.ReactNode }) {
  return <>
    {children}
    {problem && <div role="alert" className="flex items-start gap-3 rounded-xl bg-destructive/10 py-2 pr-2 pl-4 text-destructive">
      <p className="flex-1 py-1 wrap-anywhere">{problem}</p>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onClose}><X /></Button>
    </div>}
    {leftOut.length > 0 && <div role="status" className="flex items-start gap-3 rounded-xl bg-warning/10 py-2 pr-2 pl-4">
      <div className="min-w-0 flex-1 py-1">
        <p className="font-semibold">{count(leftOut.length, 'file')} {leftOut.length === 1 ? 'was' : 'were'} left out</p>
        {[...Map.groupBy(leftOut, item => item.why)].map(([why, items]) => <p key={why} className="wrap-anywhere text-muted-foreground"><span className="text-foreground">{why}:</span> {items.map(item => item.name).join(', ')}</p>)}
      </div>
      <Button variant="ghost" size="icon-sm" aria-label="Dismiss" onClick={onClose}><X /></Button>
    </div>}
  </>;
}
