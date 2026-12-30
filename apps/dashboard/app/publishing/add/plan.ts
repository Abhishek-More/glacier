import { platform } from '../../../lib/format';
import { postCopy } from '../../../lib/hashtags';
import { textProblem } from '../../../lib/post-rules';
import type { PostingTimes } from '../../../lib/posting-times';
import type { PublishRequest } from '../../../lib/publish';
import { instant, nextTimes } from '../../../lib/slots';
import { MAX_CHANNELS, type Brand as BaseBrand, type Destination } from '../new/types';
import { brandKey, fileKey, parseTime, type Line } from './files';

export type Brand = BaseBrand & { color: string };

/** One video on its way out. */
export type Row = {
  /** Also its request id for as long as it is listed, so sending it again never posts it twice. */
  id: string;
  file: File;
  path: string;
  /** undefined until its picture is drawn, null when the browser can't. */
  thumb?: string | null;
  brandId: string | null;
  title: string;
  /** Typed here. Null: `written`, then the brand's default caption and hashtags. */
  caption: string | null;
  written: string;
  /** AI wrote `written`, so it may be written over. */
  ai: boolean;
  /** Channels of the brand it doesn't go to. */
  off: string[];
  tags: string[];
  /** Picked by hand or by a sheet. Null: the brand's next free time. */
  at: number | null;
  /** Its stored file. */
  upload: string | null;
  uploadError: string;
  /** What a sheet asked for and couldn't have. */
  notes: { brand?: string; time?: string };
  /** Why it wasn't saved. */
  failed: string;
  /** Sent without an answer. Sending repeats exactly this. */
  pending: PublishRequest | null;
};

export type List = { rows: Row[]; /** Sheet rows whose video isn't here yet. */ waiting: Line[] };
/** Without `daily`, each brand posts at its own times. */
export type Plan = { daily: string | null; from: string };
export type Sent = { id: string; brandId: string | null; at: number; file: string; type: PublishRequest['type'] };
/** The plan's day and time are in `zone`, the viewer's. The brands' own `times` are in `home`, the workspace's. */
export type Clock = { plan: Plan; times: Record<string, PostingTimes>; zone: string; home: string; now: number };

/** The same file in two folders is two videos, because it may go to two brands. */
export const fileId = (file: File, path: string) => `${path}:${file.size}:${file.lastModified}`;

export const channelsOf = (destinations: Destination[], brandId: string | null) =>
  destinations.filter(d => brandId && d.brandId === brandId && !d.disabled && !d.reconnect).slice(0, MAX_CHANNELS);

export function captionOf(row: Row, brand?: Brand) {
  if (row.caption !== null) return row.caption;
  const { body, hashtags } = postCopy(row.written, brand);
  return [body, hashtags].filter(Boolean).join('\n\n');
}

/** The brand with this name, or null. Null too when two brands go by it. */
export function named(brands: Brand[], name: string) {
  const found = brands.filter(b => brandKey(b.name) === brandKey(name));
  return found.length === 1 ? found[0].id : null;
}

/** A video as it arrives. The nearest folder named after a brand decides whose it is. */
export function newRow(file: File, path: string, brands: Brand[], fallback: string | null): Row {
  const folders = path.split('/').slice(0, -1).reverse();
  return {
    id: crypto.randomUUID(), file, path, brandId: folders.map(name => named(brands, name)).find(id => id) ?? fallback,
    title: file.name.replace(/\.mp4$/i, '').replaceAll('_', ' ').trim(), caption: null, written: '', ai: false,
    off: [], tags: [], at: null, upload: null, uploadError: '', notes: {}, failed: '', pending: null,
  };
}

function fill(row: Row, line: Line, brands: Brand[], zone: string): Row {
  const brandId = line.brand ? named(brands, line.brand) : row.brandId;
  const at = line.time ? parseTime(line.time, zone) : row.at;
  return {
    ...row, brandId, at, failed: '',
    off: brandId === row.brandId ? row.off : [],
    title: line.title || row.title,
    ...(line.caption && { written: line.caption, ai: false, caption: null }),
    notes: {
      brand: line.brand && !brandId ? `Your sheet says “${line.brand}”, which isn’t one of your brands.` : undefined,
      time: line.time && !at ? `Your sheet says “${line.time}”. Write times like 2027-01-04 09:00, or pick one here.` : undefined,
    },
  };
}

/** Adds videos and sheet rows. Each sheet row fills in one video with its file name, whichever of the two came first. */
export function merge(list: List, videos: Row[], lines: Line[], brands: Brand[], zone: string): List {
  const rows = [...list.rows, ...videos];
  const filled = new Set<number>();
  const keys = new Set(lines.map(line => fileKey(line.file)));
  // A newer sheet replaces what an older one said about the same file.
  const waiting = [...lines, ...list.waiting.filter(line => !keys.has(fileKey(line.file)))].filter(line => {
    const same = rows.flatMap((row, i) => !filled.has(i) && !row.pending && fileKey(row.file.name) === fileKey(line.file) ? [i] : []);
    const brandId = named(brands, line.brand);
    const i = same.find(i => rows[i].brandId === brandId) ?? same[0];
    if (i === undefined) return true;
    filled.add(i);
    rows[i] = fill(rows[i], line, brands, zone);
    return false;
  });
  return { rows, waiting };
}

/** When each video goes out: the time picked by hand or already asked for, or its brand's next free one in list order. */
export function schedule(rows: Row[], sent: Sent[], { plan, times, zone, home, now }: Clock) {
  const result = new Map(rows.flatMap(row => {
    const at = row.pending ? Date.parse(row.pending.date) : row.at;
    return at === null ? [] : [[row.id, at] as const];
  }));
  for (const [brandId, own] of Map.groupBy(rows, row => row.brandId)) {
    if (!brandId) continue;
    const open = own.filter(row => !result.has(row.id));
    const taken = [...times[brandId]?.taken ?? [], ...sent.flatMap(s => s.brandId === brandId ? s.at : []), ...own.flatMap(row => result.get(row.id) ?? [])];
    nextTimes({ times: plan.daily ? [plan.daily] : times[brandId]?.times ?? [], taken, now, zone: plan.daily ? zone : home, from: instant(plan.from, '00:00', zone), count: open.length })
      .forEach((at, i) => result.set(open[i].id, Date.parse(at)));
  }
  return result;
}

/** New times for the chosen videos: `first` for the first one, then their brands' next free times after it. */
export function follow(rows: Row[], chosen: Set<string>, first: number, sent: Sent[], clock: Clock) {
  const [head, ...rest] = rows.filter(row => chosen.has(row.id));
  const others = rows.filter(row => !chosen.has(row.id) && row.at !== null);
  const moved = [...others, { ...head, at: first }, ...rest.map(row => ({ ...row, at: null }))];
  // The day everything starts may be later than the time picked for these.
  return schedule(moved, sent, { ...clock, plan: { ...clock.plan, from: '' }, now: Math.max(clock.now, first) });
}

/** Why this video can't be sent yet, or null. */
export function problemOf(row: Row, brand: Brand | undefined, destinations: Destination[], at: number | undefined, now: number) {
  // Whatever it says now, it is sent as it was.
  if (row.pending) return null;
  if (!brand) return row.notes.brand ?? 'Choose a brand.';
  const channels = channelsOf(destinations, brand.id);
  if (!channels.length) return `${brand.name} has no channel that can post. Connect one in Brands.`;
  const chosen = channels.filter(d => !row.off.includes(d.id));
  if (!chosen.length) return 'Choose at least one channel.';
  if (row.notes.time) return row.notes.time;
  if (at === undefined) return 'No free time in the next year. Pick one.';
  if (at < now + 5 * 60_000) return 'That time has passed. Pick another one.';
  if (at > now + 365 * 86_400_000) return 'Pick a time within a year.';
  const title = row.title.trim(), caption = captionOf(row, brand).trim();
  for (const d of chosen) {
    const problem = textProblem(d.identifier, d.name, platform(d.identifier).key === 'instagram' ? '' : title, caption);
    if (problem) return problem;
  }
  return caption.length > 5000 ? 'Shorten the caption to 5,000 characters.' : null;
}

export function toRequest(row: Row, brand: Brand, destinations: Destination[], at: number, type: 'schedule' | 'draft'): PublishRequest {
  return {
    requestId: row.id, source: { uploadId: row.upload! }, brandId: brand.id, tags: row.tags, cover: null, madeWithAi: brand.madeWithAi,
    type, date: new Date(at).toISOString(),
    destinations: channelsOf(destinations, brand.id).filter(d => !row.off.includes(d.id)).map(d => ({
      // Instagram has no title.
      id: d.id, title: platform(d.identifier).key === 'instagram' ? '' : row.title.trim(), caption: captionOf(row, brand).trim(), hashtags: '', visibility: 'public',
    })),
  };
}
