'use client';

import { Button } from '@/components/ui/button';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto mt-24 flex max-w-sm flex-col items-start gap-3 px-5">
      <h2 className="text-base font-semibold">Couldn't load the dashboard</h2>
      <p className="text-muted-foreground">The database may be waking up or unreachable.</p>
      <Button variant="outline" onClick={reset}>Try again</Button>
    </div>
  );
}
