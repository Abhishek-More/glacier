import type { NextRequest } from 'next/server';
import { commentControl, waitingComments } from '../../lib/comments';
import { isStudio, read, videoDisplayStatus, type Video } from '../../lib/data';

export type FoundVideo = { id: string; title: string; status: Video['status'] };
/** What the command menu shows. `comments` is left out of a search. */
export type Results = { videos: FoundVideo[]; comments?: { waiting: number; paused: boolean } };

/** The newest videos, or the newest whose title has `q` in it. Titles are the ones the Videos page shows. */
const videos = (q: string) => read(async tx => {
  const title = tx`coalesce(v.script->>'title', v.narration->>'title', t.mistake)`;
  return [...await tx<FoundVideo[]>`select v.id, ${title} as title, ${videoDisplayStatus(tx)} as status
    from videos v join tips t on t.id = v.tip_id
    ${q ? tx`where ${title} ilike ${`%${q.replace(/[\\%_]/g, '\\$&')}%`}` : tx``}
    order by v.created_at desc, v.id limit ${q ? 10 : 5}`];
});

/** ?q= searches video titles. Without it, everything the menu opens with. Reads through read(), so visitors get the demo's. */
export async function GET(request: NextRequest) {
  // Postgres refuses text with a null character.
  const q = (request.nextUrl.searchParams.get('q') ?? '').replaceAll('\0', '').trim().slice(0, 100);
  // Customers have no video library; see studioPage().
  const found = isStudio().then(studio => studio ? videos(q) : []);
  const headers = { 'Cache-Control': 'no-store' };
  if (q) return Response.json({ videos: await found } satisfies Results, { headers });
  const [list, { count }, { paused }] = await Promise.all([found, waitingComments(), commentControl()]);
  return Response.json({ videos: list, comments: { waiting: count, paused } } satisfies Results, { headers });
}
