'use client';

import Link from 'next/link';
import { platform } from '../lib/format';
import type { Post } from '../lib/posts';
import type { Tag } from '../lib/tags';
import { cn } from '../lib/utils';
import { Status, type Tone } from './bits';
import { Avatar } from './client';
import { PlatformIcon } from './platform-icon';
import { TagName } from './tag-picker';
import { useWorkspaceZone } from './zone';

/** A post flattened for the client. preview is only set for unlocked sessions. */
export type Item = Pick<Post, 'version' | 'title' | 'visibility' | 'madeWithAi' | 'cover' | 'needsApproval' | 'author' | 'mine' | 'state' | 'started' | 'error'> & {
  id: string;
  groupKey: string;
  date: string;
  status: readonly [string, Tone];
  text: string;
  caption: string;
  url: string | null;
  tags: Tag[];
  channel: { id: string; name: string; picture: string; identifier: string };
  video: { id: string; title: string } | null;
  preview: string | null;
};

export function When({ value, time }: { value: string; time?: boolean }) {
  const timeZone = useWorkspaceZone();
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString('en-US', time
        ? { timeZone, hour: 'numeric', minute: '2-digit' }
        : { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}
    </time>
  );
}

export type Shared = { account: boolean; status: boolean; date: boolean };

export function PostRow({ items, time, shared, children }: { items: Item[]; time?: boolean; shared?: Shared | null; children: React.ReactNode }) {
  const item = items[0];
  const { channel, video, status } = item;
  const timeZone = useWorkspaceZone();
  const title = video?.title || item.text || 'No caption';
  // A published post's error is only a note, shown in its details.
  const error = !shared && item.state !== 'PUBLISHED' && item.error;
  const tags = [...new Map(items.flatMap(p => p.tags).map(t => [t.id, t])).values()];
  const detail = error || (item.needsApproval && item.author ? `Made by ${item.author}` : video && item.text !== title && items.every(p => p.text === item.text) ? item.text : '');
  return (
    <li className={cn('relative flex min-h-15 items-center border-b py-2 last:border-b-0 @xl/main:min-h-19 @xl/main:py-2.5', shared && 'flex-wrap gap-y-2')}>
      <span className="w-16 shrink-0 text-xs font-medium @xl/main:w-24 @xl/main:text-sm @5xl/main:w-28">
        {shared && !shared.date ? <span className="text-muted-foreground">Various times</span> : <>
          {!time && <span className="block text-muted-foreground">{new Date(item.date).toLocaleDateString('en-US', { timeZone, month: 'short', day: 'numeric' })}</span>}
          <When value={item.date} time />
        </>}
      </span>
      <span className="mr-2.5 hidden h-9 w-12.5 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted @min-[350px]/main:flex @xl/main:mr-4 @xl/main:h-13 @xl/main:w-19">
        {item.preview ? <video src={`${item.preview}#t=0.5`} muted playsInline preload="metadata" aria-hidden className="size-full object-cover" />
          : <Avatar src={channel.picture} name={channel.name} />}
      </span>
      <div className={cn('grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5 @min-[820px]/main:gap-x-5',
        shared ? '@max-[820px]/main:contents @min-[820px]/main:grid-cols-[minmax(0,1fr)_43%_120px]' : '@min-[820px]/main:grid-cols-[minmax(0,1fr)_26%_120px]')}>
        <div className={cn('col-span-2 min-w-0 @min-[820px]/main:col-span-1', shared && 'flex-1 pr-2')}>
          {video ? <Link href={`/videos/${video.id}`} className="block truncate font-semibold tracking-tight hover:text-primary @xl/main:text-[15px]">{title}</Link>
            : <p className="truncate font-semibold tracking-tight @xl/main:text-[15px]">{title}</p>}
          {detail && <p className={cn('hidden truncate text-[13px] @min-[820px]/main:block', error ? 'text-destructive' : 'text-muted-foreground')}>{detail}</p>}
          {shared?.account && <p className="truncate text-xs text-muted-foreground">{channel.name}</p>}
          {tags.length > 0 && <p className="mt-0.5 flex items-center gap-2.5 text-xs text-muted-foreground">
            <span className="sr-only">Tags:</span>
            {tags.slice(0, 2).map(t => <TagName key={t.id} tag={t} />)}
            {tags.length > 2 && <span className="shrink-0" title={tags.slice(2).map(t => t.name).join(', ')}>+{tags.length - 2}</span>}
          </p>}
        </div>
        {shared ? <div className={cn('flex min-w-0 flex-wrap gap-1.5 @max-[820px]/main:order-last @max-[820px]/main:w-full', !shared.status && 'col-span-2')}>{children}</div>
          : <div className="flex min-w-0 items-center gap-1.5 @min-[820px]/main:gap-2.5">
          <PlatformIcon identifier={channel.identifier} size={18} />
          <div className="min-w-0">
            <p className="truncate text-xs font-medium @xl/main:text-sm">{channel.name}</p>
            <p className="sr-only text-xs text-muted-foreground @min-[820px]/main:not-sr-only">{platform(channel.identifier).name}</p>
          </div>
        </div>}
        {(!shared || shared.status) && <Status tone={status[1]}>{status[0]}</Status>}
      </div>
      {!shared && <div className="flex shrink-0 items-center justify-end gap-2 @min-[820px]/main:w-40">{children}</div>}
    </li>
  );
}
