'use client';

import { useState, useSyncExternalStore, useTransition } from 'react';
import { Button } from '../../components/ui/button';
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '../../components/ui/native-select';
import { zoneLabel } from '../../lib/format';
import { changeZone, type Result } from './actions';

const noop = () => () => {};
// Browsers know some zones by an older or newer name, so both go through the same one before they're compared.
const resolved = (timeZone?: string) => Intl.DateTimeFormat(undefined, { timeZone }).resolvedOptions().timeZone;

/** Typing while the list has focus jumps to a city. */
export function TimeZone({ zone, zones }: { zone: string; zones: string[] }) {
  const [result, setResult] = useState<Result>(null);
  const [choice, choose] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const mine = useSyncExternalStore(noop, () => resolved() === resolved(zone) ? null : resolved(), () => null);
  const regions = Map.groupBy(zones, name => name.includes('/') ? name.slice(0, name.indexOf('/')) : 'Everywhere');
  const save = (name: string) => start(async () => {
    const next = await changeZone(name).catch((): Result => ({ ok: false, text: 'Could not be confirmed. Reload the page.' }));
    setResult(next);
    if (next?.ok) choose(null);
  });
  return <div className="flex max-w-full flex-col gap-2.5 @xl/main:max-w-72 @xl/main:shrink-0 @xl/main:items-end">
    <div className="flex max-w-full flex-wrap items-center gap-2 @xl/main:justify-end">
      <NativeSelect aria-label="Time zone" className="min-w-0 max-w-full" disabled={pending} value={choice ?? zone} onChange={e => choose(e.target.value)}>
        {[...regions].map(([region, names]) => <NativeSelectOptGroup key={region} label={region}>
          {names.map(name => <NativeSelectOption key={name} value={name}>{name.slice(name.indexOf('/') + 1).replaceAll('_', ' ').replaceAll('/', ', ')}</NativeSelectOption>)}
        </NativeSelectOptGroup>)}
      </NativeSelect>
      {choice && choice !== zone && <Button disabled={pending} aria-busy={pending} onClick={() => save(choice)}>Save</Button>}
    </div>
    {mine && <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 @xl/main:justify-end">
      <span className="text-muted-foreground">This device is on {zoneLabel(mine)}.</span>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => save(mine)}>Use {zoneLabel(mine)}</Button>
    </div>}
    {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'text-muted-foreground @xl/main:text-right' : 'text-destructive @xl/main:text-right'}>{result.text}</p>}
  </div>;
}
