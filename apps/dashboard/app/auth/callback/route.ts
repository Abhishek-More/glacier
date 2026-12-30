import { auth, studioNeedsLogin } from '../../../lib/auth';

/** Where Google sends the browser back to. Better Auth has the provider's name in this address. */
export async function GET(request: Request) {
  if (!studioNeedsLogin()) return new Response('Sign-in is not configured.', { status: 503 });
  const url = new URL(request.url);
  url.pathname = '/auth/callback/google';
  return auth().handler(new Request(url, request));
}
