import { useSyncExternalStore } from 'react';
import type { Decisions, Mention, Message, Upload } from '../lib/chat';

export type Draft = { text: string; videos: Upload[]; mentions: Mention[] };
/** What a chat needs to come back as it was. `top` is how far it was scrolled, or null when it follows new text. */
export type Kept = Draft & { messages: Message[]; title: string; decisions: Decisions; busy: boolean; queued: Draft | null; top: number | null };
/** `key` changes whenever another chat takes over. A chat writes what it wants kept into its own `kept`. */
type Open = { id: string | null; key: number; kept: Kept };

const KEY = 'glacier-chat';
export const blank = (): Kept => ({ text: '', videos: [], mentions: [], messages: [], title: '', decisions: {}, busy: false, queued: null, top: null });
const PRERENDERED: Open = { id: null, key: 0, kept: blank() };

// The chat lasts as long as the tab: in memory between pages, and in sessionStorage across a reload.
let open: Open | undefined;
const listeners = new Set<() => void>();
function set(next: Open) {
  open = next;
  for (const listener of listeners) listener();
}

function current(): Open {
  if (open) return open;
  let saved: (Draft & Pick<Kept, 'top'> & { id: string | null }) | null = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch {}
  const wanted = window.location.pathname === '/' ? new URLSearchParams(window.location.search).get('chat') : null;
  if (wanted && wanted !== saved?.id) saved = null;
  const { id, ...rest } = saved ?? { ...blank(), id: wanted };
  open = { id, key: id || rest.text || rest.videos.length ? 1 : 0, kept: { ...blank(), ...rest } };
  window.addEventListener('pagehide', () => {
    const { id, kept: { text, videos, mentions, top } } = current();
    try { sessionStorage.setItem(KEY, JSON.stringify({ id, text, videos, mentions, top })); } catch {}
  });
  return open;
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useOpenChat = () => useSyncExternalStore(subscribe, current, () => PRERENDERED);

/** Opens a saved chat, or an empty one for null. */
export function openChat(id: string | null) {
  if (id && id === current().id) return;
  set({ id, key: current().key + 1, kept: blank() });
}
/** The empty chat got its first message, and with it an id. */
export const nameOpenChat = (id: string) => set({ ...current(), id });

/** Which chat the address should name: the one it asks for, which opens, or else the one that is open. */
export function followAddress(wanted: string | null) {
  if (wanted) return openChat(wanted);
  const { id } = current();
  if (id) window.history.replaceState(null, '', `/?chat=${id}`);
}
