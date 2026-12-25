'use client';

import { useEffect, useState } from 'react';
import { ago } from '../../lib/format';

/** Age of the rendered checks. Counts up when refreshes stop arriving. */
export function Checked({ at }: { at: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => tick(n => n + 1), 15_000);
    return () => clearInterval(interval);
  }, []);
  return <span className="text-muted-foreground" suppressHydrationWarning>Checked {ago(at)}</span>;
}
