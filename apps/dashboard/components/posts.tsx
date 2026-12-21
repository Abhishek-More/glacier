'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useSyncExternalStore } from 'react';
import { ChannelCell, Status, type Tone } from './bits';

/** A Postiz post flattened for the client. preview is only set for unlocked sessions. */
export type Item = {
  id: string;
  date: string;
  state: 'QUEUE' | 'PUBLISHED' | 'ERROR' | 'DRAFT';
  status: readonly [string, Tone];
  text: string;
  caption: string;
  error: string | null;
  url: string | null;
  released: boolean;
  channel: { name: string; picture: string; identifier: string };
  video: { id: string; title: string } | null;
  preview: string | null;
  busy: string | null;
};

const noop = () => () => {};
/** The viewer's timezone. Server and hydration render UTC, then the browser's zone takes over. */
export const useZone = () => useSyncExternalStore(noop, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => 'UTC');

export function When({ value, time }: { value: string; time?: boolean }) {
  const timeZone = useZone();
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString('en-US', time
        ? { timeZone, hour: 'numeric', minute: '2-digit' }
        : { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}
    </time>
  );
}

/** One post: time, channel, caption or linked video, status and per-post actions passed as children. */
export function PostRow({ item, children }: { item: Item; children?: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b px-5 py-3.5 last:border-b-0 md:grid-cols-[150px_200px_minmax(0,1fr)_100px_auto]">
      <span className="text-muted-foreground max-md:col-span-2 max-md:text-xs"><When value={item.date} /></span>
      <ChannelCell name={item.channel.name} picture={item.channel.picture} identifier={item.channel.identifier} />
      <div className="min-w-0 max-md:order-last max-md:col-span-2">
        {item.video
          ? <Link href={`/videos/${item.video.id}`} className="line-clamp-1 font-[570] hover:text-primary">{item.video.title}</Link>
          : <span className="line-clamp-1">{item.text || 'No caption'}</span>}
        {item.error && <span className="line-clamp-2 text-destructive">{item.error}</span>}
      </div>
      <Status tone={item.status[1]}>{item.status[0]}</Status>
      <div className="flex flex-wrap items-center justify-end gap-2 max-md:order-last max-md:col-span-2 max-md:justify-start">
        {item.url && (
          <a href={item.url} target="_blank" rel="noreferrer" aria-label={`View on ${item.channel.name}`} className="inline-flex p-1 text-muted-foreground hover:text-primary">
            <ExternalLink size={15} aria-hidden />
          </a>
        )}
        {children}
      </div>
    </li>
  );
}
