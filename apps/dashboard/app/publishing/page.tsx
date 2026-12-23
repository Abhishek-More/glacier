import { Plus } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../components/access';
import { Empty, Panel, Status, Unavailable } from '../../components/bits';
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

type Search = PageProps<'/publishing'>['searchParams'];

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<Shell section="/publishing">Loading…</Shell>}>
    <Publishing searchParams={searchParams} />
  </Suspense>;
}

type Linked = { post: string; id: string; title: string; preview_url: string | null };
type Delivery = {
  id: string; integration_id: string; video_id: string | null; title: string | null; post_id: string | null;
  media_id: string; media_path: string; state: 'pending' | 'confirmed' | 'unknown' | 'rejected' | 'cancelled'; error: string | null; created_at: Date;
};
type Operation = { post_id: string; operation: string; started_at: Date };

const STUCK_MS = 2 * 60_000;
const monthStart = (today: string, offset: number) => {
  const date = new Date(today);
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.toISOString().slice(0, 10);
};
const url = (path: string | null | undefined) => (path && /^https?:\/\//.test(path) ? path : null);
/** Postiz stores captions as HTML; the preview shows them as plain text. */
const plain = (html: string) => html.replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();

async function Publishing({ searchParams }: { searchParams: Search }) {
  await io();
  const now = today();
  const first = monthStart(now, -6), end = monthStart(now, 14);
  const { day: asked, post, view } = await searchParams;
  const date = z.iso.date().safeParse(asked).data;
  const day = date && date >= first && date < end ? date : null;
  const access = await studioAccess();
  const open = access === 'open';

  // Leave six days plus a timezone offset on both sides of the week. More distant weeks share one cache key per month.
  const distant = day !== null && Math.abs(Date.parse(day) - Date.parse(now)) > 23 * 86_400_000;
  const [recent, other, linked, delivered, ops, connected] = await Promise.all([
    settle(posts(now)),
    distant ? settle(posts(`${day.slice(0, 7)}-15`)) : null,
    read(tx => tx<Linked[]>`
      select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url
      from videos v join tips t on t.id = v.tip_id, unnest(v.postiz_post_ids) p`),
    settle(read(tx => tx<Delivery[]>`
      select d.id, d.integration_id, d.video_id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        d.post_id, d.media_id, d.media_path, d.state, d.error, d.created_at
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
    const delivery = deliveries.get(p.id);
    const video = videos.get(p.id) ?? (delivery?.video_id ? { id: delivery.video_id, title: delivery.title ?? 'Video', preview_url: null } : null);
    return {
      id: p.id,
      groupKey: video ? `video:${video.id}` : delivery?.media_id ? `upload:${delivery.media_id}` : `post:${p.id}`,
      date: p.publishDate,
      state: p.state,
      status: POST_STATE[p.state],
      text: excerpt(p.content),
      caption: open ? plain(p.content) : '',
      error: p.error,
      url: p.releaseURL,
      released: !!(p.releaseURL || p.releaseId),
      channel: { name: p.integration.name, picture: p.integration.picture, identifier: p.integration.providerIdentifier },
      video: video ? { id: video.id, title: video.title } : null,
      preview: open ? url(video?.preview_url) ?? url(delivery?.media_path) : null,
      busy: busy.get(p.id) ?? null,
    };
  };
  if (typeof post === 'string' && post) {
    const match = recent?.data.find(p => p.id === post);
    const detail = match && item(match);
    return <Shell section="/publishing">
      <Refresh active={false} />
      <Panel title="Post details" action={<Link href="/publishing">All posts</Link>}>
        {!recent ? <Unavailable /> : !detail ? <Empty>Post no longer in the synced window.</Empty> :
          <ul className="px-5"><PostRow items={[detail]}><PostActions item={detail} open={open} /></PostRow></ul>}
      </Panel>
    </Shell>;
  }

  const items = recent?.data.map(item) ?? null;
  const synced = recent ? `Postiz synced ${ago(recent.at)}` : 'Postiz is unreachable';
  const header = <>
    {open ? <RefreshButton label={synced} /> : <span className="text-xs text-muted-foreground">{synced}</span>}
    {access !== 'disabled' && <Button className="md:hidden" nativeButton={false}
      render={<Link href={day && day > now ? `/publishing/new?day=${day}` : '/publishing/new'} />}><Plus />New post</Button>}
  </>;
  return (
    <Shell section="/publishing" header={header}>
      <Refresh active={false} />
      <Access />
      {open && <Reconcile ops={ops} deliveries={delivered} posts={recent?.data ?? []} claimed={new Set([...videos.keys(), ...deliveries.keys()])}
        names={new Map((connected?.data ?? []).map(c => [c.id, c.name]))} />}
      <Calendar day={day} first={first} end={end} now={Date.now()} items={items}
        calendar={distant ? other?.data.map(item) ?? null : items} open={open} view={view === 'failed' ? 'ERROR' : 'calendar'} />
    </Shell>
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
                  ? <>Possible matches on {name}: {matches.map((p, i) => <span key={p.id}>{i > 0 && ', '}<Link href={`/publishing?post=${encodeURIComponent(p.id)}`} className="text-primary">{POST_STATE[p.state][0]} <When value={p.publishDate} /></Link></span>)}. </>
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
