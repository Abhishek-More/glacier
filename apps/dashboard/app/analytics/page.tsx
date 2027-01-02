import { cacheLife } from 'next/cache';
import { cache, Suspense } from 'react';
import { Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { today } from '../../lib/format';
import { historyDays } from '../../lib/plan';
import { can } from '../../lib/studio';
import { Dashboard } from './dashboard';
import { ExportMenu, FilterMenu, Sides } from './filters';
import { parseFilter, parseRange } from './range';
import { loadReport, VIDEOS } from './report';
import { UpdateTimes } from './update-times';

/** Numbers arrive every 10 minutes at the most. */
const EVERY = 5 * 60_000;

type Search = Pick<PageProps<'/analytics'>, 'searchParams'>;

/** Once per request, for the header and the page. */
const load = cache(async (searchParams: Search['searchParams']) => {
  const [query, days] = await Promise.all([searchParams, historyDays()]);
  const day = today();
  return { day, days, report: await loadReport(parseRange(query, day, days), day, parseFilter(query)) };
});

export default function Page({ searchParams }: PageProps<'/analytics'>) {
  return <><Suspense fallback={<ShellLoading section="/analytics" tabs={<></>} flush />}><Loaded searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ searchParams }: Search) {
  'use cache: private';
  cacheLife('page');
  return <Shell section="/analytics" flush count={<UpdateTimes />} tabs={<Tabs searchParams={searchParams} />} header={<Actions searchParams={searchParams} />}><Analytics searchParams={searchParams} /></Shell>;
}

async function Tabs({ searchParams }: Search) {
  const { report } = await load(searchParams);
  return report && <Sides options={report.options} />;
}

async function Actions({ searchParams }: Search) {
  const { day, days, report } = await load(searchParams);
  if (!report) return null;
  return <><FilterMenu options={report.options} today={day} days={days} shown={report.brands.length} /><ExportMenu disabled={!report.accounts.length} /></>;
}

async function Analytics({ searchParams }: Search) {
  const [{ report: loaded }, compose] = await Promise.all([load(searchParams), can('contributor')]);
  if (!loaded) return <Unavailable />;
  // What only exports and the assistant read stays here.
  const { history: _, posts: _posts, tags: _tags, youtube: _youtube, ...report } = loaded;
  return <>
    <Refresh every={EVERY} />
    <Dashboard report={{ ...report, videos: report.videos.slice(0, VIDEOS) }} videoCount={report.videos.length} compose={compose} />
  </>;
}
