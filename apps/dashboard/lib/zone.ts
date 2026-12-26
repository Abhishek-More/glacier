import 'server-only';
import { cache } from 'react';
import { read } from './data';
import { DEFAULT_ZONE } from './format';
import { isDemo } from './session';

/** The workspace's time zone, which posting times are shown and saved in. */
export const zone = cache(async () => await isDemo() ? DEFAULT_ZONE
  : await read(async tx => (await tx<{ time_zone: string }[]>`select time_zone from workspaces`)[0]?.time_zone) ?? DEFAULT_ZONE);

/** Every zone a workspace can use, by its IANA name. */
export const ZONES = ['UTC', ...Intl.supportedValuesOf('timeZone')];

/** The one of ZONES a browser means, which may know it by a newer name. Null for anything else. */
export function knownZone(name: unknown) {
  if (typeof name !== 'string' || !name) return null;
  try {
    const { timeZone } = new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions();
    return ZONES.includes(timeZone) ? timeZone : null;
  } catch {
    return null;
  }
}
