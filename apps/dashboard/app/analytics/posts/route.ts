import type { NextRequest } from 'next/server';
import { loadPosts } from '../report';

/** ?id= once for each post of a video. Reads through read(), so it only finds posts of the workspace that asks. */
export async function GET(request: NextRequest) {
  const ids = request.nextUrl.searchParams.getAll('id');
  // Postgres refuses text with a null character.
  if (!ids.length || ids.length > 50 || ids.some(id => id.includes('\0'))) return Response.json({ error: 'Ask for 1 to 50 posts.' }, { status: 400 });
  return Response.json(await loadPosts(ids), { headers: { 'Cache-Control': 'private, no-store' } });
}
