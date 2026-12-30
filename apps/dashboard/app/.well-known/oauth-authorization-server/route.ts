import { oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { auth, studioNeedsLogin } from '../../../lib/auth';

/** RFC 8414: where an app sends the browser to sign in, and where it collects its tokens. */
export async function GET(request: Request) {
  if (!studioNeedsLogin()) return Response.json({ error: 'Sign-in is not configured.' }, { status: 503 });
  const metadata = await (await oauthProviderAuthServerMetadata(auth())(request)).json();
  // Two that only this dashboard needs, so there is no route for them.
  return Response.json({ ...metadata, jwks_uri: undefined, introspection_endpoint: undefined });
}
