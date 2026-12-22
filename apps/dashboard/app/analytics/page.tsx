import { Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Breakdowns } from './breakdowns';
import { Overview } from './overview';
import { loadReport } from './report';

export default function Page({ searchParams }: PageProps<'/analytics'>) {
  return <Shell section="/analytics"><Analytics searchParams={searchParams} /></Shell>;
}

async function Analytics({ searchParams }: Pick<PageProps<'/analytics'>, 'searchParams'>) {
  const query = await searchParams;
  const days = query.days === '7' || query.days === '14' ? Number(query.days) : 30;
  const selected = typeof query.channel === 'string' ? [query.channel] : query.channel ?? [];
  let timeZone = 'America/New_York';
  if (typeof query.tz === 'string') {
    try {
      timeZone = new Intl.DateTimeFormat('en-US', { timeZone: query.tz }).resolvedOptions().timeZone;
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  const data = await loadReport(days, typeof query.platform === 'string' ? query.platform : '', selected, timeZone);
  if (!data) return <Unavailable />;
  return <>
    <Refresh active={false} />
    <Overview {...data} />
    <Breakdowns report={data.report} />
  </>;
}
