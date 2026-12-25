import { ZONE } from './format';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const COMMON = ['07:00', '11:00', '14:00', '19:00'];
const wall = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, dateStyle: 'short', timeStyle: 'medium' });
const offset = (at: number) => Date.parse(`${wall.format(at).replace(' ', 'T')}Z`) - at;

/** The instant a wall-clock time in ZONE happens on a calendar day. */
export function instant(day: string, time: string) {
  const utc = Date.parse(`${day}T${time}:00Z`);
  // The second pass corrects days when the clocks change.
  return utc - offset(utc - offset(utc));
}

/**
 * The next free posting times in the coming two weeks, soonest first, as ISO strings. A brand without its own times gets
 * common ones.
 */
export function openSlots({ times, taken, now }: { times: string[]; taken: number[]; now: number }) {
  const offered = times.length ? times : COMMON;
  const slots: string[] = [];
  for (let i = 0; i < 14 && slots.length < 6; i++) {
    const day = wall.format(now + i * DAY).slice(0, 10);
    for (const time of offered) {
      const at = instant(day, time);
      if (at < now + HOUR / 4 || taken.some(t => Math.abs(t - at) < HOUR)) continue;
      slots.push(new Date(at).toISOString());
    }
  }
  return slots;
}
