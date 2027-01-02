import { accessToken, SignInEnded, type Account } from '@glacier/accounts';
import { RateLimit } from '@glacier/accounts/jobs';
import { and, eq, isNull } from '@glacier/database';
import { accounts } from '@glacier/database/schema';
import { Refused, SignedOut, tiktokCreator } from '@glacier/publisher';
import type { NextRequest } from 'next/server';
import { read } from '../../../lib/data';
import { systemDb } from '../../../lib/db';
import { isDemo } from '../../../lib/session';
import { can } from '../../../lib/studio';

const HEADERS = { 'Cache-Control': 'private, no-store' };
const fail = (status: number, error: string) => Response.json({ error }, { status, headers: HEADERS });
const SIGNED_OUT = 'This TikTok channel is signed out. Reconnect it in Brands, then try again.';

/** What the TikTok account of ?channel allows right now, which TikTok wants asked each time someone posts directly. */
export async function GET(request: NextRequest) {
  if (await isDemo()) return fail(401, 'Sign in to post directly to TikTok. The demo isn’t connected to it.');
  if (!await can('contributor')) return fail(403, 'Your role doesn’t allow that. Ask the owner of this workspace.');
  const id = request.nextUrl.searchParams.get('channel');
  // Postgres refuses text with a null character.
  if (!id || id.includes('\0')) return fail(400, 'Ask for one TikTok channel.');
  // Through read(), so it only finds channels of the workspace that asks.
  const [channel] = await read(async tx => tx.select({ id: accounts.id, reconnect: accounts.reconnect }).from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.platform, 'tiktok'), eq(accounts.disabled, false), isNull(accounts.disconnected_at))));
  if (!channel) return fail(404, 'This TikTok channel isn’t connected.');
  if (channel.reconnect) return fail(409, SIGNED_OUT);
  try {
    // A workspace can't read tokens, not even its own.
    const db = systemDb();
    const [account] = await db.select().from(accounts).where(eq(accounts.id, channel.id)) as Account[];
    return Response.json(await tiktokCreator(await accessToken(db, account), AbortSignal.timeout(20_000)), { headers: HEADERS });
  } catch (error) {
    if (error instanceof SignInEnded || error instanceof SignedOut) return fail(409, SIGNED_OUT);
    if (error instanceof RateLimit) return fail(429, 'TikTok is getting too many requests. Try again in a minute.');
    if (error instanceof Refused) return fail(409, error.message);
    console.error('Asking TikTok what an account allows', error);
    return fail(502, 'TikTok didn’t answer. Try again in a few minutes.');
  }
}
