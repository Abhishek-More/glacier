import { ChevronLeft, ExternalLink, Send } from 'lucide-react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChannelCell, Empty, Panel, Status, VideoStatus, elapsed, runEnd } from '../../../components/bits';
import { LocalTime, Refresh } from '../../../components/client';
import { Shell } from '../../../components/shell';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { video as getVideo, read, type Visual } from '../../../lib/data';
import { studioAccess } from '../../../lib/studio';
import { publishableRenders } from '../../publishing/new/types';
import { clock, compact, today } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { postResults } from '../../../lib/insights';
import { find, LIKES, POST_STATE, posts, settle, value, VIEWS } from '../../../lib/postiz';
import { videoCounters } from '../../../lib/native-analytics';

export default function Page({ params }: PageProps<'/videos/[id]'>) {
  return <Shell title="Video library" section="/videos"><Detail params={params} /></Shell>;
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
  const { id } = await params;
  const v = await getVideo(id);
  if (!v) notFound();
  const [scheduled, [{ eligible }], access] = await Promise.all([
    v.postiz_post_ids.length ? settle(posts(today())) : null,
    read(tx => tx<{ eligible: boolean }[]>`select exists(select 1 from ${publishableRenders(tx)} and v.id = ${id}) as eligible`),
    studioAccess(),
  ]);
  const publishable = eligible && access !== 'disabled';
  const linked = scheduled?.data.filter(p => v.postiz_post_ids.includes(p.id)) ?? [];
  const published = linked.filter(p => p.state === 'PUBLISHED');
  const [metrics, counters] = await Promise.all([postResults(published, Date.now()), videoCounters(published)]);
  const end = runEnd(v);

  return (
    <>
      <Refresh active={v.status === 'generating'} />
      <div className="flex flex-col gap-1.5">
        <Link href="/videos" className="flex w-fit items-center gap-1 text-muted-foreground hover:text-foreground">
          <ChevronLeft size={16} aria-hidden />All videos
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold tracking-[-0.03em]">{v.title ?? v.tip}</h2>
          <VideoStatus video={v} />
          {access === 'open' && (
            <Button variant="outline" className="ml-auto" nativeButton={false} render={<Link href={`/comments?view=banks&edit=${v.id}`} />}>Reply bank</Button>
          )}
          {publishable && (
            <Button className={cn(access !== 'open' && 'ml-auto')} nativeButton={false} render={<Link href={`/publishing/new?video=${v.id}`} />}>
              <Send aria-hidden />Publish
            </Button>
          )}
        </div>
        <p className="text-muted-foreground">{v.title ? `${v.niche} · ${v.tip}` : v.niche}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <div className="mx-auto aspect-[9/16] w-full max-w-[340px] overflow-hidden rounded-[13px] bg-[#0E1013]">
            {v.preview_url
              ? <video src={v.preview_url} controls playsInline preload="metadata" className="size-full object-contain" />
              : <span className="flex size-full items-center justify-center p-6 text-center text-white/60">
                  {v.status === 'failed' ? 'No preview. The run failed before uploading to Postiz'
                    : v.stage === 'Queued' ? 'Waiting for the Mac mini'
                    : v.status === 'rendered' ? 'Rendered on the Mac mini. No upload or publishing requested.'
                    : v.status === 'generating' && !v.rendered_at ? 'Rendering on the Mac mini'
                    : 'The preview appears once the video is uploaded to Postiz'}
                </span>}
          </div>
          <Card><CardContent className="px-5"><dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5">
            <dt className="text-muted-foreground">Run</dt><dd className="truncate font-mono text-xs leading-5">{v.id}</dd>
            <dt className="text-muted-foreground">Length</dt><dd>{v.duration_seconds == null ? '–' : clock(v.duration_seconds)}</dd>
            <dt className="text-muted-foreground">Started</dt><dd><LocalTime value={v.created_at} /></dd>
            <dt className="text-muted-foreground">Rendered</dt><dd>{v.rendered_at ? <LocalTime value={v.rendered_at} /> : '–'}</dd>
            <dt className="text-muted-foreground">Total time</dt><dd className="font-mono">{clock(elapsed(v))}</dd>
          </dl></CardContent></Card>
        </div>

        <div className="flex min-w-0 flex-col gap-5">
          {v.error && (
            <Alert variant="destructive">
              <AlertTitle>Failed{v.stage ? ` during ${v.stage}` : ''}</AlertTitle>
              <AlertDescription><pre className="font-mono text-xs leading-5 whitespace-pre-wrap">{v.error}</pre></AlertDescription>
            </Alert>
          )}

          <Panel title="Run timeline">
            {v.stages.length ? <ol>
              {v.stages.map((stage, i) => {
                const next = v.stages[i + 1];
                const current = !next && v.status === 'generating';
                const failed = !next && v.status === 'failed';
                const seconds = ((next ? Date.parse(next.at) : end) - Date.parse(stage.at)) / 1000;
                return (
                  <li key={stage.name + stage.at} className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b px-5 py-3 last:border-b-0">
                    <span aria-hidden className={cn('size-2.5 rounded-full', failed ? 'bg-destructive' : current ? 'animate-pulse bg-primary' : 'bg-success')} />
                    <span>
                      <span className="block font-medium">{stage.name}{failed && ' (failed)'}</span>
                      <span className="block text-xs text-muted-foreground"><LocalTime value={stage.at} /></span>
                    </span>
                    <span className="font-mono text-muted-foreground">{next || current || failed ? clock(seconds) : ''}</span>
                    {current && v.progress != null && v.progress < 100 && <span className="col-start-2 col-end-4 flex items-center gap-3">
                      <Progress value={v.progress} className="flex-1" /><span className="font-mono text-xs">{v.progress}%</span>
                    </span>}
                  </li>
                );
              })}
            </ol> : <Empty>No stage history. This run predates stage tracking.</Empty>}
          </Panel>

          <Panel title="Posts" action={v.postiz_post_ids.length ? `${v.postiz_post_ids.length} in Postiz` : undefined}>
            {!v.postiz_post_ids.length ? <Empty>No Postiz posts. Studio runs stop after video generation and quality checks.</Empty>
              : !scheduled ? <Empty>Postiz can't be reached right now.</Empty>
              : !linked.length ? <Empty>These posts are outside the 30-day window Postiz is queried for.</Empty>
              : linked.map(post => {
                const [label, tone] = POST_STATE[post.state];
                const counter = counters.get(post.id);
                const stats = metrics.get(post.id);
                return (
                  <div key={post.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 border-b px-5 py-3.5 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_110px_90px_90px]">
                    <ChannelCell name={post.integration.name} picture={post.integration.picture} identifier={post.integration.providerIdentifier} />
                    <Status tone={tone}>{label}</Status>
                    <span className="text-muted-foreground">{compact(counter ? counter.views : value(find(stats, VIEWS)))} views</span>
                    <span className="text-muted-foreground">{compact(counter ? counter.likes : value(find(stats, LIKES)))} likes</span>
                    {post.error && <p className="col-span-full text-destructive">{post.error}</p>}
                    {post.releaseURL && <a href={post.releaseURL} target="_blank" rel="noreferrer" className="col-span-full flex w-fit items-center gap-1 text-primary">
                      View post<ExternalLink size={13} aria-hidden />
                    </a>}
                  </div>
                );
              })}
          </Panel>

          {v.script && (
            <Panel title="Script" action={`${v.script.beats.length} beats`}>
              <div className="border-b px-5 py-4">
                <p className="text-[11px] font-semibold tracking-[0.085em] text-muted-foreground uppercase">Hook</p>
                <p className="mt-1 text-base font-[570]">{v.script.hook}</p>
              </div>
              <ol>
                {v.script.beats.map((beat, i) => (
                  <li key={i} className="grid grid-cols-[28px_minmax(0,1fr)] gap-3 border-b px-5 py-3.5">
                    <span className="font-mono text-muted-foreground">{String(i + 1).padStart(2, '0')}</span>
                    <div className="flex flex-col gap-2">
                      <p className="leading-[22px]">{beat.narration}</p>
                      {beat.shotHint && <p className="text-[13px] text-muted-foreground"><span className="font-semibold">Shot hint:</span> {beat.shotHint}</p>}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                        {describe(beat.visual)}
                        {beat.visual.label && <Status tone={LABEL_TONE[beat.visual.label.tone]}>{beat.visual.label.text}</Status>}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
              <div className="px-5 py-4">
                <p className="text-[11px] font-semibold tracking-[0.085em] text-muted-foreground uppercase">Caption</p>
                <p className="mt-1 whitespace-pre-line">{v.script.caption}</p>
              </div>
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
