'use server';

import { redirect } from 'next/navigation';
import { backToClaude, disconnectApp, grant, readSignIn, type App } from '../lib/claude';
import { requireWrite } from '../lib/studio';

/** The Allow button. The request comes back from the page, so it's checked again. */
export async function allow(form: FormData) {
  const fields = Object.fromEntries([...form].filter(([key, value]) => typeof value === 'string' && !key.startsWith('$'))) as Record<string, string>;
  // The page sends signed-out people to sign in, then back to itself.
  const origin = await requireWrite().catch(() => redirect(`/auth/authorize?${new URLSearchParams(fields)}`));
  const request = readSignIn(fields, origin);
  if (!request) redirect('/auth/authorize');
  redirect(backToClaude(request, origin, { code: await grant(request) }));
}

/** Returns a problem to show, or ''. */
export async function disconnect(app: App): Promise<string> {
  try {
    await requireWrite();
    await disconnectApp(app);
    return '';
  } catch (error) {
    console.error(error);
    return "Couldn't disconnect. Reload the page and try again.";
  }
}
