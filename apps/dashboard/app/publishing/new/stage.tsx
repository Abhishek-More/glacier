import { Bookmark, Clapperboard, Heart, MessageCircle, Play, Replace, Send, Share2, ThumbsUp } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Message } from '../../../components/bits';
import { COVER_NOTE, CoverFilm, TIKTOK_COVER_NOTE, type Cover } from '../../../components/cover-picker';
import { PlatformIcon } from '../../../components/platform-icon';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupPill } from '@/components/ui/radio-group';
import { platform } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { account, type Post } from './plan';

const ACTIONS: Record<string, (typeof Heart)[]> = {
  youtube: [ThumbsUp, MessageCircle, Share2], facebook: [ThumbsUp, MessageCircle, Share2], instagram: [Heart, MessageCircle, Send],
  tiktok: [Heart, MessageCircle, Bookmark, Share2],
};

/** A rough copy of each app's overlay, enough to see what the caption covers and where it is cut off. */
function Overlay({ post: { key, channel, fields, text } }: { post: Post }) {
  const name = account(channel);
  return <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 rounded-b-lg bg-linear-to-b from-transparent to-black/80 to-60% px-3 pt-16 pb-3 text-white">
    <div className="min-w-0">
      <p className="truncate font-semibold">{key === 'youtube' ? name : name.replace('@', '')}</p>
      {/* Shorts show the title; Reels show the caption. */}
      <p className="line-clamp-2 wrap-anywhere">{key === 'youtube' ? fields.title.trim() : text.replace(/\n+/g, ' ')}</p>
    </div>
    <div className="flex shrink-0 flex-col gap-4 [&_svg]:size-5">{ACTIONS[key]?.map((Icon, i) => <Icon key={i} />)}</div>
  </div>;
}

/** The video as it will look on one platform, and its cover. */
export function Stage({ src, onSeconds, name, posts, shown, onShow, cover, onCover, onCoverBusy, onReplace, locked }: {
  src: string; /** Told how long the video is, once it can be read. */ onSeconds: (seconds: number) => void; name: string;
  /** One for each platform it goes to, to switch between. */
  posts: Post[]; shown?: Post; onShow: (key: string) => void;
  cover: Cover | null; onCover: (cover: Cover | null) => void; onCoverBusy: (busy: boolean) => void;
  /** Missing where the video can't be swapped. */
  onReplace?: () => void;
  /** Sent, so nothing about it can change. */
  locked: boolean;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    // On a page that opens with a video, it can be read before React listens.
    if (player.current?.readyState) onSeconds(player.current.duration);
    // Only for another video: the parent makes a new function every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  return <div className="flex flex-1 flex-col items-center justify-between gap-4">
    {/* The empty side keeps the video in the middle. */}
    <div className="grid w-full grid-cols-[1fr_auto_1fr] gap-3">
      <div className="flex flex-col items-end gap-1">
        {posts.length > 0 && <RadioGroup variant="pills" aria-label="Preview as" className="w-auto flex-col gap-1" value={shown?.key ?? ''} onValueChange={key => onShow(String(key))}>
          {posts.map(({ key }) => <RadioGroupPill key={key} value={key} aria-label={platform(key).name} title={platform(key).name} className="size-(--control-lg) flex-none px-0"><PlatformIcon identifier={key} size={18} /></RadioGroupPill>)}
        </RadioGroup>}
        {onReplace && !locked && <Button variant="ghost" size="icon-lg" title="Choose another video" aria-label="Choose another video" onClick={onReplace}><Replace /></Button>}
      </div>
      <div className="relative aspect-[9/16] h-[min(48dvh,24rem)] overflow-hidden rounded-lg @4xl/main:h-[clamp(20rem,calc(100dvh-16rem-var(--demo-banner,0px)),40rem)]">
        {src ? <>
          <video ref={player} src={src} playsInline preload="metadata" aria-label={name} className="size-full bg-black object-contain"
            onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
            onLoadedMetadata={({ currentTarget: v }) => {
              onSeconds(v.duration);
              if (cover?.ms != null) v.currentTime = cover.ms / 1000;
            }}
            onError={() => setError('This video can’t be played here. Check it before you publish.')} />
          {cover && cover.ms === null && !playing && <img src={cover.url} alt="Your cover" className="absolute inset-0 size-full bg-black object-contain" />}
          {shown && <Overlay post={shown} />}
          <button type="button" aria-label={playing ? 'Pause video' : 'Play video'} onClick={() => (playing ? player.current?.pause() : void player.current?.play())}
            className="group absolute inset-0 grid place-items-center rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset">
            {!playing && <span className="grid size-12 place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100"><Play className="ml-0.5 fill-current" /></span>}
          </button>
        </> : <span className="grid size-full place-items-center rounded-lg bg-muted text-muted-foreground"><Clapperboard size={20} aria-hidden /></span>}
      </div>
      <span />
    </div>
    <Message className="text-center">{error}</Message>
    {src && <div inert={locked} className={cn('w-full max-w-xl shrink-0', locked && 'opacity-60')}>
      <CoverFilm key={src} video={src} value={cover} onChange={onCover} onBusy={onCoverBusy}
        note={[posts.some(p => p.key === 'youtube') && COVER_NOTE, cover?.ms === null && posts.some(p => p.key === 'tiktok') && TIKTOK_COVER_NOTE].filter(Boolean).join(' ')}
        onSeek={seconds => {
          player.current?.pause();
          if (player.current) player.current.currentTime = seconds;
        }} />
    </div>}
  </div>;
}
