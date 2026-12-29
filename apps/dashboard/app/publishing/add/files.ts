import { instant, wall } from '../../../lib/slots';
import { MAX_UPLOAD_BYTES } from '../new/upload';

/** `path` is the folders it was in, then its name. */
export type Found = { file: File; path: string };
export type LeftOut = { name: string; why: string };
/** One row of a sheet. */
export type Line = { id: string; file: string; brand: string; title: string; caption: string; time: string };

// Macs keep accents apart from their letters in file names; people type them together.
const plain = (text: string) => text.normalize('NFC').toLowerCase().trim();
/** For matching a folder or a sheet's cell to a brand. */
export const brandKey = (name: string) => plain(name).replace(/[\s_-]+/g, '');
/** For matching a sheet's row to a video. */
export const fileKey = (name: string) => plain(name.split(/[\\/]/).pop()!).replace(/\.mp4$/, '');

async function walk(entry: FileSystemEntry, unread: LeftOut[]): Promise<Found[]> {
  try {
    if (entry.isFile) {
      const { promise, resolve, reject } = Promise.withResolvers<File>();
      (entry as FileSystemFileEntry).file(resolve, reject);
      return [{ file: await promise, path: entry.fullPath.slice(1) }];
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const found: Found[] = [];
    // Browsers hand over a big folder in parts, 100 files at a time in Chrome.
    for (;;) {
      const { promise, resolve, reject } = Promise.withResolvers<FileSystemEntry[]>();
      reader.readEntries(resolve, reject);
      const part = await promise;
      if (!part.length) return found;
      found.push(...(await Promise.all(part.map(e => walk(e, unread)))).flat());
    }
  } catch {
    unread.push({ name: entry.name, why: 'Couldn’t be read' });
    return [];
  }
}

/** Every file in a drop, folders included. */
export async function dropped(data: DataTransfer) {
  // The browser empties the list as soon as this waits, so take every entry first.
  const entries = [...data.items].map(item => item.webkitGetAsEntry()).filter(entry => entry !== null);
  const unread: LeftOut[] = [];
  return { found: (await Promise.all(entries.map(entry => walk(entry, unread)))).flat(), unread };
}

export const picked = (files: FileList): Found[] => [...files].map(file => ({ file, path: file.webkitRelativePath || file.name }));

/** Tells videos and sheets from what can't be used. */
export function sortOut(found: Found[]) {
  const videos: Found[] = [], sheets: File[] = [], leftOut: LeftOut[] = [];
  for (const item of found.toSorted((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }))) {
    const { name, size } = item.file;
    // Files the system hides, such as .DS_Store. Nobody meant to add those.
    if (name.startsWith('.')) continue;
    if (/\.csv$/i.test(name)) sheets.push(item.file);
    else if (!/\.mp4$/i.test(name)) leftOut.push({ name, why: 'Not an MP4' });
    else if (!size) leftOut.push({ name, why: 'Empty' });
    else if (size > MAX_UPLOAD_BYTES) leftOut.push({ name, why: `Over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB` });
    else videos.push(item);
  }
  return { videos, sheets, leftOut };
}

/** A CSV's cells. Quoted ones may hold commas, line breaks and doubled quotes. */
export function parseCsv(text: string) {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (source[i + 1] === '"') cell += source[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === ',' || c === '\n') {
      rows.at(-1)!.push(cell);
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter(row => row.some(value => value.trim()));
}

const COLUMNS = ['file', 'brand', 'title', 'caption', 'time'] as const;

/** A sheet's rows, or null without a "file" column to match videos by. */
export function readSheet(text: string): Line[] | null {
  const [head = [], ...rows] = parseCsv(text);
  const names = head.map(name => name.trim().toLowerCase());
  if (!names.includes('file')) return null;
  return rows.map(row => ({
    id: crypto.randomUUID(),
    ...Object.fromEntries(COLUMNS.map(name => [name, row[names.indexOf(name)]?.trim() ?? ''])) as Record<typeof COLUMNS[number], string>,
  })).filter(line => line.file);
}

/** A sheet with one example row, as a link's address. */
export function template(brand: string, day: string) {
  const example = ['quiet-feet.mp4', brand, 'Quiet feet drill', 'Place it once, then stand up.', `${day} 09:00`];
  const text = [COLUMNS, example].map(row => row.map(cell => /[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell).join(',')).join('\r\n');
  // Excel only reads accents right after this mark.
  return `data:text/csv;charset=utf-8,${encodeURIComponent(`\uFEFF${text}\r\n`)}`;
}

/** '2027-01-04 9:00' on the workspace's clock. Null for anything else, and for a time the clocks skip that day. */
export function parseTime(text: string, zone: string) {
  const [, day, hour, minute] = /^(\d{4}-\d{2}-\d{2})[ T]+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(text.trim()) ?? [];
  if (!day) return null;
  const time = `${hour.padStart(2, '0')}:${minute}`;
  const at = instant(day, time, zone);
  return Number.isFinite(at) && wall(at, zone).slice(0, 16) === `${day} ${time}` ? at : null;
}
