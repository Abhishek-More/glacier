// Shared by the browser and the server. `ref` is the short name the model uses for an item, unique within a chat.
export type PostItem = {
  ref: string; id: string; at: string; title: string; account: string; preview: string | null; href: string;
  channels: { id: string; platform: string; state: string; error: string | null }[];
};
export type VideoItem = { ref: string; id: string; at: string; title: string; brand: string; status: string; preview: string | null; href: string };
export type CommentItem = {
  ref: string; id: string; at: string; title: string; account: string; platform: string; body: string; reply: string | null; status: string; href: string;
};
export type Block = { type: 'posts'; items: PostItem[] } | { type: 'videos'; items: VideoItem[] } | { type: 'comments'; items: CommentItem[] };

/** What a Confirm card shows. The change itself stays on the server; pressing the button only sends the card's id. */
export type ChangeView = {
  confirm: string; dismiss: string; danger?: boolean; note?: string;
  items?: { title: string; detail?: string; preview?: string | null; platforms?: string[]; from?: string; to?: string; day?: string }[];
  comment?: { platform: string; title: string; body: string };
  /** The reply to `comment`, which the operator can edit before sending. */
  reply?: string;
  rows?: { label: string; from?: string; to: string }[];
  text?: string;
  /** Its button uploads to YouTube, now or at the post's time, which needs YouTube's notice beside it. */
  youtube?: boolean;
};
export type ChangeResult = { ok: boolean; text: string; detail?: string; platforms?: string[]; href?: string };
export type Decision = {
  state: 'waiting' | 'working' | 'done' | 'failed' | 'dismissed' | 'replaced';
  results: ChangeResult[] | null; reply: string | null; undo: boolean;
};
export type Decisions = Record<string, Decision>;
export const WAITING: Decision = { state: 'waiting', results: null, reply: null, undo: false };

export type Shown = Block | { type: 'change'; id: string; view: ChangeView };
export type Part = { type: 'text'; text: string } | Shown;
/** `next` is what the person might say next, in their words. */
export type Reply = { role: 'assistant'; steps: string[]; parts: Part[]; next?: string[]; error?: string; stopped?: boolean };
/** A video the operator uploaded, already stored. `id` is its manual_uploads row. */
export type Upload = { id: string; name: string; url: string };
/** Something a message names exactly. Its text has the same name after an @. */
export type Mention = { kind: 'brand' | 'channel' | 'video'; id: string; name: string };
/** A row of the menu that opens after an @. */
export type Mentionable = Mention & { detail: string; platform?: string; preview?: string | null };
export type Message = { role: 'user'; text: string; videos?: Upload[]; mentions?: Mention[] } | Reply;

/** One line of the reply stream. `step` is what it's doing now, `did` the same thing once it's done. */
export type Event = { text: string } | { block: Shown } | { changes: Decisions } | { step: string; did: string } | { title: string } | { next: string[] } | { error: string } | { done: true };

export const MAX_MESSAGE = 4000;
export const MAX_REPLY = 500;
export const MAX_VIDEOS = 5;
export const MAX_MENTIONS = 10;

/** Adds streamed text or a block to a reply, joining text that runs on. */
export function append(parts: Part[], next: Part): Part[] {
  const last = parts.at(-1);
  if (next.type !== 'text' || last?.type !== 'text') return [...parts, next];
  return [...parts.slice(0, -1), { type: 'text', text: last.text + next.text }];
}
