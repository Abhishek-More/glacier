import { auth, ORIGIN, studioNeedsLogin } from '../../../../lib/auth';

const missing = () => Response.json({ error: 'not_found' }, { status: 404 });

/** Where an AI app opens the browser. Leads to /auth/login or the Allow page. */
export async function GET(request: Request, { params }: RouteContext<'/auth/oauth2/[endpoint]'>) {
  if (!studioNeedsLogin()) return new Response('Google sign-in isn’t set up, and Glacier needs it to know that it’s you.', { status: 503 });
  if ((await params).endpoint !== 'authorize') return missing();
  const url = new URL(request.url);
  // Ask every time: an app on someone's computer can pass itself off as one they allowed before.
  url.searchParams.set('prompt', 'consent');
  // Some apps leave out what they want access to. There is only one thing.
  if (!url.searchParams.has('resource')) url.searchParams.set('resource', `${ORIGIN}/mcp`);
  return auth().handler(new Request(url, request));
}

/** Where an app registers, collects and renews its access, and gives it back. */
export async function POST(request: Request, { params }: RouteContext<'/auth/oauth2/[endpoint]'>) {
  if (!studioNeedsLogin() || !['register', 'token', 'revoke'].includes((await params).endpoint)) return missing();
  return auth().handler(request);
}
