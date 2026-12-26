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
 * The next free posting times in the coming two weeks, soonest first, as ISO strings. A brand without its own times gets
 * common ones.
 */
export function openSlots({ times, taken, now, zone }: { times: string[]; taken: number[]; now: number; zone: string }) {
  const offered = times.length ? times : COMMON;
  const today = Date.parse(wall(now, zone).slice(0, 10));
  const slots: string[] = [];
  for (let i = 0; i < 14 && slots.length < 6; i++) {
    // Counted in calendar days: the days the clocks change last 23 or 25 hours.
    const day = new Date(today + i * DAY).toISOString().slice(0, 10);
    for (const time of offered) {
      const at = instant(day, time, zone);
      if (at < now + HOUR / 4 || taken.some(t => Math.abs(t - at) < HOUR)) continue;
      slots.push(new Date(at).toISOString());
    }
  }
  return slots;
}
