import Link from 'next/link';
import type { Video } from '../lib/data';
import { ago, clock, platform } from '../lib/format';
import { cn } from '../lib/utils';
import { Avatar } from './client';
import { Badge } from './ui/badge';
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './ui/card';
import { Progress } from './ui/progress';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
const TONES: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  accent: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/10 text-warning',
  danger: 'bg-destructive/10 text-destructive',
};

export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <Badge className={TONES[tone]}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </Badge>
  );
}

export function Panel({ title, action, children, className }: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('gap-0 py-0', className)}>
      <CardHeader className="min-h-14 content-center border-b px-5 py-3 [.border-b]:pb-3">
        <CardTitle>{title}</CardTitle>
        {action && <CardAction className="self-center text-muted-foreground [&_a:not([data-slot=button])]:font-medium [&_a:not([data-slot=button])]:text-primary">{action}</CardAction>}
      </CardHeader>
      <CardContent className="px-0">{children}</CardContent>
    </Card>
  );
}

export function Kpis({ items }: { items: { label: string; value: string; note?: string; tone?: Tone }[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 *:data-[slot=card]:bg-linear-to-t *:data-[slot=card]:from-primary/5 *:data-[slot=card]:to-card *:data-[slot=card]:shadow-xs @xl/main:grid-cols-2 @5xl/main:grid-cols-4">
      {items.map(item => (
        <Card key={item.label} className="@container/card">
          <CardHeader>
            <CardDescription>{item.label}</CardDescription>
            <CardTitle className={cn('text-2xl font-semibold tabular-nums @[250px]/card:text-3xl', item.tone && TONES[item.tone].split(' ')[1])}>{item.value}</CardTitle>
          </CardHeader>
          {item.note && <CardFooter className="text-sm text-muted-foreground"><span className="line-clamp-1">{item.note}</span></CardFooter>}
        </Card>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-10 text-center text-muted-foreground">{children}</p>;
}

export function Unavailable() {
  return <Empty>Postiz can't be reached right now. See <Link href="/system" className="text-primary">System health</Link>.</Empty>;
}

export const isStalled = (v: Video) => v.status === 'generating' && Date.now() - v.updated_at.getTime() > (v.stage === 'Queued' ? 20 : 10) * 60_000;

export function videoStatus(video: Video): [string, Tone] {
  if (isStalled(video)) return ['Stalled', 'warning'];
  switch (video.status) {
    case 'generating': return [video.stage ?? 'Generating', 'accent'];
    case 'rendered': return ['Rendered', 'neutral'];
    case 'drafted': return ['Drafted', 'accent'];
    case 'scheduled': return ['Scheduled', 'success'];
    case 'published': return ['Published', 'success'];
    case 'failed': return ['Failed', 'danger'];
  }
}

export function VideoStatus({ video }: { video: Video }) {
  const [label, tone] = videoStatus(video);
  return <Status tone={tone}>{label}</Status>;
}

// When the run stopped: now while running (post-render stages included), the failure time, else the last stage.
export function runEnd(video: Video) {
  if (video.status === 'generating') return Date.now();
  if (video.status === 'failed') return video.updated_at.getTime();
  const last = video.stages.at(-1);
  return last ? Date.parse(last.at) : (video.rendered_at ?? video.updated_at).getTime();
}

export const elapsed = (video: Video) => (runEnd(video) - video.created_at.getTime()) / 1000;

export function ActiveRun({ video }: { video: Video }) {
  return (
    <Link href={`/videos/${video.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-2.5 border-b px-5 py-3.5 last:border-b-0 hover:bg-muted/50 sm:grid-cols-[minmax(0,1fr)_118px_150px_56px]">
      <div className="min-w-0">
        <p className="truncate font-[570]">{video.title ?? video.tip}</p>
        <p className="truncate text-muted-foreground">{video.niche}</p>
      </div>
      <VideoStatus video={video} />
      <div className="col-span-2 flex items-center gap-3 sm:col-span-1">
        {video.progress == null ? <span className="text-muted-foreground">Starting</span> : <>
          <Progress value={video.progress} className="flex-1" />
          <span className="w-9 shrink-0 text-right font-mono text-xs">{video.progress}%</span>
        </>}
      </div>
      <span className="hidden text-right font-mono text-muted-foreground sm:block">{clock(elapsed(video))}</span>
    </Link>
  );
}

export function VideoRow({ video }: { video: Video }) {
  return (
    <Link href={`/videos/${video.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 border-b px-5 py-3.5 last:border-b-0 hover:bg-muted/50 sm:grid-cols-[minmax(0,1fr)_118px_72px]">
      <div className="min-w-0">
        <p className="truncate font-[570]">{video.title ?? video.tip}</p>
        <p className="truncate text-muted-foreground">{video.title ? `${video.niche} · ${video.tip}` : video.niche}</p>
      </div>
      <VideoStatus video={video} />
      <span className="hidden text-right text-muted-foreground sm:block">{ago(video.created_at)}</span>
    </Link>
  );
}

export function ChannelCell({ name, picture, identifier, detail }: { name: string; picture?: string; identifier: string; detail?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar src={picture} name={name} />
      <div className="min-w-0">
        <p className="truncate font-medium">{name}</p>
        <p className="truncate text-xs text-muted-foreground">{detail ?? platform(identifier).name}</p>
      </div>
    </div>
  );
}
