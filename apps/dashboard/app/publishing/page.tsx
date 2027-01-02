import { sql } from '@glacier/database';
import { Upload } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../components/access';
import { TimerStopped, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { ViewerZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { channelLinks, savedChannels, type Brand } from '../../lib/channel-mapping';
import { postVideos, read, uploadStills } from '../../lib/data';
import { chartColor, platform } from '../../lib/format';
import { videoCounters } from '../../lib/native-analytics';
import { channels, excerpt, postsBetween, postsById, released, settle, timer, type Post } from '../../lib/posts';
import { sentDraft } from '../../lib/post-rules';
import { postsIn, waiting } from '../../lib/publishing';
import { instant, wall } from '../../lib/slots';
import { can, studioAccess } from '../../lib/studio';
import { postTags, tagUse } from '../../lib/tags';
import { viewerZone } from '../../lib/zone';
import { Board } from './board';
import { monday, NO_BRAND, shift, videoState, type BrandItem, type PostBrief, type VideoItem, type View } from './model';
import { RefreshButton } from './refresh';
import { ManageTags } from './tags/manage';

type Search = PageProps<'/publishing'>['searchParams'];

export default function Page({ searchParams }: { searchParams: Search }) {
  return <><Suspense fallback={<ShellLoading section="/publishing" flush />}><Publishing searchParams={searchParams} /></Suspense><Fresh /></>;
}

const VIEWS: Record<string, View> = { day: 'day', drafts: 'drafts', approval: 'drafts', failed: 'failed' };
const web = (path: string | null | undefined) => (path && /^https?:\/\//.test(path) ? path : null);

async function Publishing({ searchParams }: { searchParams: Search }) {
  'use cache: private';
  cacheLife('page');
  const { day: asked, post: wanted, view: seen, tag: asTag } = await searchParams;
  const [access, local, linked] = await Promise.all([studioAccess(), viewerZone(), typeof wanted === 'string' ? settle(postsById([wanted])) : null]);
  const open = access === 'open';
  const today = wall(Date.now(), local).slice(0, 10);
  // A link to one post opens the week it is in.
  const target = linked?.[0];
  const day = (target && wall(Date.parse(target.publishDate), local).slice(0, 10)) ?? z.iso.date().safeParse(asked).data ?? today;
  const view = target ? 'week' : VIEWS[String(seen)] ?? 'week';
  const first = view === 'day' ? day : monday(day);

  const [live, brands, editor, writer, tags, clock, counts, loaded] = await Promise.all([
    settle(channels()), read(async tx => [...await tx.execute<Brand & { disclosure: string }>(sql`select n.id,
      coalesce(nullif(n.brand_name, ''), n.name) as name, n.disclosure, ${savedChannels} as channels from niches n order by lower(coalesce(nullif(n.brand_name, ''), n.name))`)]),
    open ? can('editor') : false, open ? can('contributor') : false, tagUse(), settle(timer()), settle(waiting()),
    settle(view === 'drafts' ? postsIn('DRAFT') : view === 'failed' ? postsIn('ERROR')
      : postsBetween(...([first, shift(first, view === 'day' ? 1 : 7)].map(d => new Date(instant(d, '00:00', local)).toISOString()) as [string, string]))),
  ]);

  const accounts = live ?? [];
  const links = channelLinks(accounts, brands);
  const brandOf = (id: string) => links.get(id)?.brandId ?? NO_BRAND;
  // A tag that is gone counts as none.
  const tag = tags.find(t => t.id === asTag)?.id;

  const [tagged, library, counters, stills] = await Promise.all([
    tag && loaded ? postTags(loaded.map(p => p.id)) : null, loaded?.length ? postVideos(loaded.map(p => p.id)) : new Map<string, never>(),
    videoCounters(loaded?.filter(released) ?? []), uploadStills(loaded?.filter(p => !p.cover && !p.videoId).map(p => p.media) ?? []),
  ]);
  const handles = new Map(accounts.map(c => [c.id, c.profile ? `@${c.profile.replace(/^@/, '')}` : c.name]));
  // One object per channel, which React then sends once instead of with every post.
  const sent = new Map<string, PostBrief['channel']>();
  const channelOf = ({ id, name, providerIdentifier: identifier }: Post['integration']) => {
    const known = sent.get(id) ?? { id, name, handle: handles.get(id) ?? name, identifier };
    sent.set(id, known);
    return known;
  };
  const shown = loaded?.filter(p => !tag || tagged?.get(p.id)?.some(t => t.id === tag)) ?? [];
  // One card per video, brand and day: the same file can go out again another day.
  const videos: VideoItem[] = [...Map.groupBy(shown, p => `${library.get(p.id)?.id ?? p.media}|${brandOf(p.integration.id)}|${wall(Date.parse(p.publishDate), local).slice(0, 10)}`)].map(([key, posts]) => {
    const items = posts.map((p): PostBrief => ({ id: p.id, version: p.version, state: p.state, started: p.started, error: p.error, date: p.publishDate, ...(sentDraft(p) && { sentDraft: true }), channel: channelOf(p.integration) }))
      .sort((a, b) => a.channel.identifier.localeCompare(b.channel.identifier));
    const video = library.get(posts[0].id);
    const views = posts.flatMap(p => {
      const count = counters.get(p.id)?.views;
      return count == null ? [] : [{ platform: platform(p.integration.providerIdentifier).name, count }];
    }).sort((a, b) => b.count - a.count);
    return {
      key, brandId: brandOf(posts[0].integration.id), day: key.slice(-10), at: Math.min(...posts.map(p => Date.parse(p.publishDate))),
      title: video?.title || posts.find(p => p.title)?.title || excerpt(posts[0].content.replace(/#[\p{L}\p{N}_]+/gu, '')).slice(0, 80) || 'Untitled video',
      // A library video's file may be deleted by now; its row says so.
      file: open ? web(video ? video.preview_url : posts[0].media) : null, still: open ? web(posts.find(p => p.cover)?.cover?.url ?? video?.thumbnail_url ?? stills.get(posts[0].media)) : null,
      library: video?.id ?? null, state: videoState(posts), views, posts: items,
    };
  }).sort((a, b) => a.at - b.at || a.title.localeCompare(b.title));

  const known: BrandItem[] = [...brands.map((b, i) => ({ id: b.id, name: b.name, color: chartColor(i % 6 + 1), disclosure: b.disclosure })),
    { id: NO_BRAND, name: 'No brand', color: 'var(--muted-foreground)', disclosure: '' }].map(b => ({
    ...b, channels: accounts.filter(c => brandOf(c.id) === b.id).map(c => ({ identifier: platform(c.identifier).key, handle: handles.get(c.id)! })),
  }));
  // Brands without a channel or a post have nothing to show here.
  const listed = known.filter(b => b.channels.length || videos.some(v => v.brandId === b.id));

  // Someone may be waiting to see these arrive. Without the timer, nothing will.
  const sending = !clock?.stopped && loaded?.some(p => p.state === 'PUBLISHING' || (p.state === 'QUEUE' && Date.parse(p.publishDate) <= Date.now()));

  const header = <>
    {open && <RefreshButton />}
    {editor && <ManageTags tags={tags} />}
    {writer && <Button variant="outline" nativeButton={false} render={<Link href="/publishing/new" />}><Upload />Add videos</Button>}
  </>;
  return <Shell section="/publishing" header={header} flush>
    <Refresh every={sending ? 10_000 : undefined} />
    <div className="flex flex-col gap-3 border-b px-4 py-3 empty:hidden md:px-5">
      <Access />
      {clock?.stopped && <TimerStopped />}
      {view === 'drafts' && <p className="text-muted-foreground">Keep a copy. Uploaded media expires after 14 days without a draft edit. Scheduling protects it.</p>}
      {view === 'failed' && <p className="text-muted-foreground">Retry or replace failed uploads within 7 days. Glacier keeps the post text when files expire.</p>}
    </div>
    {!live || !loaded ? <Unavailable /> : <ViewerZone zone={local}><Board
      // Panels keep their place while the page refreshes, but not across weeks or views.
      key={`${view} ${first} ${target?.id ?? ''}`}
      view={view} day={day} first={first} today={today} brands={listed} videos={videos} counts={counts ?? { drafts: 0, failed: 0 }}
      tags={tags} tag={tag} openPost={target?.id}
      editor={editor} writer={writer} canRewrite={!!process.env.OPENAI_API_KEY} /></ViewerZone>}
  </Shell>;
}
