import { CircleAlert, Film } from 'lucide-react';
import Link from 'next/link';
import type { Video } from '../lib/data';
import { platform, sentence } from '../lib/format';
import { cn } from '../lib/utils';
import { Avatar } from './client';

export type Tone = 'neutral' | 'warning' | 'danger';
export const TONES: Record<Tone, string> = { neutral: 'text-muted-foreground', warning: 'text-warning', danger: 'text-destructive' };

/** The state of one thing, as plain text. Only problems get an icon and a color. `wrap` is for whole sentences. */
export function Status({ tone = 'neutral', wrap, children }: { tone?: Tone; wrap?: boolean; children: React.ReactNode }) {
  if (tone === 'neutral') return <span className={cn(!wrap && 'whitespace-nowrap', TONES.neutral)}>{children}</span>;
  return (
    <span className={cn('inline-flex gap-1.5 font-medium', wrap ? 'items-start' : 'items-center whitespace-nowrap', TONES[tone])}>
      <CircleAlert className={cn('size-3.5 shrink-0', wrap && 'mt-0.5')} aria-hidden />
      {wrap ? <span className="min-w-0 wrap-anywhere">{children}</span> : children}
    </span>
  );
}

/** What came of something the person did, read out by screen readers: a problem, or with `ok` good news. Nothing without `children`. */
export function Message({ ok, boxed, className, children, ...props }: { ok?: boolean; boxed?: boolean } & React.ComponentProps<'div'>) {
  if (!children) return null;
  return <div role={ok ? 'status' : 'alert'} className={cn('wrap-anywhere', ok ? 'text-muted-foreground' : 'text-destructive', boxed && 'rounded-lg bg-destructive/10 px-4 py-3', className)} {...props}>{children}</div>;
}

/** A small picture of a video: the thumbnail of one whose file was deleted, or a frame of the file. */
export const Still = ({ src }: { src: string }) => src.endsWith('.jpg') ? <img src={src} alt="" className="size-full object-cover" />
  : <video src={`${src}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" />;

/** A `Still` in a gray box, which shows a film icon without one. `className` gives its size. */
export function StillBox({ src, className }: { src?: string | null; className?: string }) {
  return <span aria-hidden className={cn('grid shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground', className)}>
    {src ? <Still src={src} /> : <Film size={16} />}
  </span>;
}

/** A spot of the color that stands for something, such as a tag. */
export const Dot = ({ color, className }: { color: string; className?: string }) =>
  <span aria-hidden className={cn('size-2 shrink-0 rounded-full', className)} style={{ background: color }} />;

/** A brand's first letter on its color. */
export const BrandMark = ({ brand: { name, color }, className }: { brand: { name: string; color: string }; className?: string }) =>
  <span aria-hidden className={cn('grid size-5 shrink-0 place-items-center rounded-sm text-xs font-semibold text-white', className)} style={{ background: color }}>{name[0]?.toUpperCase()}</span>;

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

export const VideoStatus = ({ video }: { video: Video }) => <Status>{sentence(video.status)}</Status>;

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
  return <Message boxed>
    Scheduled posts won’t go out: the timer isn’t running. <a href="https://github.com/Abhishek-More/glacier#keep-the-timer-running" className="font-medium underline">Set it up</a>
  </Message>;
}
