import type { Extras } from '../../../components/post-options';
import { count, hasTitle, platform } from '../../../lib/format';
import { captionLimit, postCopy, tagList } from '../../../lib/hashtags';
import { tiktokProblem } from '../../../lib/post-rules';
import type { PostingTimes } from '../../../lib/posting-times';
import type { PublishRequest } from '../../../lib/publish';
import { instant, nextTimes } from '../../../lib/slots';
import { brandKey, fileKey, parseTime, type Line } from './files';
import {
  blank, MAX_CHANNELS, NONE, occurrences, SHARED,
  type Brand as BaseBrand, type Destination, type Fields, type Product, type Render, type Start,
} from './types';

export type Brand = BaseBrand & { color: string };

/** One video on its way out. */
export type Row = Start & {
  /** Also its request id for as long as it is here, so sending it again never posts it twice. */
  id: string;
  /** Null for a library video, and for one uploaded on an earlier visit. */
  file: File | null;
  path: string;
  /** undefined until its picture is drawn, null when the browser can't. */
  thumb?: string | null;
  uploadError: string;
  /** AI wrote `written`, so it may be written over. */
  aiWritten: boolean;
  /** What a sheet asked for and couldn't have. */
  notes: { brand?: string; time?: string };
  /** Why TikTok won't take a direct post of it right now, or ''. */
  tiktokLimit: string;
  /** Why it wasn't saved. */
  failed: string;
  /** Sent without an answer. Sending repeats exactly this. */
  pending: PublishRequest | null;
};

export type Known = { brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[] };
export type List = { rows: Row[]; /** Sheet rows whose video isn't here yet. */ waiting: Line[] };
/** Without `daily`, each brand posts at its own times. */
export type Plan = { daily: string | null; from: string };
export type Sent = { id: string; brandKey: string; at: number; file: string; type: PublishRequest['type'] };
/**
 * The plan's day and time are in `zone`, the viewer's. The brands' own `times` are in `home`, the workspace's. Without
 * `times` there is no telling which ones are free, so none are suggested.
 */
export type Clock = { plan: Plan; times: Record<string, PostingTimes> | null; zone: string; home: string; now: number };

// Instagram's limit since December 2025, counting those in the caption.
export const MAX_HASHTAGS = 5;
export const hashtagCount = (text: string) => text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
const LEAD_MS = 5 * 60_000;
const YEAR_MS = 365 * 86_400_000;

export const account = (d: Destination) => d.profile ? `@${d.profile.replace(/^@/, '')}` : d.name;

/** The same file in two folders is two videos, because it may go to two brands. */
export const fileId = (file: File, path: string) => `${path}:${file.size}:${file.lastModified}`;

export const channelsOf = (destinations: Destination[], key: string) => destinations.filter(d => key && (d.brandId ?? NONE) === key);
/** Unmatched channels belong to nobody, so "No brand" starts empty. Accounts that would fail are left out too. */
export const defaults = (destinations: Destination[], key: string) =>
  key === NONE ? [] : channelsOf(destinations, key).filter(d => !d.disabled && !d.reconnect).slice(0, MAX_CHANNELS).map(d => d.id);
// Who can see a direct post was chosen from what one TikTok account allows, so it can't follow the video to another.
const asDraft = ({ options }: Row): Partial<Row> => ({ options: { ...options, tiktok: undefined }, tiktokLimit: '' });
/** What follows from a video changing brands: other channels, and products of its own. What was typed stays. */
export const toBrand = (row: Row, key: string, destinations: Destination[]): Partial<Row> => key === row.brandKey ? {}
  : { brandKey: key, selected: defaults(destinations, key), productIds: [], ai: null, notes: { ...row.notes, brand: undefined }, ...asDraft(row) };
/** Chooses a channel, or leaves it out again. */
export const toggle = (row: Row, { id, identifier }: Destination): Partial<Row> => ({
  selected: row.selected.includes(id) ? row.selected.filter(other => other !== id) : [...row.selected, id], ...(platform(identifier).key === 'tiktok' && asDraft(row)),
});

export type Post = { channel: Destination; key: string; fields: Fields; caption: string; hashtags: string; text: string };

export type Composed = {
  render: Render | undefined;
  brand: Brand | undefined;
  /** Every channel of the brand, chosen or not. */
  channels: Destination[];
  /** What each platform says unless it has words of its own. */
  shared: Fields;
  posts: Post[];
  /** One post for each platform. */
  platforms: Post[];
  extras: Extras;
};

/** Everything a video's posts will say, and where they go. */
export function compose(row: Row, { brands, destinations, products, renders }: Known): Composed {
  const { source, edits } = row;
  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  const brand = brands.find(b => b.id === row.brandKey);
  const channels = channelsOf(destinations, row.brandKey);
  const chosen = channels.filter(d => row.selected.includes(d.id) && !d.disabled && !d.reconnect && !render?.postedTo.includes(d.id));
  const linked = products.filter(p => p.brandId === row.brandKey && row.productIds.includes(p.id));
  const links = [linked.some(p => p.affiliate) && brand?.disclosure.trim(), ...linked.map(p => `${p.name}: ${p.link}`)].filter(Boolean).join('\n');
  const shared: Fields = { title: render?.title ?? '', ...postCopy(row.written || render?.caption, brand), ...edits[SHARED] };
  const posts: Post[] = chosen.map(channel => {
    const key = platform(channel.identifier).key;
    // Instagram and TikTok have no video title. Only a custom opening line belongs in their captions.
    const fields = { ...shared, title: hasTitle(key) ? shared.title : '', ...edits[key] };
    const caption = [!hasTitle(key) && fields.title.trim(), fields.body.trim(), links].filter(Boolean).join('\n\n');
    const hashtags = tagList(fields.hashtags, caption).join(' ');
    return { channel, key, fields, caption, hashtags, text: [caption, hashtags].filter(Boolean).join('\n\n') };
  });
  // Channels without a brand can include several TikTok accounts. One choice can't be for all of them, so they get drafts.
  const direct = posts.filter(p => p.key === 'tiktok').length === 1;
  const extras: Extras = { visibility: row.visibility, madeWithAi: row.ai ?? brand?.madeWithAi ?? false, options: direct ? row.options : { ...row.options, tiktok: undefined } };
  return { render, brand, channels, shared, posts, platforms: [...new Map(posts.map(p => [p.key, p])).values()], extras };
}

/** Something to do before a video can go out. `missing` when it only isn't filled in yet, so nothing is wrong. */
export type Problem = { field: 'video' | 'brand' | 'channels' | 'title' | 'caption' | 'tiktok' | 'when'; text: string; platform?: string; missing?: boolean };

/** Why this video can't be sent yet. A video still uploading isn't a problem. `at` is when it goes out, unless it does now. */
export function problemsOf(row: Row, { render, brand, posts, platforms, extras: { options: { tiktok } } }: Composed, at: number | undefined, { now, home }: Clock): Problem[] {
  // Whatever it says now, it is sent as it was.
  if (row.pending) return [];
  const found: Problem[] = [];
  if (row.uploadError) found.push({ field: 'video', text: row.uploadError });
  else if (row.source?.kind === 'video' ? !render : !row.source && !row.file) found.push({ field: 'video', text: 'Choose a video.', missing: true });
  if (!row.brandKey) found.push(row.notes.brand ? { field: 'brand', text: row.notes.brand } : { field: 'brand', text: 'Choose a brand.', missing: true });
  else if (!posts.length) found.push({ field: 'channels', text: brand ? `Choose a channel of ${brand.name}.` : 'Choose at least one channel.', missing: true });
  for (const { key, fields, caption, hashtags, text } of platforms) {
    const { name } = platform(key), title = fields.title.trim(), over = text.length - captionLimit(key), tags = hashtagCount(text);
    if (key === 'youtube' && !title) found.push({ field: 'title', platform: key, text: 'Add a title for YouTube.', missing: true });
    if (title.length > 100) found.push({ field: 'title', platform: key, text: `Shorten the ${name} title to 100 characters.` });
    if (caption.length > 5000) found.push({ field: 'caption', platform: key, text: `Shorten the ${name} caption and links to 5,000 characters.` });
    else if (over > 0) found.push({ field: 'caption', platform: key, text: `Shorten the ${name} text by ${count(over, 'character')}.` });
    if (hashtags.length > 1000) found.push({ field: 'caption', platform: key, text: `Shorten the ${name} hashtags to 1,000 characters.` });
    if (key === 'instagram' && tags > MAX_HASHTAGS) found.push({ field: 'caption', platform: key, text: `Instagram takes up to ${MAX_HASHTAGS} hashtags. Remove ${tags - MAX_HASHTAGS}.` });
  }
  if (tiktok) {
    const text = tiktokProblem(tiktok);
    if (text) found.push({ field: 'tiktok', platform: 'tiktok', text, missing: !tiktok.privacy || !tiktok.promotes?.length });
    if (row.tiktokLimit) found.push({ field: 'tiktok', platform: 'tiktok', text: row.tiktokLimit });
  }
  if (row.now) return found;
  if (row.notes.time) found.push({ field: 'when', text: row.notes.time });
  else if (at === undefined) {
    if (row.brandKey) found.push({ field: 'when', text: 'Pick a time.', missing: true });
  } else if (at < now + LEAD_MS) found.push({ field: 'when', text: 'That time has passed. Pick another one.' });
  else if (at > now + YEAR_MS) found.push({ field: 'when', text: 'Pick a time within a year.' });
  else if (occurrences(at, row.repeat, home).at(-1)! > now + YEAR_MS) found.push({ field: 'when', text: 'The last repeat is more than a year from now. Repeat it fewer times.' });
  return found;
}

/** The brand with this name, or null. Null too when two brands go by it. */
export function named(brands: Brand[], name: string) {
  const found = brands.filter(b => brandKey(b.name) === brandKey(name));
  return found.length === 1 ? found[0].id : null;
}

export const newRow = (start: Partial<Row>): Row =>
  ({ ...blank, file: null, path: '', uploadError: '', aiWritten: false, notes: {}, tiktokLimit: '', failed: '', pending: null, ...start, id: start.requestId ?? crypto.randomUUID() });

/** A video as it arrives. The nearest folder named after a brand decides whose it is. */
export function fileRow(file: File, path: string, { brands, destinations }: Known, fallback: string | null): Row {
  const folders = path.split('/').slice(0, -1).reverse();
  const key = folders.map(name => named(brands, name)).find(id => id) ?? fallback ?? '';
  return newRow({ file, path, brandKey: key, selected: defaults(destinations, key) });
}

/** A file's name as a title, to tell the videos of a list apart. One video on its own starts without. */
export const titled = (row: Row): Row => row.edits[SHARED]?.title !== undefined || !row.file ? row
  : { ...row, edits: { ...row.edits, [SHARED]: { ...row.edits[SHARED], title: row.file.name.replace(/\.mp4$/i, '').replaceAll('_', ' ').trim().slice(0, 100) } } };

/** Changes what a video says everywhere. */
export const share = (row: Row, fields: Partial<Fields>): Partial<Row> => ({ edits: { ...row.edits, [SHARED]: { ...row.edits[SHARED], ...fields } } });

/** A caption to start from, in place of the one before it. */
export function writeOver(row: Row, written: string, aiWritten: boolean): Partial<Row> {
  const { body: _, hashtags: __, ...rest } = row.edits[SHARED] ?? {};
  return { written, aiWritten, edits: { ...row.edits, [SHARED]: rest } };
}
/** Nobody wrote its caption yet, or AI did. */
export const unwritten = (row: Row) => row.edits[SHARED]?.body === undefined ? !row.written || row.aiWritten : !row.edits[SHARED].body.trim();

function fill(row: Row, line: Line, { brands, destinations }: Known, zone: string): Row {
  const key = line.brand ? named(brands, line.brand) ?? '' : row.brandKey;
  const at = line.time ? parseTime(line.time, zone) : row.at;
  const next = { ...row, ...toBrand(row, key, destinations), at, failed: '', notes: {
    brand: line.brand && !key ? `Your sheet says “${line.brand}”, which isn’t one of your brands.` : undefined,
    time: line.time && !at ? `Your sheet says “${line.time}”. Write times like 2027-01-04 09:00, or pick one here.` : undefined,
  } };
  const worded = line.caption ? { ...next, ...writeOver(next, line.caption, false) } : next;
  return line.title ? { ...worded, ...share(worded, { title: line.title }) } : worded;
}

/** Adds videos and sheet rows. Each sheet row fills in one video with its file name, whichever of the two came first. */
export function merge(list: List, videos: Row[], lines: Line[], known: Known, zone: string): List {
  const rows = [...list.rows, ...videos];
  const filled = new Set<number>();
  const keys = new Set(lines.map(line => fileKey(line.file)));
  // A newer sheet replaces what an older one said about the same file.
  const waiting = [...lines, ...list.waiting.filter(line => !keys.has(fileKey(line.file)))].filter(line => {
    const same = rows.flatMap((row, i) => !filled.has(i) && !row.pending && row.file && fileKey(row.file.name) === fileKey(line.file) ? [i] : []);
    const key = named(known.brands, line.brand);
    const i = same.find(i => rows[i].brandKey === key) ?? same[0];
    if (i === undefined) return true;
    filled.add(i);
    rows[i] = fill(rows[i], line, known, zone);
    return false;
  });
  return { rows, waiting };
}

/** Every time a brand is busy: posts it already has, and other videos here, with their repeats. */
function taken(key: string, others: Row[], at: Map<string, number>, sent: Sent[], { times, home }: Clock) {
  return [...times?.[key]?.taken ?? [], ...sent.flatMap(s => s.brandKey === key ? s.at : []),
    ...others.flatMap(row => at.has(row.id) ? occurrences(at.get(row.id)!, row.repeat, home) : [])];
}
const next = (key: string, busy: number[], { plan, times, zone, home, now }: Clock, count: number) => !times || key === NONE ? []
  : nextTimes({ times: plan.daily ? [plan.daily] : times[key]?.times ?? [], taken: busy, now, zone: plan.daily ? zone : home, from: instant(plan.from, '00:00', zone), count }).map(at => Date.parse(at));

/** When each video goes out: the time picked by hand or already asked for, or its brand's next free one in list order. */
export function schedule(rows: Row[], sent: Sent[], clock: Clock) {
  const result = new Map(rows.flatMap(row => {
    const at = row.pending ? Date.parse(row.pending.date) : row.at;
    return at === null ? [] : [[row.id, at] as const];
  }));
  for (const [key, own] of Map.groupBy(rows, row => row.brandKey)) {
    if (!key) continue;
    const open = own.filter(row => !result.has(row.id));
    next(key, taken(key, own, result, sent, clock), clock, open.length).forEach((at, i) => result.set(open[i].id, at));
  }
  return result;
}

/** The videos in the order the list shows them: without a brand first, then brand by brand. */
export const byBrand = (rows: Row[], brands: Brand[]) => [
  { id: '', name: 'Needs a brand', brand: undefined }, ...brands.map(brand => ({ id: brand.id, name: brand.name, brand })), { id: NONE, name: 'No brand', brand: undefined },
].map(group => ({ ...group, rows: rows.filter(row => row.brandKey === group.id) })).filter(group => group.rows.length);

/** The next free times of one video's brand, to pick from. */
export function freeTimes(row: Row, rows: Row[], at: Map<string, number>, sent: Sent[], clock: Clock, count = 4) {
  if (!row.brandKey) return [];
  return next(row.brandKey, taken(row.brandKey, rows.filter(r => r.id !== row.id && r.brandKey === row.brandKey), at, sent, clock), clock, count);
}

/** New times for the chosen videos: `first` for the first one, then their brands' next free times after it. */
export function follow(rows: Row[], chosen: Set<string>, first: number, sent: Sent[], clock: Clock) {
  const [head, ...rest] = rows.filter(row => chosen.has(row.id));
  const others = rows.filter(row => !chosen.has(row.id) && row.at !== null);
  const moved = [...others, { ...head, at: first }, ...rest.map(row => ({ ...row, at: null }))];
  // The day everything starts may be later than the time picked for these.
  return schedule(moved, sent, { ...clock, plan: { ...clock.plan, from: '' }, now: Math.max(clock.now, first) });
}

export function toRequest(row: Row, { brand, posts, extras }: Composed, at: number | undefined, type: PublishRequest['type']): PublishRequest {
  const source = row.source!;
  return {
    requestId: row.id, type, date: new Date(type === 'now' || at === undefined ? Date.now() : at).toISOString(),
    source: source.kind === 'video' ? { videoId: source.id } : { uploadId: source.id },
    brandId: brand?.id ?? null, tags: row.tags, cover: row.cover && { uploadId: row.cover.uploadId, ms: row.cover.ms }, madeWithAi: extras.madeWithAi,
    firstComment: row.firstComment.trim(),
    // A library video goes to each channel once.
    repeat: type === 'now' || source.kind === 'video' ? null : row.repeat,
    destinations: posts.map(({ channel, key, fields, caption, hashtags }) => ({
      id: channel.id, title: fields.title.trim(), caption, hashtags, visibility: key === 'youtube' ? row.visibility : 'public', options: extras.options,
    })),
  };
}
