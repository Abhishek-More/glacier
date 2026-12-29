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
type Item = { icon: LucideIcon; style: string; title: string; detail: string; action: string } & ({ ask: string } | { href: string });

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
    icon: RadioTower, style: 'bg-tint text-primary', title: 'Connect your first account',
    detail: 'YouTube, Facebook or Instagram', action: 'Open channels', href: '/channels',
  });
  if (failures.length) {
    const [latest] = failures;
    const one = failures.length === 1;
    items.push({
      icon: CircleAlert, style: 'bg-destructive/10 text-destructive',
      title: one ? `1 ${platform(latest.integration.providerIdentifier).name} post failed` : `${failures.length} posts failed`,
      detail: `${one ? '' : 'Latest: '}${latest.integration.name}, ${when.format(new Date(latest.publishDate))}`,
      action: 'Review', href: one ? `/publishing?post=${encodeURIComponent(latest.id)}` : '/publishing?view=failed',
    });
  }
  const drafts = editor ? (feed ?? []).filter(p => p.state === 'DRAFT' && p.needsApproval) : [];
  if (drafts.length) items.push({
    icon: FileCheck, style: 'bg-tint text-primary', title: `${plural(drafts.length, 'draft')} need${drafts.length === 1 ? 's' : ''} approval`,
    detail: 'They don’t go out until you approve them', action: 'Review', href: '/publishing?view=approval',
  });
  if (editor && comments?.count) items.push({
    icon: MessageSquare, style: 'bg-tint text-primary',
    title: `${plural(comments.count, 'comment')} need${comments.count === 1 ? 's' : ''} a reply`,
    detail: `Oldest is from ${ago(comments.oldest!)}`, action: 'Go through them', ask: 'Go through the comments that need a reply with me',
  });
  if (broken.length) {
    const [first] = broken;
    items.push({
      icon: Link2Off, style: 'bg-warning/10 text-warning',
      title: broken.length > 1 ? `${broken.length} accounts are disconnected`
        : `${first.name} is ${first.disabled ? 'turned off for' : 'disconnected from'} ${platform(first.identifier).name}`,
      detail: blocked ? `${plural(blocked, 'scheduled post')} can’t go out` : 'New posts can’t go out',
      action: owner && broken.length === 1 && !first.disabled ? 'Reconnect' : 'Open channels', href: '/channels',
    });
  }
  if (!items.length) return null;
  return <ul aria-label="Needs you" className="fade divide-y border-b">
    {items.map(({ icon: Icon, style, title, detail, action, ...to }) => {
      const row = 'group flex min-h-17 w-full items-center gap-3.5 py-3 text-left';
      const content = <>
        <span aria-hidden className={cn('grid size-9 shrink-0 place-items-center rounded-[10px]', style)}><Icon size={18} /></span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-[570]">{title}</span>
          <span className="block truncate text-muted-foreground">{detail}</span>
        </span>
        <span className="shrink-0 font-medium text-primary group-hover:underline">{action}</span>
      </>;
      return <li key={title}>{'ask' in to ? <Ask words={to.ask} className={row}>{content}</Ask> : <Link href={to.href} className={row}>{content}</Link>}</li>;
    })}
  </ul>;
}
