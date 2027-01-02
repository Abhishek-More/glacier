const DAY = 86_400_000;
/** The furthest back a range can start. */
export const MAX_DAYS = 730;

/** Inclusive UTC days, YYYY-MM-DD. */
export type Span = { from: string; to: string };
export const COMPARISONS = { previous: 'Previous period', month: 'Same days last month', year: 'Same days last year', custom: 'Another start date' };
/** What a range is measured against: always the same number of days, so the totals are comparable. */
export type Compare = Span & { key: keyof typeof COMPARISONS };
export type Range = Span & { key: string; label: string; compare: Compare | null };

export const shift = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
export const length = ({ from, to }: Span) => (Date.parse(to) - Date.parse(from)) / DAY + 1;

/** The same day some months earlier, or that month's last day when it is shorter. */
function monthsBefore(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number);
  const last = new Date(Date.UTC(year, month - months, 0));
  last.setUTCDate(Math.min(date, last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Nov 24 – Dec 23", "Nov 1 – 30" or "Nov 1", with the year unless it's this one. By hand: formatRange spaces the dash differently in Node and Safari. */
export function span({ from, to }: Span) {
  const [start, end] = [short.format(Date.parse(from)), short.format(Date.parse(to))];
  const [first, last] = [from.slice(0, 4), to.slice(0, 4)];
  if (first !== last) return `${start}, ${first} – ${end}, ${last}`;
  const year = last === String(new Date().getUTCFullYear()) ? '' : `, ${last}`;
  if (from === to) return start + year;
  return `${start} – ${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : end}${year}`;
}

/** `days` is how far back the plan lets a range start. */
export function presets(today: string, days: number) {
  const month = `${today.slice(0, 8)}01`;
  const lastMonth = shift(month, -1);
  return [
    { key: '7', label: 'Last 7 days', from: shift(today, -6), to: today },
    { key: '30', label: 'Last 30 days', from: shift(today, -29), to: today },
    { key: 'month', label: 'This month', from: month, to: today },
    { key: 'last-month', label: 'Last month', from: `${lastMonth.slice(0, 8)}01`, to: lastMonth },
    { key: '90', label: 'Last 90 days', from: shift(today, -89), to: today },
    { key: '365', label: 'Last 12 months', from: shift(today, -364), to: today },
    { key: '730', label: 'Last 2 years', from: shift(today, 1 - MAX_DAYS), to: today },
  ].filter(p => p.from > shift(today, -days));
}

const valid = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && shift(day, 0) === day;

/** `value` is ?compare=: a key of COMPARISONS, an earlier first day, or 0 for none. Anything else is the previous period. */
function comparison(range: Span, value: unknown): Compare | null {
  if (value === '0') return null;
  const days = length(range);
  const against = (key: Compare['key'], from: string) => ({ key, from, to: shift(from, days - 1) });
  if (value === 'month') return against('month', monthsBefore(range.from, 1));
  if (value === 'year') return against('year', monthsBefore(range.from, 12));
  if (valid(value) && value < range.from) return against('custom', value);
  return against('previous', shift(range.from, -days));
}

type Query = Record<string, string | string[] | undefined>;

/**
 * Reads ?range= or ?from=&to=, and ?compare=. Anything invalid falls back to the last 30 days, and so does what starts more than
 * `days` ago; see historyDays(). With a shorter history, a range is only measured against the days right before it.
 */
export function parseRange(query: Query, today: string, days: number): Range {
  const { from, to } = query;
  const options = presets(today, days);
  const range = valid(from) && valid(to) && from <= to && to <= today && from > shift(today, -days)
    ? { key: 'custom', label: 'Custom range', from, to } : options.find(p => p.key === query.range) ?? options[1];
  return { ...range, compare: comparison(range, days < MAX_DAYS && query.compare !== '0' ? undefined : query.compare) };
}

/** An address's parameters the way a page receives them. */
export function toQuery(params: string | URLSearchParams): Query {
  return Object.fromEntries([...Map.groupBy(new URLSearchParams(params), ([key]) => key)].map(([key, all]) => [key, all.length > 1 ? all.map(([, value]) => value) : all[0][1]]));
}

/** Ids as the URL has them. An empty list means all. The report drops ones it doesn't know. `tag` narrows posts, for the assistant. */
export type Filter = { brands: string[]; platforms: string[]; tag: string | null };
export const EVERYTHING: Filter = { brands: [], platforms: [], tag: null };

export const YOUTUBE = 'youtube';
/**
 * The platforms one report covers, out of `all` connected ones. YouTube's rules don't allow adding its numbers to another
 * platform's, so a report is either about YouTube or about the others. YouTube goes first when nobody chose.
 */
export function covered(all: string[], wanted: string[]) {
  const picked = all.filter(key => wanted.includes(key)), shown = picked.length ? picked : all;
  return shown.includes(YOUTUBE) ? [YOUTUBE] : shown;
}

/** Reads any number of ?brand= and ?platform=. */
export function parseFilter(query: Query): Filter {
  const all = (value: Query[string]) => [value ?? []].flat();
  return { brands: all(query.brand), platforms: all(query.platform), tag: null };
}

/** Parameters to set. Null removes one. */
export type Change = Record<string, string | string[] | null>;

/** The page's address with these parameters changed and the rest kept. */
export function address(current: string | URLSearchParams, change: Change) {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(change)) {
    next.delete(key);
    for (const one of [value ?? []].flat()) next.append(key, one);
  }
  return `/analytics?${next}`;
}
