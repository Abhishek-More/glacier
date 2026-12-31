import { NextResponse, type NextRequest } from 'next/server';
import { billingOn, syncWorkspace } from '../../../lib/billing';
import { session } from '../../../lib/session';
import { publicOrigin } from '../../../lib/studio';

/** Where Stripe's pages send people back to. Looks up what they pay for, because they are often faster than the webhook. */
export async function GET(request: NextRequest) {
  const who = await session(), origin = publicOrigin(request.headers);
  if (!who) return NextResponse.redirect(new URL('/auth/login?next=/settings', origin));
  if (billingOn()) await syncWorkspace(who.workspace).catch(error => console.error('Updating a plan after checkout', error));
  return NextResponse.redirect(new URL('/settings', origin));
}
