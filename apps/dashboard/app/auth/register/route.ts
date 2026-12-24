import { register } from '../../../lib/mcp-access';

/** RFC 7591, for apps that don't publish their details at an address. Gives nothing: the admin still has to press Allow. */
export async function POST(request: Request) {
  const client = register(await request.json().catch(() => null));
  if (!client) return Response.json({ error: 'invalid_client_metadata' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
  return Response.json({
    ...client, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
  }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
