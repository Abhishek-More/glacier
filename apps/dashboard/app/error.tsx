'use client';

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto mt-24 flex max-w-sm flex-col items-start gap-3 px-5">
      <h2 className="text-lg font-semibold">Couldn't load the dashboard</h2>
      <p className="text-muted-foreground">The database may be waking up or unreachable.</p>
      <button type="button" onClick={reset} className="h-9 rounded-lg border px-4 font-medium hover:bg-muted">Try again</button>
    </div>
  );
}
