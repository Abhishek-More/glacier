import { CircleAlert } from 'lucide-react';
import Link from 'next/link';
import type { Video } from '../lib/data';
import { platform } from '../lib/format';
import { cn } from '../lib/utils';
import { Avatar } from './client';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

/** Plain text. Only problems get an icon and a color. */
export function Status({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  if (tone !== 'warning' && tone !== 'danger') return <span className="whitespace-nowrap text-muted-foreground">{children}</span>;
  return (
    <span className={cn('inline-flex items-center gap-1.5 font-medium whitespace-nowrap', tone === 'warning' ? 'text-warning' : 'text-destructive')}>
      <CircleAlert className="size-3.5 shrink-0" aria-hidden />
      {children}
    </span>
  );
}

/** A small picture of a video: the thumbnail of one whose file was deleted, or a frame of the file. */
export const Still = ({ src }: { src: string }) => src.endsWith('.jpg') ? <img src={src} alt="" className="size-full object-cover" />
  : <video src={`${src}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" />;

export function Panel({ title, action, children, className }: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('overflow-hidden rounded-lg border bg-card', className)}>
      <div className="flex min-h-11 items-center justify-between gap-3 border-b px-4">
        <h2 className="text-sm font-medium">{title}</h2>
        {action && <div className="text-muted-foreground [&_a:not([data-slot=button])]:font-medium [&_a:not([data-slot=button])]:text-primary">{action}</div>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-10 text-center text-muted-foreground">{children}</p>;
}

export function Unavailable() {
  return <Empty>This can't be loaded right now. See <Link href="/settings?view=health" className="text-primary">System health</Link>.</Empty>;
}

export function videoStatus(video: Video): [string, Tone] {
  switch (video.status) {
    case 'rendered': return ['Rendered', 'neutral'];
    case 'drafted': return ['Drafted', 'accent'];
    case 'scheduled': return ['Scheduled', 'success'];
    case 'published': return ['Published', 'success'];
  }
}

export function VideoStatus({ video }: { video: Video }) {
  const [label, tone] = videoStatus(video);
  return <Status tone={tone}>{label}</Status>;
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

export function TimerStopped() {
  return <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-destructive">
    Scheduled posts won’t go out: the timer isn’t running. <a href="https://github.com/Abhishek-More/glacier#keep-the-timer-running" className="font-medium underline">Set it up</a>
  </p>;
}
