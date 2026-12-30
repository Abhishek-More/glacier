'use client';

import { useActionState } from 'react';
import { Message } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import type { Budget } from '../../lib/people';
import { changeStorage } from './actions';

function Limit({ row }: { row: Budget }) {
  const [result, submit, pending] = useActionState(changeStorage, null);
  return <div className="py-3">
    <form action={submit} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="scope" value={row.scope} />
      <input type="hidden" name="id" value={row.id} />
      <div className="min-w-40 flex-1">
        <p className="break-all font-medium">{row.label}</p>
        <p className="text-muted-foreground tabular-nums">{(row.used / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 })} MB used or reserved</p>
      </div>
      <Input type="number" name="limit" aria-label={row.label + ' limit in MB'} min={0} max={row.scope === 'global' ? 9000 : 1000000}
        step="0.000001" required defaultValue={row.cap / 1e6} className="w-24 tabular-nums" />
      <span>MB</span>
      <Button type="submit" variant="outline" disabled={pending}>Save</Button>
    </form>
    <Message ok={result?.ok}>{result?.text}</Message>
  </div>;
}

export function StorageLimits({ rows }: { rows: Budget[] }) {
  return <section className="text-sm">
    <h2 className="text-base font-semibold">Storage limits</h2>
    <p className="mt-1 text-muted-foreground">Each file must fit all three limits. Lowering a limit stops new uploads without removing files. The global maximum is 9,000 MB.</p>
    {rows[0]?.used >= Math.min(7e9, rows[0]?.cap) && <p className="mt-2 font-medium">Storage is running low. Check the cleanup job and available space before uploading more videos.</p>}
    <div className="mt-2 divide-y">{rows.map(row => <Limit key={row.scope + row.id + row.cap} row={row} />)}</div>
  </section>;
}
