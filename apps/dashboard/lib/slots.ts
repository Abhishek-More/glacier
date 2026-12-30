const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const COMMON = ['07:00', '11:00', '14:00', '19:00'];
const formats = new Map<string, Intl.DateTimeFormat>();

/** An instant as 'YYYY-MM-DD HH:MM:SS' on a zone's clocks. */
export function wall(at: number, zone: string) {
  let format = formats.get(zone);
  if (!format) formats.set(zone, format = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, dateStyle: 'short', timeStyle: 'medium' }));
  return format.format(at);
}
const offset = (at: number, zone: string) => Date.parse(`${wall(at, zone).replace(' ', 'T')}Z`) - at;

/** The instant a wall-clock time in a zone happens on a calendar day. NaN while a year is half typed. */
export function instant(day: string, time: string, zone: string) {
  const utc = Date.parse(`${day}T${time}:00Z`);
  if (!(utc > 0)) return NaN;
  // The second pass corrects days when the clocks change.
  return utc - offset(utc - offset(utc, zone), zone);
}

/**
 * The brand's next `count` usual posting times that have no post yet, soonest first, as ISO strings. A brand without its own
 * times gets common ones. `zone` is the one the times are in. Starts at the instant `from` if that is later than now, and gives up after a year.
 */
export function nextTimes({ times, taken, now, zone, from, count = 1 }: {
  times: string[]; taken: number[]; now: number; zone: string; from?: number; count?: number;
}) {
  const offered = (times.length ? times : COMMON).toSorted();
  // A post near a usual time fills it, unless the brand's own times are that close together.
  const minutes = offered.map(t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3)));
  const near = Math.min(HOUR, ...minutes.slice(1).map((m, i) => (m - minutes[i]) * 30_000));
  // `from` is NaN while its day is half typed.
  const since = Math.max(now + HOUR / 4, from || 0);
  const first = Date.parse(wall(since, zone).slice(0, 10));
  const found: string[] = [];
  for (let i = 0; i < 365; i++) {
    // Counted in calendar days: the days the clocks change last 23 or 25 hours.
    const day = new Date(first + i * DAY).toISOString().slice(0, 10);
    for (const time of offered) {
      if (found.length === count) return found;
      const at = instant(day, time, zone);
      if (at < since || taken.some(t => Math.abs(t - at) < near)) continue;
      found.push(new Date(at).toISOString());
    }
  }
  return found;
}
