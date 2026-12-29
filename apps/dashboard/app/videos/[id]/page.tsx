import { ArrowLeft, Clock3, ExternalLink, FileText, Film, Images, LayoutGrid, MessageSquareText, Send, Video, X } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Fragment, Suspense } from 'react';
import { ChannelCell, Empty, Status, VideoStatus } from '../../../components/bits';
import { LocalTime, Refresh } from '../../../components/client';
import { Fresh, Shell, ShellLoading } from '../../../components/shell';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { video as getVideo, read, studioPage, type Script, type Visual } from '../../../lib/data';
import { can, studioAccess } from '../../../lib/studio';
import { publishableRenders } from '../../publishing/new/types';
import { clock, compact, platform } from '../../../lib/format';
import { POST_STATE, postsById, released, settle } from '../../../lib/posts';
import { videoCounters } from '../../../lib/native-analytics';

const FRAME = { section: '/videos', title: 'Video library' } as const;

export default function Page({ params }: PageProps<'/videos/[id]'>) {
  return <><Suspense fallback={<ShellLoading {...FRAME} />}><Loaded params={params} /></Suspense><Fresh /></>;
}

async function Loaded({ params }: Pick<PageProps<'/videos/[id]'>, 'params'>) {
  'use cache: private';
  cacheLife('page');
  return <Shell {...FRAME}><Detail params={params} /></Shell>;
}

const words = (s: string) => s.replaceAll('_', ' ');
const describe = (v: Visual) => [
  words(v.camera),
  v.swing !== undefined && (v.swing ? 'swing' : 'address'),
  v.face && `${v.face} face`,
  v.path && `${words(v.path)} path`,
].filter(Boolean).join(' · ');
const LABEL_TONE = { bad: 'danger', good: 'success', neutral: 'neutral' } as const;

async function Detail({ params }: { params: Promise<{ id: string }> }) {
  await studioPage();
  const { id } = await params;
  const v = await getVideo(id);
  if (!v) notFound();
  const [scheduled, [{ eligible }], access, contributor] = await Promise.all([
    v.post_ids.length ? settle(postsById(v.post_ids)) : null,
    read(tx => tx<{ eligible: boolean }[]>`select exists(select 1 from ${publishableRenders(tx)} and v.id = ${id}) as eligible`),
    studioAccess(), can('contributor'),
  ]);
  const publishable = eligible && access !== 'disabled' && contributor;
  const linked = scheduled ?? [];
  const published = linked.filter(released);
  const counters = await videoCounters(published, linked.filter(p => !released(p)).map(p => p.id));
  const title = v.title ?? v.tip;
  const watch = published.filter(p => p.releaseURL);

  return (
    <div className="mx-auto w-full max-w-6xl">
      <Refresh />
      <div className="mb-3 flex flex-wrap items-center gap-2 @max-xs/main:[&_svg]:hidden @3xl/main:mb-7">
        <Link href="/videos" className="mr-auto flex items-center gap-2 py-2 font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft size={16} aria-hidden />All videos
        </Link>
        {access === 'open' && (
          <Button variant="outline" size="lg" nativeButton={false} render={<Link href={`/settings?view=comments&override=${v.id}`} />}>
            <MessageSquareText aria-hidden />Video overrides
          </Button>
        )}
        {publishable && (
          <Button size="lg" nativeButton={false} render={<Link href={`/publishing/new?video=${v.id}`} />}>
            <Send aria-hidden />Publish
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 items-start gap-3 [overflow-wrap:anywhere] @3xl/main:grid-cols-[min(36%,43svh)_minmax(0,1fr)] @3xl/main:grid-rows-[auto_1fr] @3xl/main:gap-x-8 @3xl/main:gap-y-5 @5xl/main:gap-x-12">
        <div className="space-y-1.5 @3xl/main:space-y-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground @3xl/main:gap-x-3">
            {published.length ? <Status tone="success">Published</Status> : <VideoStatus video={v} />}
            <span className="font-medium text-foreground">{v.niche}</span>
            <span aria-hidden className="h-3 border-l" />
            <LocalTime value={v.created_at} />
            {v.duration_seconds != null && <span className="flex items-center gap-1 tabular-nums">
              <Clock3 size={14} aria-hidden />{clock(v.duration_seconds)}
            </span>}
          </div>
          <h2 className="text-[21px] leading-tight font-semibold tracking-tight text-balance @3xl/main:text-2xl @4xl/main:text-3xl">{title}</h2>
          {title !== v.tip && <p className="text-[13px] leading-4.5 text-muted-foreground @3xl/main:text-sm @3xl/main:leading-relaxed">{v.tip}</p>}
        </div>

        <div className="mx-auto w-full overflow-hidden rounded-xl shadow-lg ring-1 ring-black/5 @max-3xl/main:has-[video,img]:max-w-[clamp(160px,24.5svh,285px)] @3xl/main:sticky @3xl/main:top-6 @3xl/main:col-start-1 @3xl/main:row-span-2 @3xl/main:row-start-1 @3xl/main:rounded-2xl">
          {v.preview_url
            ? <video src={v.preview_url} aria-label={title} controls playsInline preload="metadata" className="aspect-[9/16] w-full bg-black object-contain" />
            : v.thumbnail_url ? <img src={v.thumbnail_url} alt={`Thumbnail of ${title}`} className="aspect-[9/16] w-full bg-black object-contain" />
            : <div className="flex flex-col items-center justify-center gap-4 bg-linear-to-br from-slate-800 to-slate-950 px-6 py-10 text-center text-slate-300 @3xl/main:aspect-[9/16]">
                <Film size={28} strokeWidth={1.5} aria-hidden />
                <p>No preview</p>
              </div>}
        </div>

        <div className="min-w-0 space-y-4 @3xl/main:space-y-5">
        {v.thumbnail_url && !v.kept && <p role="note" className="rounded-xl border px-3.5 py-3 text-[13px] leading-relaxed text-muted-foreground @3xl/main:px-5">
          {v.preview_url
            ? 'Glacier deletes this video 2 days after it’s posted, to save storage. The thumbnail, script and details stay, but you won’t be able to play it here.'
            : <>
              <strong className="font-semibold text-foreground">This video was deleted.</strong> Glacier deletes videos 2 days after they’re posted, to save storage, so you can’t play it here.
              {watch.length > 0 && <> You can still watch it on {watch.map((post, i) => <Fragment key={post.id}>{i > 0 && ' or '}
                <a href={post.releaseURL!} target="_blank" rel="noreferrer" className="font-medium text-primary hover:underline">{platform(post.integration.providerIdentifier).name}</a></Fragment>)}.</>}
            </>}
        </p>}
        <Tabs defaultValue={v.script ? 'overview' : 'posts'} className="min-w-0 gap-3 @3xl/main:gap-5">
          <TabsList variant="line" aria-label="Video details" className="w-full justify-start gap-4 border-b px-0 group-data-horizontal/tabs:h-11 *:flex-none *:px-0 *:after:bg-primary *:data-active:text-primary @max-xs/main:[&_svg]:hidden @lg/main:gap-7">
            {v.script && <TabsTrigger value="overview"><LayoutGrid size={16} aria-hidden />Overview</TabsTrigger>}
            <TabsTrigger value="posts">
              <Images size={16} aria-hidden />Posts
              <span className="rounded-md bg-muted px-1.5 text-xs tabular-nums">{v.post_ids.length}</span>
            </TabsTrigger>
          </TabsList>

          {v.script && <TabsContent value="overview"><ScriptOverview script={v.script} /></TabsContent>}

          <TabsContent value="posts" className="space-y-3">
            {!v.post_ids.length ? <Empty>No posts.</Empty>
              : !scheduled ? <Empty>Posts can't be loaded right now.</Empty>
              : !linked.length ? <Empty>These posts were deleted.</Empty>
              : linked.map(post => {
                const counter = counters.get(post.id);
                const live = released(post) || !!counter;
                const [label, tone] = POST_STATE[live && post.state !== 'ERROR' ? 'PUBLISHED' : post.state];
                return (
                  <div key={post.id} className="rounded-xl border p-4">
                    <div className="flex items-center justify-between gap-3">
                      <ChannelCell name={post.integration.name} picture={post.integration.picture} identifier={post.integration.providerIdentifier} />
                      <Status tone={tone}>{label}</Status>
                    </div>
                    {post.error && <p className="mt-3 text-destructive">{post.error}</p>}
                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-3 text-[13px] text-muted-foreground">
                      {live && ([
                        ['view', counter?.views],
                        ['like', counter?.likes],
                        ['comment', counter?.comments],
                      ] as const).map(([label, amount]) => (
                        <span key={label}><strong className="font-semibold text-foreground">{compact(amount)}</strong> {label}{amount === 1 ? '' : 's'}</span>
                      ))}
                      {post.releaseURL && <a href={post.releaseURL} target="_blank" rel="noreferrer" className="ml-auto flex items-center gap-1 font-medium text-primary hover:underline">
                        View post<ExternalLink size={13} aria-hidden />
                      </a>}
                    </div>
                  </div>
                );
              })}
          </TabsContent>
        </Tabs>
        </div>
      </div>
    </div>
  );
}

function ScriptOverview({ script }: { script: Script }) {
  const hook = (
    <div>
      <h3 className="text-xs font-semibold tracking-wider text-primary uppercase">Hook</h3>
      <p className="mt-1 text-lg leading-6 font-medium tracking-tight">{script.hook}</p>
    </div>
  );
  const caption = (
    <section className="rounded-xl bg-muted/70 p-5">
      <h3 className="font-semibold">Caption</h3>
      <p className="mt-2 leading-relaxed whitespace-pre-line">{script.caption}</p>
    </section>
  );

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-xl bg-tint/50 px-3.5 py-3 @max-3xl/main:[&_p]:text-base @3xl/main:px-5 @3xl/main:py-4.5">
        {hook}
        <Dialog>
          <DialogTrigger render={<Button variant="outline" size="lg" className="border-primary/20 text-primary" />}>
            <FileText aria-hidden />View script
          </DialogTrigger>
          <DialogContent
            showCloseButton={false}
            overlayClassName="bg-slate-900/45 supports-backdrop-filter:backdrop-blur-none"
            className="flex max-h-[calc(100dvh-62px)] flex-col gap-0 overflow-hidden p-0 shadow-2xl max-sm:top-auto max-sm:bottom-0 max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-t-3xl max-sm:rounded-b-none sm:max-h-[min(764px,calc(100dvh-3rem))] sm:max-w-[min(736px,calc(100vw-2rem))] sm:rounded-[20px]"
          >
            <div className="flex shrink-0 items-center gap-2.5 border-b px-4.5 py-4 sm:px-7 sm:py-5">
              <DialogTitle className="text-xl font-semibold tracking-tight sm:text-[22px]">Video script</DialogTitle>
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{script.beats.length} beats</span>
              <DialogClose render={<Button aria-label="Close script" variant="secondary" size="icon" className="ml-auto rounded-full" />}>
                <X aria-hidden />
              </DialogClose>
            </div>
            <div className="space-y-6 overflow-y-auto overscroll-y-none p-4.5 [overflow-wrap:anywhere] sm:px-7 sm:py-6" tabIndex={0} role="region" aria-label="Script content">
              <div className="rounded-xl bg-tint/50 px-5 py-4">{hook}</div>
              <section>
                <h3 className="font-semibold">Narration</h3>
                <ol className="divide-y">
                  {script.beats.map((beat, i) => (
                    <li key={i} className="flex gap-3 py-4 last:pb-0">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-muted font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                      <div className="space-y-2">
                        <p className="text-[15px] leading-6">{beat.narration}</p>
                        {beat.shotHint && <p className="text-[13px] text-muted-foreground"><span className="font-medium">Shot hint:</span> {beat.shotHint}</p>}
                        {beat.visual && <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <Video size={14} aria-hidden />{describe(beat.visual)}
                          {beat.visual.label && <Status tone={LABEL_TONE[beat.visual.label.tone]}>{beat.visual.label.text}</Status>}
                        </div>}
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
              {caption}
            </div>
          </DialogContent>
        </Dialog>
      </div>
      <div className="mt-5 hidden @3xl/main:block [&_p]:line-clamp-5">{caption}</div>
    </>
  );
}
