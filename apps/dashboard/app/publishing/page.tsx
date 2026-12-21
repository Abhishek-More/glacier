import Link from 'next/link';
import { Access } from '../../components/access';
import { Empty, Kpis, Panel, Status, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { PostRow, When, type Item } from '../../components/posts';
import { Shell } from '../../components/shell';
import { Button } from '@/components/ui/button';
import { read } from '../../lib/data';
import { ago, today } from '../../lib/format';
import { channels, excerpt, POST_STATE, posts, settle, type Post } from '../../lib/postiz';
import { studioAccess } from '../../lib/studio';
import { Calendar } from './calendar';
import { PostActions, RefreshButton } from './controls';

type Search = Promise<{ month?: string | string[]; post?: string | string[] }>;

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Shell title="Publishing" section="/publishing"><Publishing searchParams={searchParams} /></Shell>;
}

type Linked = { post: string; id: string; title: string; preview_url: string | null };
type Delivery = {
  id: string; integration_id: string; video_id: string | null; title: string | null; post_id: string | null;
  media_path: string; state: 'pending' | 'confirmed' | 'unknown' | 'rejected' | 'cancelled'; error: string | null; created_at: Date;
};
type Operation = { post_id: string; operation: string; started_at: Date };

const STUCK_MS = 2 * 60_000;
// ponytail: navigation is bounded (6 months back, 13 ahead to cover the one-year scheduling limit plus time zones)
// so public visitors can't drain the shared Postiz request budget.
const BACK = 6;
const AHEAD = 13;

const by = (order: 1 | -1) => (a: Post, b: Post) => order * (Date.parse(a.publishDate) - Date.parse(b.publishDate));
const shift = (month: string, by: number) => {
  const d = new Date(`${month}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
};
const months = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5)) - Number(a.slice(5));
const url = (path: string | null | undefined) => (path && /^https?:\/\//.test(path) ? path : null);
/** Postiz stores captions as HTML; the preview shows them as plain text. */
const plain = (html: string) => html.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

async function Publishing({ searchParams }: { searchParams: Search }) {
  const now = today();
  const current = now.slice(0, 7);
  const { month: asked, post } = await searchParams;
  const month = typeof asked === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && months(current, asked) >= -BACK && months(current, asked) <= AHEAD ? asked : current;
  const access = await studioAccess();
  const open = access === 'open';

  // Today's ±30 day window always covers the current month; other months use a window centred on their 15th.
  const [recent, other, linked, delivered, ops, connected] = await Promise.all([
    settle(posts(now)),
    month === current ? null : settle(posts(`${month}-15`)),
    read(tx => tx<Linked[]>`
      select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url
      from videos v join tips t on t.id = v.tip_id, unnest(v.postiz_post_ids) p`),
    settle(read(tx => tx<Delivery[]>`
      select d.id, d.integration_id, d.video_id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        d.post_id, d.media_path, d.state, d.error, d.created_at
      from deliveries d left join videos v on v.id = d.video_id left join tips t on t.id = v.tip_id
      -- ponytail: reads every delivery that produced a post; bound by created_at if the table grows past a few thousand rows.
      where d.post_id is not null or d.state = 'unknown' or (d.state = 'pending' and d.created_at < now() - interval '10 minutes')
        or (d.state = 'rejected' and d.created_at > now() - interval '7 days')
      order by d.created_at desc`)),
    open ? settle(read(tx => tx<Operation[]>`select post_id, operation, started_at from post_operations order by started_at`)) : null,
    open ? settle(channels()) : null,
  ]);

  const videos = new Map(linked.map(v => [v.post, v]));
  const deliveries = new Map((delivered ?? []).filter(d => d.post_id).map(d => [d.post_id!, d]));
  // Past STUCK_MS changePost re-reads Postiz and settles the old write, so stuck posts get their actions back.
  const busy = new Map((ops ?? []).filter(o => Date.now() - o.started_at.getTime() <= STUCK_MS).map(o => [o.post_id, o.operation]));
  const item = (p: Post): Item => {
    const video = videos.get(p.id);
    const delivery = deliveries.get(p.id);
    return {
      id: p.id,
      date: p.publishDate,
      state: p.state,
      status: POST_STATE[p.state],
      text: excerpt(p.content),
      caption: open ? plain(p.content) : '',
      error: p.error,
      url: p.releaseURL,
      released: !!(p.releaseURL || p.releaseId),
      channel: { name: p.integration.name, picture: p.integration.picture, identifier: p.integration.providerIdentifier },
      video: video ? { id: video.id, title: video.title } : delivery?.video_id ? { id: delivery.video_id, title: delivery.title ?? 'Video' } : null,
      preview: open ? url(video?.preview_url) ?? url(delivery?.media_path) : null,
      busy: busy.get(p.id) ?? null,
    };
  };
  const list = (items: Post[], empty: string) => items.length
    ? <ul>{items.map(p => { const i = item(p); return <PostRow key={p.id} item={i}>{open && <PostActions item={i} />}</PostRow>; })}</ul>
    : <Empty>{empty}</Empty>;

  if (typeof post === 'string' && post) return <>
    <Refresh active={false} />
    <Panel title="Post details" action={<Link href="/publishing">All posts</Link>}>
      {recent ? list(recent.data.filter(p => p.id === post), 'Post no longer in the synced window.') : <Unavailable />}
    </Panel>
  </>;

  const state = (s: Post['state']) => (recent?.data ?? []).filter(p => p.state === s);
  const drafts = state('DRAFT').sort(by(1));
  const queued = state('QUEUE').sort(by(1));
  const failed = state('ERROR').sort(by(-1));
  const published = state('PUBLISHED').sort(by(-1));
  const shown = month === current ? recent : other;

  return (
    <>
      <Refresh active={false} />
      <div className="-mt-2 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {recent ? `Lists cover 30 days back to 30 days ahead · synced from Postiz ${ago(recent.at)}` : 'Postiz is unreachable'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {open && <RefreshButton />}
          {open && <Button variant="outline" nativeButton={false} render={<Link href="/comments" />}>Comments</Button>}
          {access !== 'disabled' && <Button nativeButton={false} render={<Link href="/publishing/new" />}>New post</Button>}
        </div>
      </div>
      <Access />
      {open && <Reconcile ops={ops} deliveries={delivered} posts={recent?.data ?? []} claimed={new Set([...videos.keys(), ...deliveries.keys()])}
        names={new Map((connected?.data ?? []).map(c => [c.id, c.name]))} />}
      {recent ? <>
        <Kpis items={[
          { label: 'Drafts', value: String(drafts.length), note: 'Waiting for approval' },
          { label: 'Scheduled', value: String(queued.length) },
          { label: 'Published', value: String(published.length) },
          { label: 'Failed', value: String(failed.length), tone: failed.length ? 'danger' : undefined },
        ]} />
        {failed.length > 0 && <Panel title="Failed">{list(failed, '')}</Panel>}
      </> : <Panel title="Posts"><Unavailable /></Panel>}
      <Panel title="Calendar">
        {shown
          ? <Calendar month={month} current={current} items={shown.data.map(item)} open={open}
              prev={months(current, shift(month, -1)) >= -BACK ? `/publishing?month=${shift(month, -1)}` : null}
              next={months(current, shift(month, 1)) <= AHEAD ? `/publishing?month=${shift(month, 1)}` : null} />
          : <Unavailable />}
      </Panel>
      {recent && <>
        <Panel title="Drafts">{list(drafts, 'No drafts waiting for approval.')}</Panel>
        <Panel title="Scheduled">{list(queued, 'Nothing scheduled.')}</Panel>
        <Panel title="Published">{list(published, 'Nothing published in the last 30 days.')}</Panel>
      </>}
    </>
  );
}

/** Writes whose outcome is unknown. They are never retried automatically; the operator checks the destination first. */
function Reconcile({ ops, deliveries, posts, claimed, names }: {
  ops: Operation[] | null;
  deliveries: Delivery[] | null;
  posts: Post[];
  claimed: Set<string>;
  names: Map<string, string>;
}) {
  const stuck = (ops ?? []).filter(o => Date.now() - o.started_at.getTime() > STUCK_MS);
  const unknown = (deliveries ?? []).filter(d => d.state === 'unknown' || d.state === 'pending');
  const rejected = (deliveries ?? []).filter(d => d.state === 'rejected');
  if (ops && deliveries && !stuck.length && !unknown.length && !rejected.length) return null;
  const byId = new Map(posts.map(p => [p.id, p]));
  const channel = (id: string) => names.get(id) ?? posts.find(p => p.integration.id === id)?.integration.name ?? `Channel ${id.slice(0, 8)}`;
  const row = 'flex flex-col gap-1.5 border-b px-5 py-3.5 last:border-b-0';

  return (
    <Panel title="Needs reconciliation" action={<Status tone="warning">{stuck.length + unknown.length + rejected.length} open</Status>}>
      {(!ops || !deliveries) && <p role="alert" className={`${row} text-destructive`}>Couldn&apos;t load {!ops ? 'post updates' : 'manual deliveries'}. Check the database before changing posts.</p>}
      <ul>
        {stuck.map(o => {
          const post = byId.get(o.post_id);
          return (
            <li key={o.post_id} className={row}>
              <span className="flex flex-wrap items-center gap-2 font-[570]">
                <Status tone="warning">Unconfirmed {o.operation}</Status>
                {post ? `${post.integration.name} · ${POST_STATE[post.state][0]}` : `Post ${o.post_id}`}
              </span>
              <span className="text-[13px] text-muted-foreground">
                Started <When value={o.started_at.toISOString()} /> ({ago(o.started_at)}){post && <> · scheduled <When value={post.publishDate} /></>}
              </span>
              <span className="text-[13px]">
                The dashboard didn&apos;t hear back from Postiz. Check it on the platform first. {post
                  ? 'Any next change on this post re-reads Postiz and records what happened before it runs.'
                  : 'It is outside the synced window; use Refresh, then find it in the calendar.'}
              </span>
            </li>
          );
        })}
        {unknown.map(d => {
          const name = channel(d.integration_id);
          const since = d.created_at.getTime() - 3_600_000;
          const matches = posts.filter(p => p.integration.id === d.integration_id && !claimed.has(p.id) && Date.parse(p.publishDate) >= since).slice(0, 3);
          return (
            <li key={d.id} className={row}>
              <span className="flex flex-wrap items-center gap-2 font-[570]"><Status tone="warning">Outcome unknown</Status>{name}</span>
              <span className="text-[13px] text-muted-foreground">
                Sent <When value={d.created_at.toISOString()} /> ({ago(d.created_at)}) · delivery {d.id.slice(0, 8)}
                {d.video_id && <> · <Link href={`/videos/${d.video_id}`} className="text-primary">{d.title ?? 'Video'}</Link></>}
                {url(d.media_path) && <> · <a href={url(d.media_path)!} target="_blank" rel="noreferrer" className="text-primary">Media</a></>}
              </span>
              {d.error && <span className="text-[13px] text-destructive">{d.error}</span>}
              <span className="text-[13px]">
                {matches.length
                  ? <>Possible matches on {name}: {matches.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link href={`/publishing?month=${p.publishDate.slice(0, 7)}`} className="text-primary">{POST_STATE[p.state][0]} <When value={p.publishDate} /></Link></span>)}. </>
                  : <>No matching post on {name} in the synced window. </>}
                Check {name} before sending this again, or it may post twice.
              </span>
            </li>
          );
        })}
        {rejected.map(d => {
          const name = channel(d.integration_id);
          return (
            <li key={d.id} className={row}>
              <span className="flex flex-wrap items-center gap-2 font-[570]"><Status tone="danger">Rejected</Status>{name}</span>
              <span className="text-[13px] text-muted-foreground">
                <When value={d.created_at.toISOString()} /> ({ago(d.created_at)})
                {d.video_id && <> · <Link href={`/videos/${d.video_id}`} className="text-primary">{d.title ?? 'Video'}</Link></>}
              </span>
              {d.error && <span className="text-[13px] text-destructive">{d.error}</span>}
              <span className="text-[13px]">
                Nothing went out on {name}. To retry, <Link href={d.video_id ? `/publishing/new?video=${d.video_id}` : '/publishing/new'} className="font-medium text-primary">create a new post</Link> with only {name} selected so other channels don&apos;t post twice.
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
