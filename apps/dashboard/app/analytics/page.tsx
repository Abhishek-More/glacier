import Link from 'next/link';
import { ChannelCell, Empty, Kpis, Panel, Unavailable } from '../../components/bits';
import { LocalTime, Refresh, ViewsChart } from '../../components/client';
import { Shell } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { postVideos } from '../../lib/data';
import { compact, platform, today } from '../../lib/format';
import {
  comparePlatforms, DAYS, HOURS, MIN_POSTS, platformOf, postResults, sampleSettled, timing, type PlatformRow, type Result, type Timing,
} from '../../lib/insights';
import {
  channelAnalytics, channels, COMMENTS, excerpt, find, FOLLOWERS, LIKES, posts, settle, total, value, VIEWS, type Metric,
} from '../../lib/postiz';

export default function Page() {
  return <Shell title="Analytics" section="/analytics"><Analytics /></Shell>;
}

const change = (metric?: Metric) =>
  metric?.percentageChange == null ? '–' : `${metric.percentageChange > 0 ? '+' : ''}${metric.percentageChange.toFixed(1)}%`;
const percent = (n: number | null) => (n == null ? '–' : `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`);
const HEAD = 'hover:bg-transparent [&_th]:text-muted-foreground [&_th:first-child]:pl-5 [&_th:last-child]:pr-5';
const ROW = '[&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5';

async function Analytics() {
  const [connected, scheduled, videos] = await Promise.all([settle(channels()), settle(posts(today())), postVideos()]);
  if (!connected) return <Unavailable />;
  const now = Date.now();
  const live = connected.data.filter(c => !c.disabled);
  const all = scheduled?.data ?? [];

  const since = now - 30 * 86_400_000;
  const recent = all
    .filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) > since)
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate))
    .slice(0, 10);
  // Per-post reads: the 10 newest posts plus a capped settled sample, deduplicated, inside the Postiz API budget.
  const { sample, capped } = sampleSettled(all, now);
  const [metrics, results] = await Promise.all([
    Promise.all(live.map(c => settle(channelAnalytics(c.id)))),
    postResults([...recent, ...sample], now),
  ]);
  const sum = (patterns: RegExp[]) => compact(total(metrics.map(m => value(find(m, patterns)))));

  const days = new Map<string, Record<string, number | string>>();
  const series = new Map<string, { key: string; name: string; color: string }>();
  live.forEach((channel, i) => {
    const views = find(metrics[i], VIEWS);
    if (!views || views.notDaily) return;
    const { key, name, color } = platform(channel.identifier);
    series.set(key, { key, name, color });
    for (const point of views.data) {
      const day = days.get(point.date) ?? { date: point.date };
      day[key] = (Number(day[key]) || 0) + Number(point.total);
      days.set(point.date, day);
    }
  });
  const chart = [...days.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const top = recent
    .map(post => ({ post, metrics: results.get(post.id), views: value(find(results.get(post.id), VIEWS)) }))
    .sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  const settledResults: Result[] = sample.map(post => ({ post, platform: platformOf(post), views: value(find(results.get(post.id), VIEWS)) }));
  const { rows, shared } = comparePlatforms({ live, metrics, posts: all, results: settledResults, videos, now });

  return (
    <>
      <Refresh active={false} />
      <Kpis items={[
        { label: 'Views', value: sum(VIEWS), note: 'Last 30 days' },
        { label: 'Likes', value: sum(LIKES), note: 'Last 30 days' },
        { label: 'Comments', value: sum(COMMENTS), note: 'Last 30 days' },
        { label: 'Followers', value: sum(FOLLOWERS), note: 'All channels' },
      ]} />
      <Panel title="Views per day" action="Last 30 days">
        {chart.length ? <div className="px-3 pt-4 pb-3"><ViewsChart data={chart} series={[...series.values()]} /></div>
          : <Empty>Postiz hasn't reported daily views yet.</Empty>}
      </Panel>
      <Comparison rows={rows} shared={shared} posts={!!scheduled} />
      <BestTime rows={rows} results={settledResults} capped={capped} posts={!!scheduled} />
      <Panel title="By channel">
        {live.length ? (
          <Table>
            <TableHeader>
              <TableRow className={HEAD}>
                <TableHead>Channel</TableHead><TableHead className="text-right">Views</TableHead><TableHead className="text-right">Change</TableHead>
                <TableHead className="text-right">Likes</TableHead><TableHead className="text-right">Comments</TableHead><TableHead className="text-right">Followers</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {live.map((channel, i) => (
                <TableRow key={channel.id} className={ROW}>
                  <TableCell className="max-w-64"><ChannelCell name={channel.name} picture={channel.picture} identifier={channel.identifier} /></TableCell>
                  <TableCell className="text-right font-mono">{compact(value(find(metrics[i], VIEWS)))}</TableCell>
                  <TableCell className="text-right font-mono text-muted-foreground">{change(find(metrics[i], VIEWS))}</TableCell>
                  <TableCell className="text-right font-mono">{compact(value(find(metrics[i], LIKES)))}</TableCell>
                  <TableCell className="text-right font-mono">{compact(value(find(metrics[i], COMMENTS)))}</TableCell>
                  <TableCell className="text-right font-mono">{compact(value(find(metrics[i], FOLLOWERS)))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : <Empty>No active channels.</Empty>}
      </Panel>
      <Panel title="Recent posts" action="Newest 10 published">
        {top.length ? (
          <Table>
            <TableHeader>
              <TableRow className={HEAD}>
                <TableHead>Post</TableHead><TableHead>Channel</TableHead><TableHead>Published</TableHead>
                <TableHead className="text-right">Views</TableHead><TableHead className="text-right">Likes</TableHead><TableHead className="text-right">Comments</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {top.map(({ post, metrics: m, views }) => {
                const video = videos.get(post.id);
                return (
                  <TableRow key={post.id} className={ROW}>
                    <TableCell className="max-w-80">
                      {video
                        ? <Link href={`/videos/${video.id}`} className="block truncate font-[570] hover:text-primary">{video.title}</Link>
                        : <span className="block truncate">{excerpt(post.content) || 'No caption'}</span>}
                    </TableCell>
                    <TableCell className="max-w-56"><ChannelCell name={post.integration.name} picture={post.integration.picture} identifier={post.integration.providerIdentifier} /></TableCell>
                    <TableCell className="text-muted-foreground"><LocalTime value={post.publishDate} /></TableCell>
                    <TableCell className="text-right font-mono">{compact(views)}</TableCell>
                    <TableCell className="text-right font-mono">{compact(value(find(m, LIKES)))}</TableCell>
                    <TableCell className="text-right font-mono">{compact(value(find(m, COMMENTS)))}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : <Empty>{scheduled ? 'Nothing published in the last 30 days.' : 'Postiz posts could not be loaded.'}</Empty>}
      </Panel>
    </>
  );
}

/** Evidence-only findings: each needs MIN_POSTS settled posts per platform compared. */
function findings(rows: PlatformRow[], shared: number) {
  const out: string[] = [];
  const reach = rows.filter(r => r.sampled >= MIN_POSTS && r.median != null);
  if (reach.length >= 2) {
    const [first, second] = reach.toSorted((a, b) => b.median! - a.median!);
    out.push(`${first.name} gets the most views per post: median ${compact(first.median)} over ${first.sampled} posts, against ${compact(second.median)} on ${second.name}.`);
  }
  const winner = rows.filter(r => r.contests).toSorted((a, b) => b.wins - a.wins)[0];
  if (shared >= MIN_POSTS && winner?.wins) {
    out.push(`On ${shared} videos posted to several platforms, ${winner.name} had the most views ${winner.wins} ${winner.wins === 1 ? 'time' : 'times'}.`);
  }
  return out;
}

function Comparison({ rows, shared, posts }: { rows: PlatformRow[]; shared: number; posts: boolean }) {
  const notes = findings(rows, shared);
  return (
    <Panel title="Platform comparison" action="Last 30 days">
      {rows.length ? <>
        <div className="px-5 py-3.5 text-muted-foreground">
          {notes.length
            ? <ul className="list-disc space-y-1 pl-4 text-foreground">{notes.map(n => <li key={n}>{n}</li>)}</ul>
            : <p>{posts
              ? `No platform comparison yet. It needs ${MIN_POSTS}+ posts that are 3 days old on at least two platforms.`
              : 'Postiz posts could not be loaded, so only channel totals are shown.'}</p>}
        </div>
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead>Platform</TableHead>
              <TableHead className="text-right">Posts</TableHead>
              <TableHead className="text-right">Failed</TableHead>
              <TableHead className="text-right">Views</TableHead>
              <TableHead className="text-right"><abbr title="Likes and comments as a share of views" className="no-underline">Engagement</abbr></TableHead>
              <TableHead className="text-right">Followers</TableHead>
              <TableHead className="text-right"><abbr title="Median views of posts at least 3 days old" className="no-underline">Views per post</abbr></TableHead>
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
                <TableCell className="text-right font-mono">
                  {r.median == null ? '–' : compact(r.median)}
                  <span className="block text-xs text-muted-foreground">
                    {r.sampled ? `${r.sampled} ${r.sampled === 1 ? 'post' : 'posts'}${r.sampled < MIN_POSTS ? ', too few' : ''}` : 'no settled posts'}
                  </span>
                </TableCell>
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

function BestTime({ rows, results, capped, posts }: { rows: PlatformRow[]; results: Result[]; capped: boolean; posts: boolean }) {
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
            Median views by publish slot, from the last 30 days. A slot needs {MIN_POSTS}+ posts to count, and the best must beat the
            platform's typical post by 10%.{capped ? ' Only the newest settled posts per platform are read, to stay within the Postiz API limit.' : ''}
          </p>
        </>}
    </Panel>
  );
}
