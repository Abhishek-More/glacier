// Shared by the browser and the server. `ref` is the short name the model uses for an item, unique within a chat.
export type PostItem = {
  ref: string; id: string; at: string; title: string; account: string; preview: string | null; href: string;
  channels: { platform: string; state: string; error: string | null }[];
};
export type VideoItem = { ref: string; id: string; at: string; title: string; brand: string; status: string; preview: string | null; href: string };
export type CommentItem = {
  ref: string; id: string; at: string; title: string; account: string; platform: string; body: string; reply: string | null; status: string; href: string;
};
export type Block = { type: 'posts'; items: PostItem[] } | { type: 'videos'; items: VideoItem[] } | { type: 'comments'; items: CommentItem[] };
export type Part = { type: 'text'; text: string } | Block;
export type Reply = { role: 'assistant'; steps: string[]; parts: Part[]; error?: string; stopped?: boolean };
export type Message = { role: 'user'; text: string } | Reply;

/** One line of the reply stream. `step` is what it's doing now, `did` the same thing once it's done. */
export type Event = { text: string } | { block: Block } | { step: string; did: string } | { title: string } | { error: string } | { done: true };

export const MAX_MESSAGE = 4000;

/** Adds streamed text or a block to a reply, joining text that runs on. */
export function append(parts: Part[], next: Part): Part[] {
  const last = parts.at(-1);
  if (next.type !== 'text' || last?.type !== 'text') return [...parts, next];
  return [...parts.slice(0, -1), { type: 'text', text: last.text + next.text }];
}
