'use client';

import { ChevronRight } from 'lucide-react';
import { BrandMark, Status } from '../../components/bits';
import { PlatformIcon } from '../../components/platform-icon';
import { Thumbnail } from '../../components/thumbnail';
import { useZone } from '../../components/zone';
import { compact } from '../../lib/format';
import { dayLabel, VIDEO_STATE, type BrandItem, type VideoItem } from './model';

const useTime = () => {
  const timeZone = useZone();
  return (at: number | string) => new Date(at).toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
};

export function Platforms({ keys, size = 14 }: { keys: string[]; size?: number }) {
  return <span className="flex shrink-0 items-center gap-1">{[...new Set(keys)].map(key => <PlatformIcon key={key} identifier={key} size={size} />)}</span>;
}

/** A video in a list. `dated` adds its day, where the list isn't about one. */
export function VideoRow({ video, brand, dated, onOpen }: { video: VideoItem; brand?: BrandItem; dated?: boolean; onOpen: () => void }) {
  const time = useTime();
  const [label, tone] = VIDEO_STATE[video.state];
  const failed = video.posts.filter(p => p.state === 'ERROR');
  const out = failed.length > 0 ? video.posts.filter(p => p.state === 'PUBLISHED' && !p.sentDraft) : [];
  return <button type="button" data-nav-row onClick={onOpen} className="flex w-full min-w-0 cursor-pointer items-center gap-3 px-4 py-2.5 text-left ring-inset hover:bg-muted/60 focus-ring md:px-5">
    <Thumbnail still={video.still} file={video.file} className="h-13.5 w-10" />
    <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
      <span className="line-clamp-2 font-medium wrap-anywhere">{video.title}</span>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
        {dated && brand && <span className="flex items-center gap-1.5"><BrandMark brand={brand} className="size-4" />{brand.name}</span>}
        {dated && dayLabel(video.day, { month: 'short', day: 'numeric' })} {time(video.at)}<Platforms keys={video.posts.map(p => p.channel.identifier)} />
        <Status tone={tone}>{label}</Status>
        {out.length > 0 ? <span className="flex items-center gap-1.5">Went out on <Platforms keys={out.map(p => p.channel.identifier)} /></span>
          : video.state === 'live' && video.views.length > 0 && <span>{video.views.map(({ platform, count }, i) => `${compact(count)}${i ? '' : ' views'} on ${platform}`).join(', ')}</span>}
      </span>
    </span>
    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
  </button>;
}
