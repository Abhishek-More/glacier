import { Plus } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../components/access';
import { Empty, Panel, TimerStopped, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { PostRow, type Item } from '../../components/posts';
import { Shell } from '../../components/shell';
import { Button } from '@/components/ui/button';
import { read } from '../../lib/data';
import { today } from '../../lib/format';
import { excerpt, POST_STATE, posts, settle, timer, type Post } from '../../lib/posts';
import { isDemo } from '../../lib/session';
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
const monthStart = (today: string, offset: number) => {
  const date = new Date(today);
  date.setUTCMonth(date.getUTCMonth() + offset, 1);
  return date.toISOString().slice(0, 10);
};
const url = (path: string | null | undefined) => (path && /^https?:\/\//.test(path) ? path : null);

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
  const [recent, other, linked, media, clock] = await Promise.all([
    settle(posts(now)),
    distant ? settle(posts(`${day.slice(0, 7)}-15`)) : null,
    read(tx => tx<Linked[]>`
      select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url
      from videos v join tips t on t.id = v.tip_id, unnest(v.postiz_post_ids) p`),
    // Uploaded files belong to no video, so their posts are grouped by the file itself.
    open && !await isDemo() ? read(tx => tx<{ id: string; url: string }[]>`select id, media_url as url from posts where video_id is null`) : [],
    settle(timer()),
  ]);

  const videos = new Map(linked.map(v => [v.post, v]));
  const uploads = new Map(media.map(m => [m.id, m.url]));
  const item = (p: Post): Item => {
    const video = videos.get(p.id);
    const upload = uploads.get(p.id);
    return {
      id: p.id,
      groupKey: video ? `video:${video.id}` : upload ? `upload:${upload}` : `post:${p.id}`,
      date: p.publishDate,
      state: p.state,
      status: POST_STATE[p.state],
      text: excerpt(p.content),
      caption: open ? p.content : '',
      error: p.error,
      url: p.releaseURL,
      started: p.started,
      channel: { name: p.integration.name, picture: p.integration.picture, identifier: p.integration.providerIdentifier },
      video: video ? { id: video.id, title: video.title } : null,
      preview: open ? url(video?.preview_url) ?? url(upload) : null,
    };
  };
  if (typeof post === 'string' && post) {
    const match = recent?.find(p => p.id === post);
    const detail = match && item(match);
    return <Shell section="/publishing">
      <Refresh active={false} />
      <Panel title="Post details" action={<Link href="/publishing">All posts</Link>}>
        {!recent ? <Unavailable /> : !detail ? <Empty>This post is gone, or more than 30 days away.</Empty> :
          <ul className="px-5"><PostRow items={[detail]}><PostActions item={detail} open={open} /></PostRow></ul>}
      </Panel>
    </Shell>;
  }

  const items = recent?.map(item) ?? null;
  const header = <>
    {open && <RefreshButton />}
    {access !== 'disabled' && <Button className="md:hidden" nativeButton={false}
      render={<Link href={day && day > now ? `/publishing/new?day=${day}` : '/publishing/new'} />}><Plus />New post</Button>}
  </>;
  return (
    <Shell section="/publishing" header={header}>
      <Refresh active={false} />
      <Access />
      {clock?.stopped && <TimerStopped />}
      <Calendar day={day} first={first} end={end} now={Date.now()} items={items}
        calendar={distant ? other?.map(item) ?? null : items} open={open} view={view === 'failed' ? 'ERROR' : 'calendar'} />
    </Shell>
  );
}
