import { LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { lockStudio } from '../app/pipelines/new/actions';
import { ADMIN, studioAccess, studioNeedsLogin } from '../lib/studio';
import { Button } from './ui/button';

const bar = 'flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card px-4 py-3 ring-1 ring-foreground/10';
const note = 'flex items-center gap-2 text-muted-foreground';

/** Session status for management surfaces: sign-out button or why changes are off. Reads cookies, so render under Suspense. */
export async function Access() {
  const access = await studioAccess();
  if (access === 'disabled') return (
    <p className={note}>
      <LockKeyhole size={15} aria-hidden className="shrink-0" />
      Read-only. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET and DATABASE_URL in the dashboard environment to make changes here.
    </p>
  );
  // proxy.ts lets nobody else this far; local dev without Google config has no session to end.
  if (access !== 'open' || !studioNeedsLogin()) return null;
  return (
    <form action={lockStudio} className={bar}>
      <p className={note}><LockKeyholeOpen size={15} aria-hidden className="shrink-0" /> Signed in as {ADMIN} for 12 hours on this browser.</p>
      <Button type="submit" variant="outline">Sign out</Button>
    </form>
  );
}
