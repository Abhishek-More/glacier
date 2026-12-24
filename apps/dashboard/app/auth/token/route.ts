import { exchange } from '../../../lib/mcp-access';

export async function POST(request: Request) {
  const result = await exchange(new URLSearchParams(await request.text()));
  return Response.json(result, { status: 'error' in result ? 400 : 200, headers: { 'Cache-Control': 'no-store' } });
}
