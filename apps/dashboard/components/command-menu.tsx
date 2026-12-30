'use client';

import { Autocomplete } from '@base-ui/react/autocomplete';
import { Clapperboard, Pause, Play, Search, SquarePen, Upload, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState, useTransition } from 'react';
import { setCommentsPaused } from '../app/comments/actions';
import type { FoundVideo, Results } from '../app/search/route';
import type { Role } from '../lib/session';
import { sentence } from '../lib/format';
import { Message } from './bits';
import { SECTIONS, type Section } from './nav';
import { Button } from './ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle } from './ui/dialog';

/** `id` is where the row leads, or PAUSE. */
type Row = { id: string; label: string; icon: LucideIcon; keys?: string[]; detail?: string };

const PAUSE = 'pause';
/** For everyone but viewers. */
const WRITE: Row[] = [
  { id: '/publishing/new', label: 'Compose a post', icon: SquarePen, keys: ['c'] },
  { id: '/publishing/add', label: 'Add videos', icon: Upload, keys: ['a'] },
  { id: '/publishing/upload', label: 'Upload for your AI app', icon: Upload },
];
/** The key that opens each section after G. */
const LETTERS: Record<Section, string> = {
  '/': 'o', '/videos': 'v', '/publishing': 'p', '/brands': 'b', '/comments': 'c', '/analytics': 'a', '/costs': 't', '/settings': 's',
};
const CHORD = 1000;
const sections = (studio: boolean) => SECTIONS.filter(section => studio || !('studio' in section));

// One that is sliding away no longer counts, nor one on an earlier page, which Next keeps hidden in the document.
const covered = () => visible(':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox]):not([data-closed])').length > 0;
const typing = (target: EventTarget | null) => target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'));
const visible = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(element => element.checkVisibility());

/** J and K: the page's own Next and Previous links, or else focus moves along its rows. */
function step(by: 1 | -1) {
  if (visible('[data-nav-next], [data-nav-prev]').length) return visible(by === 1 ? '[data-nav-next]' : '[data-nav-prev]')[0]?.click();
  const rows = visible('[data-nav-row]');
  const at = rows.findIndex(row => row.contains(document.activeElement));
  rows[at < 0 ? 0 : Math.min(Math.max(at + by, 0), rows.length - 1)]?.focus();
}

/** Search and commands, and the keyboard shortcuts of every dashboard page. No `role` in the demo. */
export function CommandMenu({ studio, role, open, onOpenChange }: { studio: boolean; role?: Role; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter();
  const pressedG = useRef(-Infinity);
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    // Browsers that fill in a form send keydown events without a key.
    if (event.defaultPrevented || event.isComposing || event.altKey || event.shiftKey || !event.key) return;
    const key = event.key.toLowerCase();
    if (event.metaKey || event.ctrlKey) {
      // Opening over a side panel could lose what was typed there.
      if (key !== 'k' || (!open && covered())) return;
      event.preventDefault();
      if (!event.repeat) onOpenChange(!open);
      return;
    }
    if (typing(event.target) || covered()) return;
    const moves = key === 'j' || key === 'k';
    if (event.repeat && !moves) return;
    const chord = event.timeStamp - pressedG.current < CHORD;
    pressedG.current = key === 'g' ? event.timeStamp : -Infinity;
    if (key === 'g') return;
    if (moves && !chord) {
      event.preventDefault();
      step(key === 'j' ? 1 : -1);
      return;
    }
    const href = chord ? sections(studio).find(section => LETTERS[section.href] === key)?.href
      : role !== 'viewer' ? WRITE.find(row => row.keys?.[0] === key)?.id : undefined;
    if (!href) return;
    event.preventDefault();
    router.push(href);
  });
  useEffect(() => {
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent showCloseButton={false}
      className="top-4 flex translate-y-0 flex-col gap-0 overflow-hidden border border-input p-0 ring-0 sm:max-w-160 md:top-37.5">
      <DialogTitle className="sr-only">Search and commands</DialogTitle>
      <Menu studio={studio} role={role} close={() => onOpenChange(false)} />
    </DialogContent>
  </Dialog>;
}

/** Asks the server once, and gives null if that fails. Returns how to drop the answer. */
function ask(q: string, done: (results: Results | null) => void) {
  const dropped = new AbortController();
  fetch(q ? `/search?${new URLSearchParams({ q })}` : '/search', { signal: dropped.signal })
    .then((response): Promise<Results> | null => response.ok ? response.json() : null).catch(() => null)
    .then(results => { if (!dropped.signal.aborted) done(results); });
  return () => dropped.abort();
}

/** Mounted only while the menu is open, so each opening starts empty and up to date. */
function Menu({ studio, role, close }: { studio: boolean; role?: Role; close: () => void }) {
  const router = useRouter();
  const box = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  /** Undefined until it arrives, null when it couldn't be loaded. The same goes for the videos in `found`. */
  const [start, setStart] = useState<Results | null>();
  const [found, setFound] = useState<{ q: string; videos: FoundVideo[] | null }>();
  const [problem, setProblem] = useState('');
  const [pausing, run] = useTransition();
  const q = query.trim();

  useEffect(() => ask('', setStart), []);
  useEffect(() => {
    if (!q || !studio) return;
    let drop = () => {};
    const timer = setTimeout(() => { drop = ask(q, results => setFound({ q, videos: results && results.videos })); }, 150);
    return () => {
      clearTimeout(timer);
      drop();
    };
  }, [q, studio]);

  const comments = start?.comments;
  const searching = studio && !!q && found?.q !== q;
  const failed = start === null || (!!q && found?.q === q && !found.videos);
  // The list filters these by what is typed now, so the last answer can stay until the next one.
  const videos = (q && found?.videos) || start?.videos || [];

  function pause() {
    if (!comments || pausing) return;
    const form = new FormData();
    form.set('paused', String(!comments.paused));
    setProblem('');
    run(async () => {
      const result = await setCommentsPaused(null, form).catch(() => null);
      if (!result?.ok) return setProblem(result?.text ?? 'Could not reach Glacier. Try again.');
      router.refresh();
      // Someone may have closed this menu meanwhile, and opened it again.
      if (box.current) close();
    });
  }

  const groups: { value: string; rows: Row[] }[] = [
    { value: 'Actions', rows: [
      ...role === 'viewer' ? [] : WRITE,
      ...comments && (role === 'editor' || role === 'owner')
        ? [comments.paused ? { id: PAUSE, label: 'Resume comments', icon: Play } : { id: PAUSE, label: 'Pause comments', icon: Pause }] : [],
    ] },
    { value: 'Go to', rows: sections(studio).map(({ href, label, icon }) => ({
      id: href, label, icon, keys: ['g', LETTERS[href]],
      detail: href === '/comments' && comments?.waiting ? `${comments.waiting} need${comments.waiting === 1 ? 's' : ''} a reply` : undefined,
    })) },
    { value: q ? 'Videos' : 'Recent videos', rows: videos.map(({ id, title, status }) => ({
      id: `/videos/${id}`, label: title, icon: Clapperboard, detail: sentence(status),
    })) },
  ];
  // The list gets ids, which stay equal between renders, so the highlight stays on its row when others arrive.
  const rows = new Map(groups.flatMap(group => group.rows).map(row => [row.id, row]));

  return <Autocomplete.Root inline open autoHighlight="always" keepHighlight value={query} onValueChange={value => setQuery(value)}
    items={groups.map(group => ({ value: group.value, items: group.rows.map(row => row.id) }))} itemToStringValue={(id: string) => rows.get(id)?.label ?? ''}>
    <div className="flex h-13 shrink-0 items-center gap-3 border-b px-5">
      <Search size={16} className="shrink-0 text-muted-foreground" aria-hidden />
      <Autocomplete.Input ref={box} aria-label="Search or type a command" placeholder="Search or type a command" maxLength={100} enterKeyHint="go"
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
      <DialogClose render={<Button variant="ghost" size="icon" className="-mr-2 md:hidden" />}><X /><span className="sr-only">Close</span></DialogClose>
    </div>
    <Message className="border-b px-5 py-2.5">{problem}</Message>
    <Autocomplete.List aria-label="Commands and videos"
      className="max-h-[min(26.5rem,calc(100dvh-8rem))] scroll-py-2 overflow-y-auto overscroll-contain px-2 pt-1 pb-2 outline-none data-empty:p-0 md:max-h-[min(26.5rem,calc(100dvh-15rem))]">
      {(group: { value: string; items: string[] }) => <Autocomplete.Group key={group.value} items={group.items}>
        <Autocomplete.GroupLabel className="flex h-7.5 items-center px-3 text-xs text-muted-foreground">{group.value}</Autocomplete.GroupLabel>
        <Autocomplete.Collection>{(id: string) => {
          const { label, icon: Icon, detail, keys } = rows.get(id)!;
          return <Autocomplete.Item key={id} value={id} disabled={id === PAUSE && pausing} onClick={id === PAUSE ? pause : close}
            render={id === PAUSE ? undefined : <Link href={id} />}
            className="flex h-10 cursor-pointer items-center gap-3 rounded-md px-3 outline-none select-none data-disabled:opacity-50 data-highlighted:bg-accent">
            <Icon size={16} className="shrink-0 text-muted-foreground" aria-hidden />
            <span className="truncate font-medium">{label}</span>
            {detail && <span className="shrink-0 text-muted-foreground">{detail}</span>}
            {keys && <span aria-hidden className="ml-auto flex shrink-0 gap-3 max-md:hidden">{keys.map(key =>
              <kbd key={key} className="grid size-5 place-items-center rounded-sm border border-input font-sans text-xs text-muted-foreground uppercase">{key}</kbd>)}</span>}
          </Autocomplete.Item>;
        }}</Autocomplete.Collection>
      </Autocomplete.Group>}
    </Autocomplete.List>
    <Autocomplete.Empty><p className="px-5 py-4 text-muted-foreground">{searching ? 'Searching…' : 'Nothing found.'}</p></Autocomplete.Empty>
    {failed && <p role="alert" className="border-t px-5 py-2.5 text-muted-foreground">Some results couldn’t be loaded.</p>}
  </Autocomplete.Root>;
}
