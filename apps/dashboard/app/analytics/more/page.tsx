import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Empty, Unavailable } from '../../../components/bits';
import { Refresh } from '../../../components/client';
import { Shell } from '../../../components/shell';
import { today } from '../../../lib/format';
import { settle } from '../../../lib/posts';
import { can } from '../../../lib/studio';
import { Cards } from '../cards';
import { loadInsights } from '../insights';
import { Head, YouTube } from '../overview';
import { address, parseFilter, parseRange } from '../range';
import { loadReport } from '../report';

export default function Page({ searchParams }: PageProps<'/analytics/more'>) {
  return <Shell section="/analytics" title="More analytics"><More searchParams={searchParams} /></Shell>;
}

async function More({ searchParams }: Pick<PageProps<'/analytics/more'>, 'searchParams'>) {
  const day = today();
  const query = await searchParams;
  const loaded = await loadReport(parseRange(query, day), day, parseFilter(query));
  if (!loaded) return <Unavailable />;
  const insights = await settle(loadInsights(loaded, day, await can('contributor')));
  // The browser only needs the dates, filters and YouTube's numbers.
  const { history: _, ...rest } = loaded;
  const report = { ...rest, posts: [] };
  const kept = Object.fromEntries(Object.entries(query).filter((entry): entry is [string, string | string[]] => entry[1] != null));
  return <>
    <Refresh />
    <div className="@container flex min-w-0 flex-col gap-4">
      <Link href={address('', kept)} className="flex w-fit items-center gap-1 text-[13px] font-medium text-primary hover:underline print:hidden"><ArrowLeft size={14} aria-hidden />Analytics</Link>
      <Head report={report} today={day} />
    </div>
    {!report.accounts.length ? <Empty>No channel analytics {report.period}.</Empty> : <>
      <YouTube report={report} />
      {insights ? <Cards insights={insights} /> : <Unavailable />}
    </>}
  </>;
}
