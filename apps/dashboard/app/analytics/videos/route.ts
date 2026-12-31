import type { NextRequest } from 'next/server';
import { today } from '../../../lib/format';
import { historyDays } from '../../../lib/plan';
import { parseFilter, parseRange, toQuery } from '../range';
import { loadVideos } from '../report';

/** The page's own query, plus ?key=, ?dir= and ?offset=: more rows of its Videos table. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const query = toQuery(params);
  const offset = Number(params.get('offset'));
  if (!Number.isSafeInteger(offset) || offset < 0) return Response.json({ error: 'Bad offset.' }, { status: 400 });
  const order = { key: params.get('key') === 'views' ? 'views' : 'at', dir: params.get('dir') === '-1' ? -1 : 1 } as const;
  const videos = await loadVideos(parseRange(query, today(), await historyDays()), parseFilter(query), order, offset);
  if (!videos) return Response.json({ error: 'The videos can’t be loaded right now.' }, { status: 503 });
  return Response.json(videos, { headers: { 'Cache-Control': 'private, no-store' } });
}
