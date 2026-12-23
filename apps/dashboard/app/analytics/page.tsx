import { Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Breakdowns } from './breakdowns';
import { Overview } from './overview';
import { today } from '../../lib/format';
import { parseRange } from './range';
import { loadReport } from './report';

export default function Page({ searchParams }: PageProps<'/analytics'>) {
  return <Shell section="/analytics"><Analytics searchParams={searchParams} /></Shell>;
}

async function Analytics({ searchParams }: Pick<PageProps<'/analytics'>, 'searchParams'>) {
  const day = today();
  const report = await loadReport(parseRange(await searchParams, day), day);
  if (!report) return <Unavailable />;
  return <>
    <Refresh active={false} />
    <Overview report={report} today={day} />
    <Breakdowns report={report} />
  </>;
}
