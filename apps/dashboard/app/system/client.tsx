'use client';

import { useActionState, useEffect, useState } from 'react';
import { Button } from '../../components/ui/button';
import { ago } from '../../lib/format';
import { reconnect } from '../channels/actions';

/** Age of the rendered checks. Counts up when refreshes stop arriving. */
export function Checked({ at }: { at: number }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const interval = setInterval(() => tick(n => n + 1), 15_000);
    return () => clearInterval(interval);
  }, []);
  return <span className="text-muted-foreground" suppressHydrationWarning>Checked {ago(at)}</span>;
}

export function Reconnect({ id, name }: { id: string; name: string }) {
  const [error, run, pending] = useActionState(reconnect, '');
  return <form action={run}>
    <input type="hidden" name="id" value={id} />
    <Button type="submit" variant="outline" size="sm" disabled={pending} aria-busy={pending} aria-label={`Reconnect ${name}`}>Reconnect</Button>
    {error && <p role="alert" className="pt-1 text-[13px] text-destructive">{error}</p>}
  </form>;
}
