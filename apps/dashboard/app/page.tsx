import Link from 'next/link';
import { Alerts } from '../components/alerts';
import { ActiveRun, Empty, Kpis, Panel, Status, VideoRow } from '../components/bits';
import { Refresh } from '../components/client';
import { Shell } from '../components/shell';
import { overview } from '../lib/data';
import { ago, compact, today } from '../lib/format';
import { alerts } from '../lib/insights';
import { channelAnalytics, channels, find, posts, settle, total, value, VIEWS } from '../lib/postiz';

export default function Page() {
  return <Shell title="Overview" section="/"><Overview /></Shell>;
}

async function Overview() {
  const [db, connected, scheduled] = await Promise.all([overview(), settle(channels()), settle(posts(today()))]);
  const live = connected?.data.filter(c => !c.disabled) ?? [];
  const [analytics, issues] = await Promise.all([
    Promise.all(live.map(c => settle(channelAnalytics(c.id)))),
    alerts({ db, connected, scheduled }),
  ]);
  const since = Date.now() - 30 * 86_400_000;
  const published = scheduled?.data.filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) > since).length;
  const tone = issues.some(i => i.tone === 'danger') ? 'danger' : 'warning';

  return (
    <>
      <Refresh active={db.active.length > 0} />
      <Kpis items={[
        { label: 'Videos started', value: String(db.counts.started), note: `${db.counts.rendered} rendered · last 24h` },
        { label: 'Posts published', value: compact(published), note: 'Last 30 days' },
        { label: 'Views', value: compact(total(analytics.map(a => value(find(a, VIEWS))))), note: 'Last 30 days, all channels' },
        { label: 'Needs attention', value: String(issues.length), note: issues.length ? 'See notifications' : 'All clear', tone: issues.length ? tone : undefined },
      ]} />
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col gap-5">
          <Panel title="Active pipelines" action={<Link href="/pipelines">All runs</Link>}>
            {db.active.length
              ? db.active.map(v => <ActiveRun key={v.id} video={v} />)
              : <Empty>Nothing is generating. {db.lastSeen ? `Last heartbeat ${ago(db.lastSeen)}.` : 'No generator heartbeat yet.'}</Empty>}
          </Panel>
          <Panel title="Recent videos" action={<Link href="/videos">Video library</Link>}>
            {db.recent.length ? db.recent.map(v => <VideoRow key={v.id} video={v} />) : <Empty>No videos yet.</Empty>}
          </Panel>
        </div>
        <Panel title="Needs attention" action={issues.length ? <Status tone={tone}>{issues.length} open</Status> : undefined} className="h-fit">
          <Alerts items={issues} />
        </Panel>
      </div>
    </>
  );
}
