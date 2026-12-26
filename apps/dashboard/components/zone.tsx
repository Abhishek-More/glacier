'use client';

import { createContext, useContext } from 'react';
import { DEFAULT_ZONE } from '../lib/format';

const Zone = createContext(DEFAULT_ZONE);

/** Gives the workspace's time zone, from zone() in lib/zone.ts, to the components inside. */
export const ZoneProvider = Zone.Provider;
/** The workspace's time zone. The viewer's own is useZone() in posts.tsx. */
export const useWorkspaceZone = () => useContext(Zone);
