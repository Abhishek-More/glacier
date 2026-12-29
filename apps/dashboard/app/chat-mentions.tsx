import { Layers } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent, type RefObject } from 'react';
import { Still } from '../components/bits';
import { Loading } from '../components/loading';
import { PlatformIcon } from '../components/platform-icon';
import type { Mention, Mentionable } from '../lib/chat';
import { cn } from '../lib/utils';

const LIST = 'chat-mentions';
const MOST = 12;
const KINDS = { brand: 'Brands', channel: 'Channels', video: 'Videos' } as const;

/** Typing @ in `area` lists brands, channels and videos to name exactly. `onPick` gets the new text, and where the cursor goes. */
export function useMentions(area: RefObject<HTMLTextAreaElement | null>, text: string, onPick: (text: string, mention: Mention) => void) {
  const [caret, setCaret] = useState(0);
  const [list, setList] = useState<Mentionable[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [row, setRow] = useState(0);
  /** The @ that is done with, by its place in the text: picked, or closed with Escape. */
  const [closed, setClosed] = useState(-1);
  if (closed >= 0 && text[closed] !== '@') setClosed(-1);

  const typed = /(?:^|\s)@([^@\n]{0,60})$/.exec(text.slice(0, caret))?.[1];
  const start = typed === undefined ? -1 : caret - typed.length - 1;
  const query = typed?.trimStart().toLowerCase() ?? '';
  const asking = start >= 0 && start !== closed && !/^\s/.test(typed!);
  useEffect(() => {
    if (!asking || list) return;
    let left = false;
    setFailed(false);
    fetch('/chat/mentions').then(r => r.ok ? r.json() : Promise.reject()).then(found => { if (!left) setList(found); }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [asking, list]);

  const hits = (list ?? []).filter(m => `${m.name} ${m.detail}`.toLowerCase().includes(query.trim()));
  // With nothing typed yet, a few of each kind. After that, the best names first.
  const shown = query ? hits.sort((a, b) => +b.name.toLowerCase().startsWith(query) - +a.name.toLowerCase().startsWith(query)).slice(0, MOST)
    : (Object.keys(KINDS) as Mention['kind'][]).flatMap(kind => hits.filter(m => m.kind === kind).slice(0, 5));
  const showing = asking && (list ? shown.length > 0 : !query || !failed);
  const at = Math.min(row, shown.length - 1);

  function pick({ kind, id, name }: Mentionable) {
    const before = `${text.slice(0, start)}@${name} `;
    onPick(before + text.slice(caret).replace(/^ /, ''), { kind, id, name });
    setRow(0);
    setClosed(start);
    setCaret(before.length);
    // After React has put the new text in the box.
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(before.length, before.length); });
  }
  /** Whether the menu used the key. */
  function onKey(event: KeyboardEvent) {
    if (!showing) return false;
    if (event.key === 'Escape') setClosed(start);
    else if (!shown.length) return false;
    else if (event.key === 'ArrowDown') setRow((at + 1) % shown.length);
    else if (event.key === 'ArrowUp') setRow((at + shown.length - 1) % shown.length);
    else if ((event.key === 'Enter' && !event.shiftKey) || event.key === 'Tab') pick(shown[at]);
    else return false;
    event.preventDefault();
    return true;
  }

  const menu = showing && <div className="fade absolute inset-x-0 bottom-full z-20 mb-2 max-h-80 overflow-y-auto overscroll-contain rounded-lg border border-input bg-popover p-1 shadow-md">
    {!list ? failed ? <p role="alert" className="px-2 py-1.75 text-muted-foreground">The list couldn’t be loaded. You can still type the name.</p> : <Loading className="min-h-28" />
      : <ul role="listbox" id={LIST} aria-label="Brands, channels and videos">{shown.map((m, i) => <li key={`${m.kind} ${m.id}`} id={`${LIST}-${i}`} role="option" aria-selected={i === at}
        ref={i === at ? el => el?.scrollIntoView({ block: 'nearest' }) : undefined}
        // Pressing must not take the cursor out of the message box.
        onMouseDown={event => event.preventDefault()} onMouseMove={() => { if (i !== at) setRow(i); }} onClick={() => pick(m)}
        className={cn('flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1 max-md:py-2.5', i === at && 'bg-accent')}>
        <span aria-hidden className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-sm bg-muted text-muted-foreground">
          {m.kind === 'channel' ? <PlatformIcon identifier={m.platform!} size={16} /> : m.preview ? <Still src={m.preview} /> : <Layers size={14} />}</span>
        <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
        <span className="shrink-0 text-xs text-muted-foreground">{m.detail || KINDS[m.kind].slice(0, -1)}</span>
      </li>)}</ul>}
  </div>;

  return { menu, onKey,
    /** For the text box: follows the cursor, and says what the menu is doing. */
    props: {
      onSelect: () => { setCaret(area.current?.selectionStart ?? 0); }, onBlur: () => { if (showing) setClosed(start); }, 'aria-autocomplete': 'list' as const,
      'aria-controls': showing && list ? LIST : undefined, 'aria-activedescendant': showing && list ? `${LIST}-${at}` : undefined,
    },
    /** Call with every change of the text, before the cursor event arrives. */
    moved: (to: number) => { setCaret(to); setRow(0); },
  };
}

/** The picked names still in the text. The longest go first, so "Crux Lab" isn't found inside "Crux Lab on YouTube". */
export function stillNamed(text: string, picked: Mention[]) {
  let rest = text;
  return picked.toSorted((a, b) => b.name.length - a.name.length).filter(({ name }) => {
    if (!rest.includes(`@${name}`)) return false;
    rest = rest.replaceAll(`@${name}`, '\n');
    return true;
  });
}

/** Someone's message, with the names they picked standing out. */
export function Named({ text, mentions = [] }: { text: string; mentions?: Mention[] }) {
  if (!mentions.length) return text;
  // The longest first, as in stillNamed().
  const names = mentions.map(m => `@${m.name}`).sort((a, b) => b.length - a.length);
  const split = new RegExp(`(${names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
  return text.split(split).map((part, i) => i % 2 ? <span key={i} className="font-semibold">{part}</span> : part);
}
