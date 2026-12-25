'use client';

import { Check, Mail } from 'lucide-react';
import { useActionState } from 'react';
import { Logo } from '../../components/nav';
import { Button } from '../../components/ui/button';
import { Switch } from '../../components/ui/switch';
import { ALERTS, type AlertSettings } from '../../lib/alerts';
import { ago } from '../../lib/format';
import { changeAlerts } from './actions';

export function Alerts({ settings, email, studio }: { settings: AlertSettings | null; email: string; studio: boolean }) {
  const [result, run, pending] = useActionState(changeAlerts, null);
  const to = settings?.email || email;
  const checked = settings?.checked_at;
  const status = !settings ? 'Nothing is sent until you save.'
    : !checked ? studio ? 'Saved, but nothing has been checked yet. Set RESEND_API_KEY on the comments service to start sending.' : 'Saved. The first check is on its way.'
    : settings.test_requested_at ? 'Test email on its way.'
    : `Last checked ${ago(checked)}.`;
  return <div className="grid items-start gap-6 @4xl/main:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
    <form action={run} className="rounded-2xl border bg-card">
      <div className="px-5 pt-5 pb-3 @xl/main:px-6">
        <h2 className="text-lg font-semibold tracking-tight">Email me when</h2>
        <p className="text-muted-foreground">{to ? `Sent to ${to}. ` : 'Set ADMIN_EMAIL to choose where these go. '}{status}</p>
        {settings?.error && <p className="mt-1 wrap-anywhere text-destructive">The last check ran into a problem: {settings.error}</p>}
      </div>
      <ul className="divide-y px-5 @xl/main:px-6">
        {ALERTS.filter(a => studio || a.key !== 'video_failed').map(a => <li key={a.key}>
          <label className="flex cursor-pointer items-center justify-between gap-5 py-3.5">
            <span><span className="block text-[15px] font-semibold">{a.label}</span><span className="block text-[13px] text-muted-foreground">{a.detail}</span></span>
            <Switch name={a.key} aria-label={a.label} defaultChecked={settings?.[a.key] ?? a.on} />
          </label>
        </li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-2 border-t px-5 py-4 @xl/main:px-6">
        <Button type="submit" disabled={pending} aria-busy={pending}><Check />Save changes</Button>
        <Button type="submit" name="intent" value="test" variant="outline" disabled={pending}><Mail />Send test email</Button>
        {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'text-muted-foreground' : 'text-destructive'}>{result.text}</p>}
      </div>
    </form>
    <figure>
      <figcaption className="mb-2.5 font-semibold text-muted-foreground">Example</figcaption>
      <div className="overflow-hidden rounded-2xl border bg-card">
        <div className="flex items-center justify-between gap-3 border-b bg-sidebar px-5 py-3.5"><Logo />{to && <span className="truncate text-[13px] text-muted-foreground">to {to}</span>}</div>
        <div className="flex flex-col items-start gap-3 p-5">
          <p className="text-lg leading-6 font-semibold tracking-tight">Instagram post failed for Crux Lab</p>
          <div className="w-full border-t pt-3">
            <p className="font-semibold">How to time a deadpoint and stick the next hold</p>
            <p className="text-[13px] text-muted-foreground">Crux Lab on Instagram, Mon, Dec 21, 11:00 AM. Instagram timed out while processing the video.</p>
          </div>
          <span aria-hidden className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground">Review and retry</span>
        </div>
      </div>
    </figure>
  </div>;
}
