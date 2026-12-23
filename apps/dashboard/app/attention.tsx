import { ArrowRight, ChevronRight, CircleAlert, Link2Off, MessageSquare, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { waitingComments } from '../lib/comments';
import { ago, platform, ZONE } from '../lib/format';
import { released, settle, type Channel, type Post } from '../lib/postiz';
import { cn } from '../lib/utils';

const WEEK = 7 * 86_400_000;
const when = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** A post that did not go out. Postiz can report an error after the platform already published. */
export const failed = (p: Post) => p.state === 'ERROR' && !released(p);

type Item = { icon: LucideIcon; style: string; title: string; detail: string; action: string; href: string };

/** Problems only a person can fix. Renders nothing when there are none. */
export async function Attention({ posts, channels, brand, now }: { posts: Post[]; channels: Channel[]; brand?: string; now: number }) {
  const comments = await settle(waitingComments(brand));
  const failures = posts.filter(p => failed(p) && now - Date.parse(p.publishDate) < WEEK)
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  const queued = Map.groupBy(posts.filter(p => p.state === 'QUEUE' && Date.parse(p.publishDate) > now), p => p.integration.id);
  // A channel turned off on purpose only matters while posts are waiting for it.
  const broken = channels.filter(c => c.reconnectSuggested || (c.disabled && queued.has(c.id)));
  const blocked = broken.reduce((n, c) => n + (queued.get(c.id)?.length ?? 0), 0);
  const items: Item[] = [];
  if (failures.length) {
    const [latest] = failures;
    const one = failures.length === 1;
    items.push({
      icon: CircleAlert, style: 'bg-destructive/10 text-destructive',
      title: one ? `1 ${platform(latest.integration.providerIdentifier).name} post failed` : `${failures.length} posts failed`,
      detail: `${one ? '' : 'Latest: '}${latest.integration.name} · ${when.format(new Date(latest.publishDate))}`,
      action: one ? 'Review failure' : 'Review failures',
      href: one ? `/publishing?post=${encodeURIComponent(latest.id)}` : '/publishing?view=failed',
    });
  }
  if (comments?.count) items.push({
    icon: MessageSquare, style: 'bg-tint text-primary',
    title: `${plural(comments.count, 'comment')} need${comments.count === 1 ? 's' : ''} a reply`,
    detail: `Oldest is from ${ago(comments.oldest!)}`,
    action: 'Open inbox', href: `/comments?state=review${brand ? `&brand=${brand}` : ''}`,
  });
  if (broken.length) {
    const [first] = broken;
    items.push({
      icon: Link2Off, style: 'bg-warning/10 text-warning',
      title: broken.length > 1 ? `${broken.length} channels need attention`
        : `${first.disabled ? 'Turn on' : 'Reconnect'} ${platform(first.identifier).name}`,
      detail: [broken.length === 1 && first.name, blocked ? `${plural(blocked, 'post')} can’t go out` : 'New posts can’t go out'].filter(Boolean).join(' · '),
      action: 'Open channels', href: '/channels',
    });
  }
  if (!items.length) return null;
  return <section aria-labelledby="attention" className="xl:px-4">
    <h3 id="attention" className="mb-3 flex items-center gap-2.5 text-[19px] font-semibold tracking-tight">Needs attention
      <span className="rounded-md bg-destructive/10 px-2 text-sm leading-6 text-destructive">{items.length}</span>
    </h3>
    <ul className="grid divide-y overflow-hidden rounded-2xl border bg-card @min-[900px]/main:auto-cols-fr @min-[900px]/main:grid-flow-col @min-[900px]/main:divide-x @min-[900px]/main:divide-y-0">
      {items.map(({ icon: Icon, style, title, detail, action, href }) => <li key={title}>
        <Link href={href} className="group flex h-full items-center gap-3.5 px-4 py-3 hover:bg-muted/60 @min-[900px]/main:items-start @min-[900px]/main:px-5 @min-[900px]/main:py-4.5">
          <span aria-hidden className={cn('grid size-8.5 shrink-0 place-items-center rounded-lg', style)}><Icon size={18} /></span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold">{title}</span>
            <span className="block truncate text-[13px] text-muted-foreground">{detail}</span>
            <span className="mt-2 hidden items-center gap-1.5 font-medium text-primary group-hover:underline @min-[900px]/main:flex">{action} <ArrowRight size={15} aria-hidden /></span>
          </span>
          <ChevronRight size={16} aria-hidden className="shrink-0 text-muted-foreground @min-[900px]/main:hidden" />
        </Link>
      </li>)}
    </ul>
  </section>;
}
