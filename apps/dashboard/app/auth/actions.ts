'use server';

import { redirect } from 'next/navigation';
import { closeSession, reviewerSignIn } from '../../lib/studio';

// The login page sits outside proxy.ts; going to Google directly would sign the browser straight back in.
export async function signOut() { await closeSession(); redirect('/auth/login?signedOut=1'); }

export async function signInReviewer(form: FormData) {
  const ok = await reviewerSignIn(String(form.get('email') ?? ''), String(form.get('password') ?? ''));
  redirect(ok ? '/brands' : '/auth/login?reviewer=1&error=reviewer');
}
