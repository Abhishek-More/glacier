import { Plus, X } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../components/access';
import { Empty, Panel, TimerStopped, Unavailable } from '../../components/bits';
import { Jump, Refresh } from '../../components/client';
import { PostRow, type Item } from '../../components/posts';
import { Shell, ShellLoading } from '../../components/shell';
import { Button } from '@/components/ui/button';
import { channelLinks, savedChannels, type Brand } from '../../lib/channel-mapping';
import { read } from '../../lib/data';
import { platform, today } from '../../lib/format';
import { matches, type Filters } from '../../lib/post-rules';
import { channels, excerpt, posts, postStatus, settle, timer, type Post } from '../../lib/posts';
import { can, studioAccess } from '../../lib/studio';
import { postTags, tagUse } from '../../lib/tags';
import { Calendar } from './calendar';
import { PostActions, RefreshButton, StudioProvider } from './controls';
import { ManageTags } from './tags/manage';

type Search = PageProps<'/publishing'>['searchParams'];

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<ShellLoading section="/publishing" />}>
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
  const { day: asked, post, view, ...raw } = await searchParams;
  const date = z.iso.date().safeParse(asked).data;
  const day = date && date >= first && date < end ? date : null;
  const access = await studioAccess();
  const open = access === 'open';
  const [editor, writer] = open ? await Promise.all([can('editor'), can('contributor')]) : [false, false];

  // Leave six days plus a timezone offset on both sides of the week. More distant weeks share one cache key per month.
  const distant = day !== null && Math.abs(Date.parse(day) - Date.parse(now)) > 23 * 86_400_000;
  const [recent, other, linked, brands, live, tags, clock] = await Promise.all([
    settle(posts(now)),
    distant ? settle(posts(`${day.slice(0, 7)}-15`)) : null,
    read(tx => tx<Linked[]>`
      select p as post, v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, v.preview_url
      from videos v join tips t on t.id = v.tip_id, unnest(v.post_ids) p`),
    read(async tx => [...await tx<Brand[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, ${savedChannels(tx)} as channels from niches n order by 2`]),
    channels(),
    tagUse(),
    settle(timer()),
  ]);
  const loaded = [...new Map([...recent ?? [], ...other ?? []].map(p => [p.id, p])).values()];
  const tagged = await postTags(loaded.map(p => p.id));

  const videos = new Map(linked.map(v => [v.post, v]));
  const item = (p: Post): Item => {
    const video = videos.get(p.id);
    return {
      id: p.id,
      // Uploaded files belong to no video, so their posts are grouped by the file itself.
      groupKey: video ? `video:${video.id}` : `upload:${p.media}`,
      date: p.publishDate,
      state: p.state,
      status: postStatus(p),
      text: excerpt(p.content),
      caption: open ? p.content : '',
      error: p.error,
      url: p.releaseURL,
      started: p.started,
      version: p.version,
      title: p.title,
      visibility: p.visibility,
      madeWithAi: p.madeWithAi,
      cover: p.cover,
      needsApproval: p.needsApproval,
      author: p.author,
      mine: p.mine,
      tags: tagged.get(p.id) ?? [],
      channel: { id: p.integration.id, name: p.integration.name, picture: p.integration.picture, identifier: p.integration.providerIdentifier },
      video: video ? { id: video.id, title: video.title } : null,
      // A library video's file may be deleted by now; its row says so.
      preview: open ? url(video ? video.preview_url : p.media) : null,
    };
  };
  const all = new Map(loaded.map(p => [p.id, item(p)]));
  const studio = { items: [...all.values()], tags, editor, writer };
  if (typeof post === 'string' && post) {
    const detail = all.get(post);
    return <Shell section="/publishing">
      <Refresh />
      <Panel title="Post details" action={<Link href="/publishing">All posts</Link>}>
        {!recent ? <Unavailable /> : !detail ? <Empty>This post is gone, or more than 30 days away.</Empty> :
          <StudioProvider value={studio}><ul className="px-5"><PostRow items={[detail]}><PostActions item={detail} /></PostRow></ul></StudioProvider>}
      </Panel>
    </Shell>;
  }

  // A filter for something that is gone counts as none.
  const links = channelLinks(live, brands);
  const brand = brands.find(b => b.id === raw.brand);
  const accounts = brand ? live.filter(c => links.get(c.id)?.brandId === brand.id) : live;
  const picked: Filters = { tag: tags.find(t => t.id === raw.tag)?.id, brand: brand?.id, channel: accounts.find(c => c.id === raw.channel)?.id };
  const query = (change: Filters) => new URLSearchParams(Object.entries({ ...picked, ...change }).filter((e): e is [string, string] => !!e[1])).toString();
  const filters = query({});
  const href = (change: Filters) => {
    const params = [day && `day=${day}`, query(change)].filter(Boolean).join('&');
    return params ? `/publishing?${params}` : '/publishing';
  };
  const shown = (list: Post[] | null) => list?.map(p => all.get(p.id)!).filter(p => matches(p, picked, links.get(p.channel.id)?.brandId)) ?? null;
  const items = shown(recent);
  const header = <>
    {open && <RefreshButton />}
    {editor && <ManageTags tags={tags} />}
    {writer && <Button className="md:hidden" nativeButton={false}
      render={<Link href={day && day > now ? `/publishing/new?day=${day}` : '/publishing/new'} />}><Plus />New post</Button>}
  </>;
  return (
    <Shell section="/publishing" header={header}>
      <Refresh />
      <Access />
      {clock?.stopped && <TimerStopped />}
      {(filters || tags.length > 0 || live.length > 1) && <div role="group" aria-label="Filter posts" className="flex flex-wrap items-center gap-2 xl:px-4">
        {(brand || brands.length > 1) && <Jump label="Filter by brand" value={brand?.id ?? ''} options={[
          { value: '', label: 'All brands', href: href({ brand: undefined, channel: undefined }) },
          ...brands.map(b => ({ value: b.id, label: b.name, href: href({ brand: b.id, channel: undefined }) })),
        ]} />}
        {live.length > 1 && <Jump label="Filter by channel" value={picked.channel ?? ''} options={[
          { value: '', label: 'All channels', href: href({ channel: undefined }) },
          ...accounts.map(c => ({ value: c.id, label: `${c.name} · ${platform(c.identifier).name}`, href: href({ channel: c.id }) })),
        ]} />}
        {tags.length > 0 && <Jump label="Filter by tag" value={picked.tag ?? ''} options={[
          { value: '', label: 'All tags', href: href({ tag: undefined }) },
          ...tags.map(t => ({ value: t.id, label: t.name, href: href({ tag: t.id }) })),
        ]} />}
        {filters && <Button variant="ghost" nativeButton={false}
          render={<Link href={href({ tag: undefined, brand: undefined, channel: undefined })} scroll={false} />}><X />Clear filters</Button>}
      </div>}
      <StudioProvider value={studio}>
        <Calendar day={day} first={first} end={end} now={Date.now()} items={items} calendar={distant ? shown(other) : items}
          writer={writer} filters={filters} view={view === 'failed' ? 'ERROR' : view === 'approval' ? 'DRAFT' : 'calendar'} />
      </StudioProvider>
    </Shell>
  );
}
