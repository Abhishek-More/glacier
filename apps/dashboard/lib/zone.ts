import 'server-only';
import { cookies } from 'next/headers';
import { DEFAULT_ZONE, ZONE_COOKIE } from './format';
import { session } from './session';

/** The workspace's time zone, which brands' usual posting times are saved in. Everything but Publishing shows times in it. */
export const zone = async () => (await session())?.zone ?? DEFAULT_ZONE;

/** The viewer's own, which Publishing shows and takes times in. The workspace's until <ViewerZone> has told the server. */
export const viewerZone = async () => knownZone((await cookies()).get(ZONE_COOKIE)?.value) ?? zone();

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
