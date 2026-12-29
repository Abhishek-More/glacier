import { Upload } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../components/access';
import { TimerStopped, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell, ShellLoading } from '../../components/shell';
import { Button } from '@/components/ui/button';
import { channelLinks, savedChannels, type Brand } from '../../lib/channel-mapping';
import { postVideos, read } from '../../lib/data';
import { platform } from '../../lib/format';
import { videoCounters } from '../../lib/native-analytics';
import { matches } from '../../lib/post-rules';
import { channels, excerpt, postsBetween, postsById, postStatus, released, settle, timer, type Post } from '../../lib/posts';
import { marksBetween, postsIn, waiting } from '../../lib/publishing';
import { instant, wall } from '../../lib/slots';
import { can, studioAccess } from '../../lib/studio';
import { postTags, tagUse } from '../../lib/tags';
import { zone } from '../../lib/zone';
import { Board, type Month } from './board';
import { monday, NO_BRAND, shift, videoState, type BrandItem, type PostItem, type VideoItem, type View } from './model';
import { RefreshButton } from './refresh';
import { ManageTags } from './tags/manage';

type Search = PageProps<'/publishing'>['searchParams'];

export default function Page({ searchParams }: { searchParams: Search }) {
  return <Suspense fallback={<ShellLoading section="/publishing" />}>
    <Publishing searchParams={searchParams} />
  </Suspense>;
}

const VIEWS: Record<string, View> = { day: 'day', month: 'month', drafts: 'drafts', approval: 'drafts', failed: 'failed' };
const web = (path: string | null | undefined) => (path && /^https?:\/\//.test(path) ? path : null);

async function Publishing({ searchParams }: { searchParams: Search }) {
  await io();
  const { day: asked, post: wanted, view: seen, sort, brand: brandId, channel, tag } = await searchParams;
  const [access, local, linked] = await Promise.all([studioAccess(), zone(), typeof wanted === 'string' ? settle(postsById([wanted])) : null]);
  const open = access === 'open';
  const today = wall(Date.now(), local).slice(0, 10);
  // A link to one post opens the week it is in.
  const target = linked?.[0];
  const day = (target && wall(Date.parse(target.publishDate), local).slice(0, 10)) ?? z.iso.date().safeParse(asked).data ?? today;
  const view = target ? 'week' : VIEWS[String(seen)] ?? 'week';
  const first = view === 'day' ? day : view === 'month' ? monday(`${day.slice(0, 7)}-01`) : monday(day);
  const month = view === 'month';

  const [editor, writer, live, brands, tags, clock, counts, loaded, marks] = await Promise.all([
    open ? can('editor') : false, open ? can('contributor') : false, settle(channels()),
    read(async tx => [...await tx<(Brand & { disclosure: string })[]>`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.disclosure,
      ${savedChannels(tx)} as channels from niches n order by lower(coalesce(nullif(n.brand_name, ''), n.name))`]),
    tagUse(), settle(timer()), settle(waiting()),
    month ? [] : settle(view === 'drafts' ? postsIn('DRAFT') : view === 'failed' ? postsIn('ERROR')
      : postsBetween(...([first, shift(first, view === 'day' ? 1 : 7)].map(d => new Date(instant(d, '00:00', local)).toISOString()) as [string, string]))),
    month ? settle(marksBetween(first, shift(first, 42), local)) : [],
  ]);

  const accounts = live ?? [];
  const links = channelLinks(accounts, brands);
  const brandOf = (account: string) => links.get(account)?.brandId ?? NO_BRAND;
  // A filter for something that is gone counts as none.
  const picked = { channel: accounts.find(c => c.id === channel)?.id, tag: tags.find(t => t.id === tag)?.id };
  const only = brands.find(b => b.id === brandId)?.id;

  const [tagged, library, counters] = await Promise.all([
    postTags(loaded?.map(p => p.id) ?? []), loaded?.length ? postVideos(loaded.map(p => p.id)) : new Map<string, never>(),
    videoCounters(loaded?.filter(released) ?? []),
  ]);
  const handles = new Map(accounts.map(c => [c.id, c.profile ? `@${c.profile.replace(/^@/, '')}` : c.name]));
  const item = (p: Post): PostItem => ({
    id: p.id, version: p.version, state: p.state, started: p.started, error: p.error, title: p.title, visibility: p.visibility, madeWithAi: p.madeWithAi,
    options: p.options, firstComment: p.firstComment, cover: p.cover, needsApproval: p.needsApproval, author: p.author, mine: p.mine,
    date: p.publishDate, status: postStatus(p), caption: open ? p.content : '', url: p.releaseURL, views: counters.get(p.id)?.views ?? null, tags: tagged.get(p.id) ?? [],
    channel: { id: p.integration.id, name: p.integration.name, handle: handles.get(p.integration.id) ?? p.integration.name, identifier: p.integration.providerIdentifier },
  });
  const shown = loaded?.filter(p => matches({ tags: tagged.get(p.id) ?? [], channel: { id: p.integration.id } }, picked, undefined)) ?? [];
  // One card per video, brand and day: the same file can go out again another day.
  const videos: VideoItem[] = [...Map.groupBy(shown, p => `${library.get(p.id)?.id ?? p.media}|${brandOf(p.integration.id)}|${wall(Date.parse(p.publishDate), local).slice(0, 10)}`)].map(([key, posts]) => {
    const items = posts.map(item).sort((a, b) => a.channel.identifier.localeCompare(b.channel.identifier));
    const video = library.get(posts[0].id);
    const views = items.filter(p => p.views !== null);
    return {
      key, brandId: brandOf(posts[0].integration.id), day: key.slice(-10), at: Math.min(...posts.map(p => Date.parse(p.publishDate))),
      title: video?.title || items.find(p => p.title)?.title || excerpt(posts[0].content.replace(/#[\p{L}\p{N}_]+/gu, '')).slice(0, 80) || 'Untitled video',
      // A library video's file may be deleted by now; its row says so.
      file: open ? web(video ? video.preview_url : posts[0].media) : null, still: open ? web(posts.find(p => p.cover)?.cover?.url ?? video?.thumbnail_url) : null,
      library: video?.id ?? null, state: videoState(items), views: views.length ? views.reduce((sum, p) => sum + p.views!, 0) : null, posts: items,
    };
  }).sort((a, b) => a.at - b.at || a.title.localeCompare(b.title));

  const known: BrandItem[] = [...brands.map((b, i) => ({ id: b.id, name: b.name, color: `var(--chart-${i % 6 + 1})`, disclosure: b.disclosure })),
    { id: NO_BRAND, name: 'No brand', color: 'var(--muted-foreground)', disclosure: '' }].map(b => ({
    ...b, channels: accounts.filter(c => brandOf(c.id) === b.id && (!picked.channel || c.id === picked.channel)).map(c => ({ identifier: platform(c.identifier).key, handle: handles.get(c.id)! })),
  }));
  // Brands without a channel or a post have nothing to show here.
  const listed = known.filter(b => b.channels.length || videos.some(v => v.brandId === b.id));

  const byDay = Map.groupBy(marks?.filter(m => (!picked.channel || m.account === picked.channel) && (!only || brandOf(m.account) === only)) ?? [], m => wall(m.at, local).slice(0, 10));
  const cells: Month = month ? Object.fromEntries([...byDay].map(([d, list]) => [d, {
    videos: new Set(list.map(m => `${m.video}|${brandOf(m.account)}`)).size, failed: list.some(m => m.state === 'ERROR'),
  }])) : {};

  const header = <>
    {open && <RefreshButton />}
    {editor && <ManageTags tags={tags} />}
    {writer && <Button variant="outline" nativeButton={false} render={<Link href="/publishing/add" />}><Upload />Add videos</Button>}
  </>;
  return <Shell section="/publishing" header={header}>
    <Refresh />
    <Access />
    {clock?.stopped && <TimerStopped />}
    {!live || !loaded || !marks ? <Unavailable /> : <Board
      // Panels keep their place while the page refreshes, but not across weeks or views.
      key={`${view} ${first} ${only ?? ''} ${target?.id ?? ''}`}
      view={view} day={day} first={first} today={today} brands={listed} videos={videos} month={cells} counts={counts ?? { drafts: 0, failed: 0 }}
      tags={tags} accounts={accounts.map(c => ({ id: c.id, label: `${c.name}, ${platform(c.identifier).name}` }))}
      picked={{ ...picked, brand: only, sort: sort === 'name' ? 'name' : undefined }} openPost={target?.id}
      editor={editor} writer={writer} canRewrite={!!process.env.OPENAI_API_KEY} />}
  </Shell>;
}
