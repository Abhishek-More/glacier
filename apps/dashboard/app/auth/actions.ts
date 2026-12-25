'use server';

import { redirect } from 'next/navigation';
import { closeSession } from '../../lib/studio';

// The login page sits outside proxy.ts; going to Google directly would sign the browser straight back in.
export async function signOut() { await closeSession(); redirect('/auth/login?signedOut=1'); }
