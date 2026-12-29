'use client';

import { Eye, Mail } from 'lucide-react';
import { useActionState } from 'react';
import { Logo } from '../../components/nav';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '../../components/ui/dialog';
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
  return <form action={run}>
    <h2 className="text-base font-semibold">Email me when</h2>
    <p className="mt-1 wrap-anywhere text-muted-foreground">{to ? `Sent to ${to}. ` : 'Set ADMIN_EMAIL to choose where these go. '}{status}</p>
    {settings?.error && <p className="mt-1 wrap-anywhere text-destructive">The last check ran into a problem: {settings.error}</p>}
    <ul className="mt-3 divide-y rounded-lg border bg-card">
      {ALERTS.map(a => <li key={a.key}>
        <label className="flex cursor-pointer items-center justify-between gap-5 px-3.5 py-3">
          <span><span className="block font-medium">{a.label}</span><span className="mt-0.5 block text-muted-foreground">{a.detail}</span></span>
          <Switch name={a.key} aria-label={a.label} defaultChecked={settings?.[a.key] ?? a.on} />
        </label>
      </li>)}
    </ul>
    <div className="mt-6 flex flex-wrap items-center gap-2">
      <Button type="submit" disabled={pending} aria-busy={pending}>Save changes</Button>
      <Button type="submit" name="intent" value="test" variant="outline" disabled={pending}><Mail />Send test email</Button>
      <Example to={to} />
      {result && <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'text-muted-foreground' : 'text-destructive'}>{result.text}</p>}
    </div>
  </form>;
}

function Example({ to }: { to: string }) {
  return <Dialog>
    <DialogTrigger render={<Button variant="ghost" />}><Eye />See an example</DialogTrigger>
    <DialogContent className="sm:max-w-md">
      <DialogTitle className="font-semibold">Example</DialogTitle>
      <div className="min-w-0 rounded-lg border bg-card">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-3"><Logo />{to && <span className="truncate text-xs text-muted-foreground">to {to}</span>}</div>
        <div className="flex flex-col items-start gap-3 p-4">
          <p className="text-base font-semibold">Instagram post failed for Crux Lab</p>
          <div className="w-full border-t pt-3">
            <p className="font-medium">How to time a deadpoint and stick the next hold</p>
            <p className="mt-0.5 text-muted-foreground">Crux Lab on Instagram, Mon, Dec 21, 11:00 AM. Instagram timed out while processing the video.</p>
          </div>
          <span aria-hidden className="rounded-md bg-primary px-2.5 py-1.5 font-medium text-primary-foreground">Review and retry</span>
        </div>
      </div>
    </DialogContent>
  </Dialog>;
}
