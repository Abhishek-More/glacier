'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { auth } from '../lib/auth';
import { endAccess } from '../lib/mcp-access';
import { session } from '../lib/session';
import { requireWrite } from '../lib/studio';

async function answer(form: FormData, accept: boolean) {
  const query = String(form.get('query') ?? '');
  // The page sends signed-out people to sign in, then back to itself.
  await requireWrite('viewer').catch(() => redirect(`/auth/authorize?${query}`));
  // Someone else signed in on this browser since the page loaded, so it named the wrong account. Show it again.
  if (form.get('member') !== (await session())?.member) redirect(`/auth/authorize?${query}`);
  const answered = await auth().api.oauth2Consent({ body: { accept, oauth_query: query }, headers: await headers() }).catch(() => null);
  redirect(answered?.url ?? '/auth/authorize');
}

/** The Allow button. Any role may: the app gets no more than theirs. */
export async function allow(form: FormData) { await answer(form, true); }
/** The Cancel button, which tells the app. */
export async function refuse(form: FormData) { await answer(form, false); }

/** Returns a problem to show, or ''. */
export async function disconnect(ids: string[]): Promise<string> {
  try {
    await requireWrite('viewer');
    await endAccess(z.array(z.uuid()).parse(ids));
    return '';
  } catch (error) {
    console.error(error);
    return "Couldn't disconnect. Reload the page and try again.";
  }
}
