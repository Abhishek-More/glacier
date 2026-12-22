import { Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Breakdowns } from './breakdowns';
import { Overview } from './overview';
import { loadReport } from './report';

export default function Page() {
  return <Shell section="/analytics"><Analytics /></Shell>;
}

async function Analytics() {
  const report = await loadReport();
  if (!report) return <Unavailable />;
  return <>
    <Refresh active={false} />
    <Overview report={report} />
    <Breakdowns report={report} />
  </>;
}
