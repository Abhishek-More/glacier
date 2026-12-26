import type { Tag } from '../../../lib/tags';
import { storedUploads } from './actions';
import { NONE, SHARED, type Brand, type Destination, type Product, type Render, type Start } from './types';

// Uploads no post uses are deleted after a week.
const KEEP_MS = 7 * 86_400_000;
// Browsers give a site about 5 MB. The longest post that can be sent is far below this.
const MAX_CHARACTERS = 100_000;
// Raise when Start changes shape, so older ones are dropped.
const VERSION = 1;

export type Unfinished = { start: Start; name: string; at: number };
type Known = { brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[]; tags: Tag[]; slots: Record<string, string[]> };

// Storage can be full, turned off or blocked. Compose works without it.
export function clear(key: string) {
  try { localStorage.removeItem(key); } catch {}
}

export function save(key: string, start: Start) {
  const { source } = start;
  // The preview's own address ends with the page.
  const lasting = { ...start, source: source?.kind === 'upload' ? { ...source, url: source.path } : source };
  try {
    const text = JSON.stringify({ version: VERSION, at: Date.now(), start: lasting });
    if (text.length <= MAX_CHARACTERS) localStorage.setItem(key, text);
  } catch {}
}

/** The post left unfinished in this browser, without whatever is gone by now. Null when there is nothing worth resuming. */
export async function load(key: string, known: Known): Promise<Unfinished | null> {
  try {
    const saved: { version: number; at: number; start: Start } | null = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!saved) return null;
    const found = saved.version === VERSION && saved.at > Date.now() - KEEP_MS && await current(saved.start, known);
    if (found) return { ...found, at: saved.at };
    clear(key);
  } catch {}
  return null;
}

async function current(start: Start, { brands, destinations, products, renders, tags, slots }: Known) {
  const uploads = [start.source?.kind === 'upload' ? start.source.id : '', start.cover?.uploadId ?? ''].filter(Boolean);
  // If this can't be checked now, publish() still does.
  const stored = uploads.length ? await storedUploads(uploads).catch(() => uploads) : [];
  const { source } = start;
  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  const video = source && (render || stored.includes(source.id)) ? source : null;
  const brandKey = start.brandKey === NONE || brands.some(b => b.id === start.brandKey) ? start.brandKey : '';
  const text = { ...start.edits[SHARED], ...Object.values(start.edits).find(e => e.title || e.body) };
  if (!video && !text.title && !text.body) return null;
  return {
    name: text.title || (source?.kind === 'upload' ? source.name : render?.title) || text.body?.slice(0, 80) || 'Untitled',
    start: {
      ...start, brandKey, source: video,
      cover: video && start.cover && stored.includes(start.cover.uploadId) ? start.cover : null,
      selected: start.selected.filter(id => destinations.some(d => d.id === id && (d.brandId ?? NONE) === brandKey && !d.disabled && !d.reconnect)),
      productIds: start.productIds.filter(id => products.some(p => p.id === id && p.brandId === brandKey)),
      tags: start.tags.filter(id => tags.some(t => t.id === id)),
      // null is a time picked by hand.
      slot: start.slot && !slots[brandKey]?.includes(start.slot) ? undefined : start.slot,
      note: video ? undefined : 'The video is no longer here. Choose or upload it again. Your text is kept.',
    } satisfies Start,
  };
}
