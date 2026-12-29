import { CircleAlert, FileCheck, Link2Off, MessageSquare, RadioTower, type LucideIcon } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { waitingComments } from '../lib/comments';
import { ago, platform, today } from '../lib/format';
import { channels, posts, settle } from '../lib/posts';
import { isDemo } from '../lib/session';
import { can } from '../lib/studio';
import { cn } from '../lib/utils';
import { zone } from '../lib/zone';
import { Ask } from './chat';

const WEEK = 7 * 86_400_000;
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** `ask` starts a chat about it, `href` opens the page that fixes it. */
type Item = { icon: LucideIcon; color?: string; title: string; detail: string; action: string } & ({ ask: string } | { href: string });

/** Problems only a person can fix, under the message box, less the ones this person’s role can’t. Renders nothing when there are none. */
export async function Attention() {
  'use cache: private';
  cacheLife('page');
  if (await isDemo()) return null;
  const [comments, connected, feed, timeZone, owner, editor] = await Promise.all([
    settle(waitingComments()), settle(channels()), settle(posts(today())), zone(), can('owner'), can('editor'),
  ]);
  const when = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const now = Date.now();
  const failures = (feed ?? []).filter(p => p.state === 'ERROR' && now - Date.parse(p.publishDate) < WEEK)
    .sort((a, b) => Date.parse(b.publishDate) - Date.parse(a.publishDate));
  const queued = Map.groupBy((feed ?? []).filter(p => p.state === 'QUEUE' && Date.parse(p.publishDate) > now), p => p.integration.id);
  // A channel turned off on purpose only matters while posts are waiting for it.
  const broken = (connected ?? []).filter(c => c.reconnect || (c.disabled && queued.has(c.id)));
  const blocked = broken.reduce((n, c) => n + (queued.get(c.id)?.length ?? 0), 0);
  const items: Item[] = [];
  if (owner && connected && !connected.length) items.push({
    icon: RadioTower, title: 'Connect your first account',
    detail: 'YouTube, Facebook or Instagram', action: 'Open channels', href: '/channels',
  });
  if (failures.length) {
    const [latest] = failures;
    const one = failures.length === 1;
    items.push({
      icon: CircleAlert, color: 'text-destructive',
      title: one ? `1 ${platform(latest.integration.providerIdentifier).name} post failed` : `${failures.length} posts failed`,
      detail: `${one ? '' : 'Latest: '}${latest.integration.name}, ${when.format(new Date(latest.publishDate))}`,
      action: 'Review', href: one ? `/publishing?post=${encodeURIComponent(latest.id)}` : '/publishing?view=failed',
    });
  }
  const drafts = editor ? (feed ?? []).filter(p => p.state === 'DRAFT' && p.needsApproval) : [];
  if (drafts.length) items.push({
    icon: FileCheck, title: `${plural(drafts.length, 'draft')} need${drafts.length === 1 ? 's' : ''} approval`,
    detail: 'They don’t go out until you approve them', action: 'Review', href: '/publishing?view=approval',
  });
  if (editor && comments?.count) items.push({
    icon: MessageSquare,
    title: `${plural(comments.count, 'comment')} need${comments.count === 1 ? 's' : ''} a reply`,
    detail: `Oldest is from ${ago(comments.oldest!)}`, action: 'Go through them', ask: 'Go through the comments that need a reply with me',
  });
  if (broken.length) {
    const [first] = broken;
    items.push({
      icon: Link2Off, color: 'text-warning',
      title: broken.length > 1 ? `${broken.length} accounts are disconnected`
        : `${first.name} is ${first.disabled ? 'turned off for' : 'disconnected from'} ${platform(first.identifier).name}`,
      detail: blocked ? `${plural(blocked, 'scheduled post')} can’t go out` : 'New posts can’t go out',
      action: owner && broken.length === 1 && !first.disabled ? 'Reconnect' : 'Open channels', href: '/channels',
    });
  }
  if (!items.length) return null;
  return <ul aria-label="Needs you" className="fade divide-y">
    {items.map(({ icon: Icon, color, title, detail, action, ...to }) => {
      const row = 'group flex min-h-11 w-full items-center gap-2.5 px-1 py-2 text-left';
      const content = <>
        <Icon size={16} aria-hidden className={cn('shrink-0 text-muted-foreground', color)} />
        {/* On one line the detail gives way long before the title does. */}
        <span className="min-w-0 flex-1 @lg/main:flex @lg/main:gap-2.5">
          <span className="block font-medium @lg/main:truncate">{title}</span>
          <span className="block text-muted-foreground @lg/main:min-w-0 @lg/main:shrink-[999] @lg/main:truncate">{detail}</span>
        </span>
        <span className="shrink-0 font-medium text-foreground/80 group-hover:text-foreground">{action}</span>
      </>;
      return <li key={title}>{'ask' in to ? <Ask words={to.ask} data-nav-row className={row}>{content}</Ask> : <Link href={to.href} data-nav-row className={row}>{content}</Link>}</li>;
    })}
  </ul>;
}
