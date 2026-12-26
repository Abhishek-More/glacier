import 'server-only';
import { cache } from 'react';
import { read } from './data';
import { DEFAULT_ZONE } from './format';
import { isDemo } from './session';

/** The workspace's time zone, which posting times are shown and saved in. */
export const zone = cache(async () => await isDemo() ? DEFAULT_ZONE
  : await read(async tx => (await tx<{ time_zone: string }[]>`select time_zone from workspaces`)[0]?.time_zone) ?? DEFAULT_ZONE);
