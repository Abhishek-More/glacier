import { LockKeyhole } from 'lucide-react';
import { studioAccess } from '../lib/studio';

/** Why changes are off on management surfaces; nothing when signed in (Sign out lives in the sidebar). Reads cookies, so render under Suspense. */
export async function Access() {
  if (await studioAccess() !== 'disabled') return null;
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <LockKeyhole size={15} aria-hidden className="shrink-0" />
      Read-only. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, AUTH_SECRET and DATABASE_URL in the dashboard environment to make changes here.
    </p>
  );
}
