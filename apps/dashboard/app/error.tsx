'use client';

import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { report } from '../lib/report';

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // One with a digest came from the server, which kept it already.
  useEffect(() => { if (!error.digest) report(error); }, [error]);
  return (
    <div className="mx-auto mt-24 flex max-w-sm flex-col items-start gap-3 px-5">
      <h2 className="text-base font-semibold">Couldn't load the dashboard</h2>
      <p className="text-muted-foreground">The database may be waking up or unreachable.</p>
      <Button variant="outline" onClick={reset}>Try again</Button>
    </div>
  );
}
