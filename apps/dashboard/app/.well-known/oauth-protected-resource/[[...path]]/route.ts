import { publicOrigin } from '../../../../lib/studio';

/** RFC 9728: tells an app who signs people in for /mcp. */
export function GET(request: Request) {
  const origin = publicOrigin(request.headers);
  return Response.json({ resource: `${origin}/mcp`, authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'Glacier' });
}
