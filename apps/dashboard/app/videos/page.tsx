import Link from 'next/link';
import { Empty, VideoStatus } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { recentVideos } from '../../lib/data';
import { ago, clock } from '../../lib/format';

export default function Page() {
  return <Shell title="Video library" section="/videos"><Library /></Shell>;
}

async function Library() {
  const list = await recentVideos(60);
  if (!list.length) return <Empty>No videos yet.</Empty>;
  return (
    <>
      <Refresh active={list.some(v => v.status === 'generating')} />
      <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
        {list.map(v => (
          <Link key={v.id} href={`/videos/${v.id}`} className="group flex min-w-0 flex-col gap-2.5">
            <div className="relative aspect-[9/16] overflow-hidden rounded-[13px] bg-[#0E1013]">
              {v.preview_url
                ? <video src={`${v.preview_url}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
                : <span className="flex size-full items-center justify-center p-4 text-center text-[13px] text-white/60">
                    {v.status === 'generating' ? `${v.stage ?? 'Generating'}…` : v.status === 'failed' ? 'Generation failed' : 'Preview appears once uploaded to Postiz'}
                  </span>}
              {v.duration_seconds != null && (
                <span className="absolute right-2 bottom-2 rounded-md bg-black/70 px-1.5 font-mono text-xs text-white">{clock(v.duration_seconds)}</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="line-clamp-2 font-[570] group-hover:text-primary">{v.title ?? v.tip}</p>
              <p className="truncate text-muted-foreground">{v.niche} · {ago(v.created_at)}</p>
            </div>
            <VideoStatus video={v} />
          </Link>
        ))}
      </div>
    </>
  );
}
