import Link from 'next/link';
import { Alerts } from '../components/alerts';
import { ActiveRun, Empty, Kpis, Panel, Status, VideoRow } from '../components/bits';
import { Refresh } from '../components/client';
import { Shell } from '../components/shell';
import { overview } from '../lib/data';
import { ago, compact, today } from '../lib/format';
import { alerts } from '../lib/insights';
import { channelAnalytics, channels, find, posts, settle, total, value, VIEWS } from '../lib/postiz';
import { facebook, facebookHistory, unreportedPosts, videoCounters, youtube, youtubeHistory } from '../lib/native-analytics';

export default function Page() {
  return <Shell title="Overview" section="/"><Overview /></Shell>;
}

async function Overview() {
  const [db, connected, scheduled] = await Promise.all([overview(), settle(channels()), settle(posts(today()))]);
  const live = connected?.data.filter(c => !c.disabled) ?? [];
  const now = Date.now();
  const since = Date.parse(today()) - 29 * 86_400_000;
  const published = scheduled?.data.filter(p => p.state === 'PUBLISHED' && Date.parse(p.publishDate) > now - 30 * 86_400_000 && Date.parse(p.publishDate) <= now);
  const nativeYouTube = new Set(live.filter(youtube).map(c => c.id));
  const recent = published?.filter(p => nativeYouTube.has(p.integration.id) && Date.parse(p.publishDate) >= since) ?? [];
  const [native, pages, counters, analytics, issues] = await Promise.all([
    youtubeHistory(live), facebookHistory(live), videoCounters(recent),
    Promise.all(live.filter(c => !youtube(c) && !facebook(c)).map(c => settle(channelAnalytics(c.id)))),
    alerts({ db, connected, scheduled }),
  ]);
  const first = new Date(since).toISOString().slice(0, 10);
  const views = analytics.map(a => value(find(a, VIEWS)));
  for (const history of [...native.values(), ...pages.values()]) {
    for (const row of history) if (row.date >= first) views.push(row.views);
  }
  const pending = unreportedPosts(recent, native, counters);
  for (const post of pending) views.push(counters.get(post.id)?.views ?? null);
  const tone = issues.some(i => i.tone === 'danger') ? 'danger' : 'warning';

  return (
    <>
      <Refresh active={db.active.length > 0} />
      <Kpis items={[
        { label: 'Videos started', value: String(db.counts.started), note: `${db.counts.rendered} rendered · last 24h` },
        { label: 'Posts published', value: compact(published?.length), note: 'Last 30 days' },
        { label: 'Views', value: compact(total(views)), note: pending.length ? 'Last 30 days · includes newer posts' : 'Last 30 days, all channels' },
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
