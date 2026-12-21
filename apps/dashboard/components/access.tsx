import { LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { lockStudio } from '../app/pipelines/new/actions';
import { Unlock } from '../app/pipelines/new/studio';
import { studioAccess, studioNeedsLogin } from '../lib/studio';
import { Button } from './ui/button';

const bar = 'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10';
const note = 'flex items-center gap-2 text-muted-foreground';

/** Session status for management surfaces: unlock form, lock button, or why changes are off. Reads cookies, so render under Suspense. */
export async function Access() {
  const access = await studioAccess();
  if (access === 'disabled') return (
    <p className={note}>
      <LockKeyhole size={15} aria-hidden className="shrink-0" />
      Read-only. Set DASHBOARD_PASSWORD and DATABASE_URL in the dashboard environment to make changes here.
    </p>
  );
  if (access === 'locked') return (
    <section aria-label="Unlock changes" className={bar}>
      <p className={note}><LockKeyhole size={15} aria-hidden className="shrink-0" /> Read-only. Unlock to make changes.</p>
      <Unlock inline />
    </section>
  );
  // Local dev without a password has no session to end.
  if (!studioNeedsLogin()) return null;
  return (
    <form action={lockStudio} className={bar}>
      <p className={note}><LockKeyholeOpen size={15} aria-hidden className="shrink-0" /> Unlocked for 12 hours on this browser.</p>
      <Button type="submit" variant="outline">Lock</Button>
    </form>
  );
}
