'use client';

import { createContext, useContext } from 'react';
import { DEFAULT_ZONE } from '../lib/format';

const Zone = createContext(DEFAULT_ZONE);

/** Gives the workspace's time zone, from zone() in lib/zone.ts, to the components inside. */
export const ZoneProvider = Zone.Provider;
/** The workspace's time zone. Every time shown uses it, never the viewer's own. */
export const useWorkspaceZone = () => useContext(Zone);
