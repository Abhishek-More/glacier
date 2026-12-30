import { ORIGIN } from '../../../../lib/auth';

/** RFC 9728: tells an app who signs people in for /mcp. */
export function GET() {
  return Response.json({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN], bearer_methods_supported: ['header'], scopes_supported: ['offline_access'], resource_name: 'Glacier' });
}
