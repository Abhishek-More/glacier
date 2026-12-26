import { Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { today } from '../../lib/format';
import { settle } from '../../lib/posts';
import { can } from '../../lib/studio';
import { Dashboard } from './dashboard';
import { loadAudience, loadInsights } from './insights';
import { parseFilter, parseRange } from './range';
import { loadReport } from './report';

/** Posts sent to the browser, which sorts and pages them there. Exports have them all. */
const MOST = 500;

export default function Page({ searchParams }: PageProps<'/analytics'>) {
  return <Shell section="/analytics"><Analytics searchParams={searchParams} /></Shell>;
}

async function Analytics({ searchParams }: Pick<PageProps<'/analytics'>, 'searchParams'>) {
  const day = today();
  const query = await searchParams;
  const loaded = await loadReport(parseRange(query, day), day, parseFilter(query));
  if (!loaded) return <Unavailable />;
  // Two years of days for every channel stays here.
  const { history: _, ...report } = loaded;
  const compose = await can('contributor');
  const [insights, audience] = await Promise.all([settle(loadInsights(report, day, compose)), settle(loadAudience(report))]);
  return <>
    <Refresh />
    <Dashboard report={{ ...report, posts: report.posts.slice(0, MOST) }} postCount={report.posts.length} today={day} insights={insights} audience={audience} compose={compose} />
  </>;
}
