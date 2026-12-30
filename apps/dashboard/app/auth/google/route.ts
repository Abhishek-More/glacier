import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { auth, ORIGIN, signedQuery, studioNeedsLogin } from '../../../lib/auth';
import { publicOrigin } from '../../../lib/studio';

/** Sends the browser to Google, which returns it to /auth/callback. Afterwards it goes to ?next=, or on with the AI app's request it came from. */
export async function GET(request: NextRequest) {
  if (!studioNeedsLogin()) return new Response('Sign-in is not configured. Set ADMIN_EMAIL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_SECRET.', { status: 503 });
  // Google only returns to one address, and the cookie that proves who started has to be there too.
  if (publicOrigin(request.headers) !== ORIGIN) return NextResponse.redirect(`${ORIGIN}/auth/google${request.nextUrl.search}`);
  const { searchParams } = request.nextUrl;
  const oauth_query = signedQuery(searchParams) ?? undefined;
  // Only pages of this dashboard. The parsed address is what counts: a path like "//host" leaves it.
  const next = URL.parse(searchParams.get('next') ?? '/', ORIGIN);
  const callbackURL = next?.origin === ORIGIN ? next.pathname + next.search : '/';
  const body = { provider: 'google' as const, callbackURL, errorCallbackURL: `/auth/login?${oauth_query ?? new URLSearchParams({ next: callbackURL })}`, oauth_query };
  const { response, headers } = await auth().api.signInSocial({ body, headers: request.headers, returnHeaders: true });
  headers.set('Location', response.url!);
  return new Response(null, { status: 302, headers });
}
