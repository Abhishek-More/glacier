import { Empty, Panel, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { compact } from '../../lib/format';
import { DAYS, HOURS, MIN_POSTS, timing, type PlatformRow, type Result, type Timing } from '../../lib/insights';
import { Breakdowns, Daily } from './breakdowns';
import { Overview } from './overview';
import { loadReport } from './report';

export default function Page({ searchParams }: PageProps<'/analytics'>) {
  return <Shell section="/analytics"><Analytics searchParams={searchParams} /></Shell>;
}

const percent = (n: number | null) => (n == null ? '–' : `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`);
const HEAD = 'hover:bg-transparent [&_th]:text-muted-foreground [&_th:first-child]:pl-5 [&_th:last-child]:pr-5';
const ROW = '[&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5';

async function Analytics({ searchParams }: Pick<PageProps<'/analytics'>, 'searchParams'>) {
  const query = await searchParams;
  const days = query.days === '7' || query.days === '14' ? Number(query.days) : 30;
  const data = await loadReport(days, typeof query.platform === 'string' ? query.platform : '');
  if (!data) return <Unavailable />;
  const { report, platforms, selectedPlatform, native, rows, shared, settled, capped, hasPosts } = data;
  return <>
    <Refresh active={false} />
    <Overview report={report} platforms={platforms} selectedPlatform={selectedPlatform} />
    <Breakdowns report={report}
      platformsPanel={<>
        <Comparison rows={rows} shared={shared} posts={hasPosts} days={days} />
        {report.accounts.map(a => {
          const history = native.get(a.id);
          return history && <Daily key={a.id} name={a.name} history={history} />;
        })}
      </>}
      timingPanel={<BestTime rows={rows} results={settled} capped={capped} posts={hasPosts} days={days} />} />
  </>;
}

function Comparison({ rows, shared, posts, days }: { rows: PlatformRow[]; shared: number; posts: boolean; days: number }) {
  const winner = rows.toSorted((a, b) => b.wins - a.wins)[0];
  return (
    <Panel title="Platform comparison" action={`Last ${days} days`}>
      {rows.length ? <>
        <div className="px-5 py-3.5 text-muted-foreground">
          <p>{!posts ? 'Postiz posts could not be loaded, so only channel totals are shown.'
            : shared < MIN_POSTS ? `Head-to-head needs ${MIN_POSTS}+ videos published at least 3 days ago on multiple platforms.`
            : winner.wins ? `On ${shared} videos posted to several platforms, ${winner.name} had the most views ${winner.wins} ${winner.wins === 1 ? 'time' : 'times'}.`
            : 'All head-to-head comparisons ended in a tie.'}</p>
        </div>
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead>Platform</TableHead>
              <TableHead className="text-right">Posts</TableHead>
              <TableHead className="text-right">Failed</TableHead>
              <TableHead className="text-right">Views</TableHead>
              <TableHead className="text-right"><abbr title="Likes and comments as a share of views" className="no-underline">Engagement</abbr></TableHead>
              <TableHead className="text-right">New followers</TableHead>
              <TableHead className="text-right"><abbr title="Same video on several platforms: how often this platform got the most views" className="no-underline">Head-to-head</abbr></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(r => (
              <TableRow key={r.key} className={ROW}>
                <TableCell>
                  <p className="flex items-center gap-2 font-medium"><span className="size-2 rounded-full" style={{ background: r.color }} aria-hidden />{r.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {r.accounts} {r.accounts === 1 ? 'account' : 'accounts'}{r.labels.length ? ` · views = ${r.labels.join(', ')}` : ''}
                  </p>
                </TableCell>
                <TableCell className="text-right font-mono">{posts ? r.published : '–'}</TableCell>
                <TableCell className="text-right font-mono">{posts && r.published + r.failed ? `${r.failed} (${percent(r.failed / (r.published + r.failed))})` : '–'}</TableCell>
                <TableCell className="text-right font-mono">{compact(r.views)}</TableCell>
                <TableCell className="text-right font-mono">{percent(r.engagement)}</TableCell>
                <TableCell className="text-right font-mono">{compact(r.followers)}</TableCell>
                <TableCell className="text-right font-mono">{r.contests ? `${r.wins} of ${r.contests}` : '–'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t px-5 py-3 text-xs text-muted-foreground">
          Each platform reports its own view metric, so compare direction rather than exact counts. Engagement shows only where the
          platform reports views and likes or comments.
        </p>
      </> : <Empty>No active channels or posts to compare.</Empty>}
    </Panel>
  );
}

function Slots({ label, t }: { label: string; t: Timing }) {
  return (
    <div className="min-w-0">
      <h4 className="text-xs font-medium text-muted-foreground">{label}</h4>
      <p className={t.best ? 'mt-0.5 font-[570]' : 'mt-0.5 text-muted-foreground'}>{t.verdict}</p>
      {t.slots.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`${label} results`}>
          {t.slots.map(s => (
            <li key={s.key} className={s.key === t.best?.key ? 'rounded-md bg-primary/10 px-2 py-1 text-xs text-primary'
              : s.posts < MIN_POSTS ? 'rounded-md border border-dashed px-2 py-1 text-xs text-muted-foreground' : 'rounded-md bg-muted px-2 py-1 text-xs'}>
              {s.label}: <span className="font-mono">{compact(s.median)}</span> median, {s.posts} {s.posts === 1 ? 'post' : 'posts'}
              {s.posts < MIN_POSTS && <span className="sr-only"> (too few to compare)</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function BestTime({ rows, results, capped, posts, days }: { rows: PlatformRow[]; results: Result[]; capped: boolean; posts: boolean; days: number }) {
  const groups = Map.groupBy(results, r => r.platform);
  return (
    <Panel title="Best time to publish" action="UTC · posts 3+ days old">
      {!posts ? <Empty>Postiz posts could not be loaded, so there are no results to analyze.</Empty>
        : !results.length ? (
          <Empty>
            No published posts are 3 days old yet. Recommendations start once a platform has {MIN_POSTS}+ such posts in at least two
            time slots.
          </Empty>
        ) : <>
          {rows.filter(r => groups.has(r.key)).map(r => {
            const rs = groups.get(r.key)!;
            const missing = rs.filter(x => x.views == null).length;
            return (
              <section key={r.key} aria-labelledby={`best-${r.key}`} className="border-b px-5 py-4 last:border-b-0">
                <h3 id={`best-${r.key}`} className="flex flex-wrap items-baseline gap-x-2 font-[610]">
                  {r.name}
                  <span className="text-xs font-normal text-muted-foreground">
                    {rs.length} {rs.length === 1 ? 'post' : 'posts'} analyzed{missing ? `, ${missing} without view data` : ''}
                  </span>
                </h3>
                <div className="mt-2 grid gap-4 md:grid-cols-2">
                  <Slots label="Time of day" t={timing(rs, HOURS)} />
                  <Slots label="Day of week" t={timing(rs, DAYS)} />
                </div>
              </section>
            );
          })}
          <p className="border-t px-5 py-3 text-xs text-muted-foreground">
            Median views by publish slot, from the last {days} days. A slot needs {MIN_POSTS}+ posts to count, and the best must beat the
            platform's typical post by 10%.{capped ? ' Only the newest settled posts per platform are read, to stay within the Postiz API limit.' : ''}
          </p>
        </>}
    </Panel>
  );
}
