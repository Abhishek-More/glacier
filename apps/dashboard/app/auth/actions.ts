'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth, PROFILE, studioNeedsLogin } from '../../lib/auth';
import { sameOrigin } from '../../lib/studio';

// The login page sits outside proxy.ts; going to Google directly would sign the browser straight back in.
export async function signOut() {
  await sameOrigin();
  if (studioNeedsLogin()) await auth().api.signOut({ headers: await headers() });
  (await cookies()).delete(PROFILE);
  redirect('/auth/login?signedOut=1');
}

export async function signInReviewer(form: FormData) {
  await sameOrigin();
  const body = { email: String(form.get('email') ?? ''), password: String(form.get('password') ?? '') };
  const ok = studioNeedsLogin() && await auth().api.signInReviewer({ body, headers: await headers() }).then(() => true, () => false);
  redirect(ok ? '/brands' : '/auth/login?reviewer=1&error=reviewer');
}
