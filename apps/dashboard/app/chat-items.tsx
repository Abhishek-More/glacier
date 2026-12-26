import { Film } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { PlatformIcon } from '../components/platform-icon';
import { useWorkspaceZone } from '../components/zone';
import type { Block } from '../lib/chat';
import { platform } from '../lib/format';
import { cn } from '../lib/utils';

const TONES: Record<string, string> = {
  failed: 'text-destructive', unknown: 'text-warning', quarantined: 'text-destructive', review: 'text-warning', generating: 'text-primary', draft: 'text-muted-foreground', drafted: 'text-muted-foreground',
};
const STATUS: Record<string, string> = { review: 'Needs a reply', ready: 'Queued', unknown: 'Unconfirmed', shadow: 'Preview', replied: 'Replied' };
const label = (status: string) => STATUS[status] ?? status[0].toUpperCase() + status.slice(1);
const tone = (status: string) => TONES[status.toLowerCase()] ?? 'text-muted-foreground';

function Row({ href, lead, preview, title, detail, children }: {
  href: string; lead?: ReactNode; preview?: string | null; title: string; detail: ReactNode; children?: ReactNode;
}) {
  return <li><Link href={href} className="group flex min-h-17.5 items-center gap-3 py-2.5 @xl/main:gap-4">
    {lead && <span className="hidden w-19 shrink-0 text-sm font-medium text-muted-foreground tabular-nums @xl/main:block">{lead}</span>}
    <span className="grid h-11 w-15.5 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
      {preview ? <video src={`${preview}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" /> : <Film size={18} aria-hidden />}
    </span>
    <span className="min-w-0 flex-1">
      <span className="line-clamp-2 text-[15px] leading-5 font-[570] group-hover:text-primary">{title}</span>
      <span className="flex flex-wrap items-center gap-x-2 text-sm leading-5 text-muted-foreground">{detail}</span>
    </span>
    {children && <span className="flex shrink-0 items-center gap-2">{children}</span>}
  </Link></li>;
}

/** Posts, videos or comments the assistant chose to show. They arrive whole, never row by row. */
export function Items({ block }: { block: Block }) {
  const timeZone = useWorkspaceZone();
  if (block.type === 'comments') {
    return <ul className="rise space-y-3">{block.items.map(c => <li key={c.ref}>
      <Link href={c.href} className="group block rounded-2xl border bg-card px-5 py-4 hover:border-primary/40">
        <span className="flex items-start gap-3.5">
          <PlatformIcon identifier={c.platform} size={21} />
          <span className="min-w-0 flex-1">
            <span className="flex gap-3 text-sm text-muted-foreground"><span className="truncate">{c.title}</span>
              <span className={cn('ml-auto shrink-0', tone(c.status))}>{label(c.status)}</span></span>
            <span className="mt-0.5 block text-base font-[560] wrap-anywhere whitespace-pre-wrap">{c.body}</span>
            {c.reply && <span className="mt-3 block">
              <span className="block text-[13px] font-medium text-muted-foreground">{c.status === 'review' ? 'Suggested reply' : 'Reply'}</span>
              <span className="block wrap-anywhere">{c.reply}</span>
            </span>}
          </span>
        </span>
      </Link>
    </li>)}</ul>;
  }
  const date = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' });
  if (block.type === 'videos') {
    return <ul className="rise divide-y border-y">{block.items.map(v => <Row key={v.ref} href={v.href} preview={v.preview} title={v.title}
      detail={`${v.brand} · ${date.format(new Date(v.at))}`}>
      <span className={cn('text-sm font-medium', tone(v.status))}>{label(v.status)}</span>
    </Row>)}</ul>;
  }
  const clock = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  const days = new Set(block.items.map(p => date.format(new Date(p.at))));
  return <ul className="rise divide-y border-y">{block.items.map(p => {
    const at = new Date(p.at);
    const states = new Set(p.channels.map(c => c.state));
    // Scheduled is the expected state, so only name the others.
    const odd = p.channels.some(c => c.state === 'Failed') ? 'Failed' : states.size === 1 && !states.has('Scheduled') ? p.channels[0].state : null;
    return <Row key={p.ref} href={p.href} lead={clock.format(at)} preview={p.preview} title={p.title} detail={<>
      <span className="@xl/main:hidden">{clock.format(at)}</span><span>{p.account}</span>
      {days.size > 1 && <span>{date.format(at)}</span>}
      {odd && <span className={cn('font-medium', tone(odd))}>{odd}</span>}
    </>}>
      {p.channels.map((c, i) => <span key={i} className="relative" title={c.error ?? undefined}>
        <PlatformIcon identifier={c.platform} size={20} /><span className="sr-only">{platform(c.platform).name}, {c.state}</span>
        {c.state === 'Failed' && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background bg-destructive" />}
      </span>)}
    </Row>;
  })}</ul>;
}
