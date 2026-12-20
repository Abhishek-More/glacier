import Link from 'next/link';
import type { Video } from '../lib/data';
import { ago, clock, platform } from '../lib/format';
import { cn } from '../lib/utils';
import { Avatar } from './client';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './ui/card';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
const TONES: Record<Tone, string> = {
  neutral: 'bg-muted text-muted-foreground',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
};

export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className={cn('inline-flex h-6 w-fit items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap', TONES[tone])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <div role="progressbar" aria-valuenow={value} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${value}%` }} />
    </div>
  );
}

export function Panel({ title, action, children, className }: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Card className={cn('gap-0 overflow-hidden rounded-[13px] py-0 shadow-none', className)}>
      <CardHeader className="min-h-[62px] content-center border-b px-5 py-3 [.border-b]:pb-3">
        <CardTitle className="text-[17px] leading-6 font-[610] tracking-[-0.026em]">{title}</CardTitle>
        {action && <CardAction className="self-center text-muted-foreground [&_a]:font-medium [&_a]:text-accent">{action}</CardAction>}
      </CardHeader>
      <CardContent className="px-0">{children}</CardContent>
    </Card>
  );
}

export function Kpis({ items }: { items: { label: string; value: string; note?: string; tone?: Tone }[] }) {
  return (
    <Card className="grid grid-cols-2 gap-0 overflow-hidden rounded-[13px] py-0 shadow-none lg:grid-cols-4">
      {items.map(item => (
        <div key={item.label} className="flex min-w-0 flex-col gap-0.5 px-5 py-4 odd:border-r nth-[-n+2]:border-b lg:border-r lg:nth-[-n+2]:border-b-0 lg:last:border-r-0">
          <span className="text-[13px] text-muted-foreground">{item.label}</span>
          <span className={cn('text-[30px] leading-[42px] font-semibold tracking-[-0.045em]', item.tone && TONES[item.tone].split(' ')[1])}>{item.value}</span>
          {item.note && <span className="truncate text-xs text-muted-foreground">{item.note}</span>}
        </div>
      ))}
    </Card>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-10 text-center text-muted-foreground">{children}</p>;
}

export function Unavailable() {
  return <Empty>Postiz can't be reached right now. See <Link href="/system" className="text-accent">System health</Link>.</Empty>;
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
          <Progress value={video.progress} />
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
