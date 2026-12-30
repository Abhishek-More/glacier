'use client';

import { useRouter } from 'next/navigation';
import { createContext, useContext, useEffect } from 'react';
import { DEFAULT_ZONE, ZONE_COOKIE } from '../lib/format';

const Zone = createContext(DEFAULT_ZONE);

/** Gives the workspace's time zone, from zone() in lib/zone.ts, to the components inside. */
export const ZoneProvider = Zone.Provider;
/** The time zone to show times in: the workspace's, or the viewer's own inside <ViewerZone>. */
export const useZone = () => useContext(Zone);

const resolved = (timeZone?: string) => Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone;

/**
 * Gives the components inside the viewer's own time zone. `zone` is what the server used, from viewerZone(). If the browser
 * is on another one, as on a first visit or after a trip, this saves it and loads the page again.
 */
export function ViewerZone({ zone, children }: { zone: string; children: React.ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    if (resolved() === resolved(zone)) return;
    document.cookie = `${ZONE_COOKIE}=${encodeURIComponent(resolved())}; path=/; max-age=31536000; samesite=lax`;
    router.refresh();
  }, [zone, router]);
  // Days and times picked in one zone mean something else in another, so a change starts over.
  return <Zone key={zone} value={zone}>{children}</Zone>;
}
