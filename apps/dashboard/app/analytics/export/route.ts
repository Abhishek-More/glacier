import type { NextRequest } from 'next/server';
import { today } from '../../../lib/format';
import { parseFilter, parseRange } from '../range';
import { loadReport } from '../report';
import { FILES } from './files';

/** ?file= names one of FILES; the rest is the page's own query. Reads through read(), so signed-out visitors get the demo's. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const name = params.get('file');
  const file = FILES.get(name);
  if (!file) return new Response('There is no such export.', { status: 404 });
  const query = Object.fromEntries([...new Set(params.keys())].map(key => {
    const values = params.getAll(key);
    return [key, values.length > 1 ? values : values[0]];
  }));
  const day = today();
  const report = await loadReport(parseRange(query, day), day, parseFilter(query));
  if (!report) return new Response('The numbers can’t be loaded right now.', { status: 503 });
  const { from, to } = report.range;
  return new Response(file.make(report), { headers: {
    'Content-Type': `${file.type}; charset=utf-8`, 'Cache-Control': 'private, no-store',
    'Content-Disposition': `attachment; filename="glacier-${name}-${from}-to-${to}.${file.extension}"`,
  } });
}
