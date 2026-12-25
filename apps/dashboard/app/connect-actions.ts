'use server';

import { redirect } from 'next/navigation';
import { z } from 'zod';
import { backToApp, endAccess, findClient, grant, readSignIn } from '../lib/mcp-access';
import { signedIn } from '../lib/session';
import { requireWrite } from '../lib/studio';

/** The Allow button. The request comes back from the page, so it's checked again. */
export async function allow(form: FormData) {
  const { workspace, ...fields } = Object.fromEntries([...form].filter(([key, value]) => typeof value === 'string' && !key.startsWith('$'))) as Record<string, string>;
  // The page sends signed-out people to sign in, then back to itself.
  const origin = await requireWrite().catch(() => redirect(`/auth/authorize?${new URLSearchParams(fields)}`));
  // Someone else signed in on this browser since the page loaded, so it named the wrong account. Show it again.
  if (workspace !== await signedIn()) redirect(`/auth/authorize?${new URLSearchParams(fields)}`);
  const request = readSignIn(fields, origin);
  const client = request && await findClient(request);
  if (!client) redirect('/auth/authorize');
  redirect(backToApp(request, origin, { code: await grant(request, client.name) }));
}

/** Returns a problem to show, or ''. */
export async function disconnect(ids: string[]): Promise<string> {
  try {
    await requireWrite();
    await endAccess(z.array(z.uuid()).parse(ids));
    return '';
  } catch (error) {
    console.error(error);
    return "Couldn't disconnect. Reload the page and try again.";
  }
}
