const DAY = 86_400_000;
/** The furthest back a custom range can start. */
export const MAX_DAYS = 365;

/** Inclusive UTC days, YYYY-MM-DD. */
export type Range = { key: string; label: string; from: string; to: string; compare: boolean };

export const shift = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
export const length = ({ from, to }: Pick<Range, 'from' | 'to'>) => (Date.parse(to) - Date.parse(from)) / DAY + 1;

const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
/** "Nov 24 – Dec 23", "Nov 1 – 30" or "Nov 1". By hand: formatRange spaces the dash differently in Node and Safari. */
export function span({ from, to }: Pick<Range, 'from' | 'to'>) {
  const start = short.format(Date.parse(from));
  if (from === to) return start;
  return `${start} – ${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : short.format(Date.parse(to))}`;
}

export function presets(today: string) {
  const month = `${today.slice(0, 8)}01`;
  const lastMonth = shift(month, -1);
  return [
    { key: '7', label: 'Last 7 days', from: shift(today, -6), to: today },
    { key: '30', label: 'Last 30 days', from: shift(today, -29), to: today },
    { key: 'month', label: 'This month', from: month, to: today },
    { key: 'last-month', label: 'Last month', from: `${lastMonth.slice(0, 8)}01`, to: lastMonth },
    { key: '90', label: 'Last 90 days', from: shift(today, -89), to: today },
  ];
}

const valid = (day: unknown): day is string => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day)
  && Number.isFinite(Date.parse(day)) && shift(day, 0) === day;

/** Reads ?range= or ?from=&to=. Anything invalid falls back to the last 30 days. */
export function parseRange(query: Record<string, string | string[] | undefined>, today: string): Range {
  const compare = query.compare !== '0';
  const { from, to } = query;
  if (valid(from) && valid(to) && from <= to && to <= today && from > shift(today, -MAX_DAYS)) {
    return { key: 'custom', label: 'Custom range', from, to, compare };
  }
  const options = presets(today);
  return { ...(options.find(p => p.key === query.range) ?? options[1]), compare };
}
