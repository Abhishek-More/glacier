import { mentionable } from '../../../lib/mentions';
import { isDemo } from '../../../lib/session';

/** What the message box offers after an @. */
export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  if (await isDemo()) return Response.json({ error: 'Sign in to chat with Glacier.' }, { status: 401, headers });
  return Response.json(await mentionable(), { headers });
}
