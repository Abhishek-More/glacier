import {
  Check, ChevronLeft, ChevronRight, Clapperboard, Heart, MessageCircle, Play, Search, Send, Share2, ThumbsUp, Upload,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { PlatformIcon } from '../../../components/platform-icon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { RadioGroup, RadioGroupPill } from '@/components/ui/radio-group';
import { clock, platform } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import type { Brand, Render, Source } from './types';
import { MAX_UPLOAD_BYTES, uploadVideo } from './upload';

export function Library({ brands, renders, source, onPick, uploading, onUploading }: {
  brands: Brand[]; renders: Render[]; source: Source | null; onPick: (source: Source) => void;
  uploading: boolean; onUploading: (busy: boolean) => void;
}) {
  const [term, setTerm] = useState('');
  const [brand, setBrand] = useState('');
  const [page, setPage] = useState(() => Math.max(0, Math.floor(renders.findIndex(r => r.id === source?.id) / 4)));
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const query = term.trim().toLowerCase();
  const filtered = renders.filter(r => (!brand || brand === r.brandId) && (!query || `${r.title} ${r.tip}`.toLowerCase().includes(query)));
  const offset = page * 4;

  async function upload(file?: File) {
    if (!file || uploading) return;
    setError('');
    setProgress(0);
    onUploading(true);
    try {
      const { id, path } = await uploadVideo(file, setProgress);
      onPick({ kind: 'upload', id, name: file.name, url: URL.createObjectURL(file), path, bytes: file.size });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Try again.');
    } finally {
      onUploading(false);
    }
  }

  return <>
    {!!renders.length && <div className="flex gap-3">
      <label className="relative min-w-0 flex-1"><Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="pl-8" placeholder="Search videos" aria-label="Search videos" value={term} onChange={e => { setTerm(e.target.value); setPage(0); }} />
      </label>
      <NativeSelect aria-label="Filter videos by brand" className="max-w-[42%] sm:w-[170px]" value={brand} onChange={e => { setBrand(e.target.value); setPage(0); }}>
        <NativeSelectOption value="">All brands</NativeSelectOption>
        {brands.filter(b => renders.some(r => r.brandId === b.id)).map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
      </NativeSelect>
    </div>}
    <div>
      {!!renders.length && !filtered.length && <p role="status" className="py-5 text-muted-foreground">No matching videos.</p>}
      {filtered.slice(offset, offset + 4).map(r => {
        const active = source?.kind === 'video' && r.id === source.id;
        const status = r.postedTo.length ? `${r.status} · ${r.postedTo.length} channels` : '';
        return <button key={r.id} aria-pressed={active} disabled={uploading} onClick={() => { setError(''); onPick({ kind: 'video', id: r.id }); }}
          className={cn('flex min-h-20 w-full cursor-pointer items-center gap-3 border-b px-2 text-left outline-none last:border-transparent hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset disabled:opacity-60 sm:gap-4 sm:px-4', active && 'bg-muted hover:bg-muted')}>
          <span className="grid h-[54px] w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground sm:w-[86px]">
            <video aria-hidden src={`${r.preview}#t=0.5`} preload="metadata" muted playsInline className="size-full object-cover" />
          </span>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium" title={r.title}>{r.title}</span>
            <span className="mt-0.5 block truncate text-muted-foreground">{brands.find(b => b.id === r.brandId)?.name}{status && ` · ${status}`}</span>
          </span>
          <span className="text-muted-foreground tabular-nums sm:mr-4">{r.duration != null && clock(r.duration)}</span>
          <span className={cn('grid size-4 shrink-0 place-items-center rounded-full', active ? 'bg-primary text-primary-foreground' : 'border border-input')}>{active && <Check size={12} />}</span>
        </button>;
      })}
      {filtered.length > 4 && <div className="mt-2 flex items-center justify-end gap-2 text-muted-foreground">
        <span className="mr-auto" aria-live="polite">{offset + 1}–{Math.min(offset + 4, filtered.length)} of {filtered.length} recent videos</span>
        <Button variant="outline" size="icon" aria-label="Previous videos" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft /></Button>
        <Button variant="outline" size="icon" aria-label="Next videos" disabled={offset + 4 >= filtered.length} onClick={() => setPage(page + 1)}><ChevronRight /></Button>
      </div>}
    </div>
    <div className={cn('flex min-h-24 flex-wrap items-center gap-3 rounded-lg border border-dashed border-input p-4 sm:gap-4', over && 'border-ring bg-muted')}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); void upload(e.dataTransfer.files[0]); }}>
      <Upload size={16} className="hidden shrink-0 text-muted-foreground sm:block" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{uploading ? progress === 1 ? 'Finishing upload…' : `Uploading ${Math.round(progress * 100)}%` : source?.kind === 'upload' ? source.name : 'Drop an MP4 here'}</p>
        {uploading ? <Progress className="mt-2" aria-label="Upload progress" value={Math.round(progress * 100)} /> : <p className="mt-0.5 text-muted-foreground">{source?.kind === 'upload' ? 'Uploaded' : `Up to ${MAX_UPLOAD_BYTES / 1024 / 1024} MB`}</p>}
      </div>
      <Button variant="outline" disabled={uploading} onClick={() => picker.current?.click()}>Browse files</Button>
      <input ref={picker} type="file" accept="video/mp4,.mp4" hidden onChange={e => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
      {error && <p role="alert" className="w-full text-destructive">{error}</p>}
    </div>
  </>;
}

/** How the post will look on one platform; `keys` are the platforms to switch between. */
export type Preview = { key: string; keys: string[]; name: string; title: string; text: string; onChange: (key: string) => void };

const ACTIONS: Record<string, (typeof Heart)[]> = {
  youtube: [ThumbsUp, MessageCircle, Share2], facebook: [ThumbsUp, MessageCircle, Share2], instagram: [Heart, MessageCircle, Send],
};

/** A rough copy of each app's overlay, enough to see what the caption covers and where it is cut off. */
function Overlay({ preview: { key, name, title, text } }: { preview: Preview }) {
  return <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 rounded-b-lg bg-linear-to-b from-transparent to-black/80 to-60% px-3.5 pt-16 pb-4 text-white">
    <div className="min-w-0">
      <p className="flex items-center gap-2 font-semibold">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/25 text-xs">{name.replace('@', '')[0]?.toUpperCase()}</span>
        <span className="truncate">{key === 'youtube' ? name : name.replace('@', '')}</span>
        <span className={cn('shrink-0 rounded-md px-2 py-0.5 text-xs', key === 'youtube' ? 'rounded-full bg-white text-black' : 'border border-white/70')}>{key === 'youtube' ? 'Subscribe' : 'Follow'}</span>
      </p>
      {/* Shorts show the title; Reels show the caption. */}
      <p className="mt-2 line-clamp-2 whitespace-pre-line wrap-anywhere">{key === 'youtube' ? title : text.replace(/\n+/g, ' ')}</p>
    </div>
    <div className="flex shrink-0 flex-col gap-4 [&_svg]:size-6">{ACTIONS[key]?.map((Icon, i) => <Icon key={i} />)}</div>
  </div>;
}

export function Media({ source, render, preview }: { source: Source | null; render?: Render; preview?: Preview }) {
  const player = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState('');
  const [metadata, setMetadata] = useState('');
  const src = source?.kind === 'upload' ? source.url : render?.preview;
  return <aside aria-label="Video preview" className="flex flex-col items-center justify-center gap-3 border-b bg-card p-4 lg:sticky lg:top-(--header-height) lg:h-[calc(100dvh-var(--header-height))] lg:gap-5 lg:border-r lg:border-b-0 lg:p-8">
    {src && preview && <RadioGroup variant="pills" aria-label="Preview as" className="w-auto" value={preview.key} onValueChange={key => preview.onChange(String(key))}>
      {preview.keys.map(key => <RadioGroupPill key={key} value={key}><PlatformIcon identifier={key} size={16} />{platform(key).name}</RadioGroupPill>)}
    </RadioGroup>}
    {src ? <div className={cn('relative aspect-[9/16] max-w-full rounded-lg lg:h-[min(640px,calc(100dvh-180px))]', preview ? 'h-[min(56dvh,440px)] lg:h-[min(640px,calc(100dvh-232px))]' : 'h-[min(32dvh,260px)]')}>
      <video ref={player} src={src} controls={!preview} playsInline preload="metadata" aria-label={render?.title ?? 'Uploaded video'}
        className="size-full rounded-lg bg-black object-contain"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
        onLoadedMetadata={({ currentTarget: v }) => setMetadata(`${v.videoWidth} × ${v.videoHeight} · MP4 · ${clock(v.duration)}`)}
        onError={() => setError('Video unavailable. Check the preview before publishing.')} />
      {preview && <>
        <Overlay preview={preview} />
        <button type="button" aria-label={playing ? 'Pause video' : 'Play video'} onClick={() => (playing ? player.current?.pause() : void player.current?.play())}
          className="group absolute inset-0 grid place-items-center rounded-lg focus-visible:ring-3 focus-visible:ring-ring">
          {!playing && <span className="grid size-14 place-items-center rounded-full bg-black/45 text-white group-hover:bg-black/60"><Play className="ml-1 fill-current" /></span>}
        </button>
      </>}
    </div>
      : <div className="flex max-w-[340px] flex-col items-center gap-3 text-center text-muted-foreground" aria-live="polite">
          <Clapperboard size={20} />Choose a video to preview it here.
        </div>}
    {metadata && <p className="text-muted-foreground">{metadata}{source?.kind === 'upload' && source.bytes !== null && ` · ${(source.bytes / 1048576).toFixed(1)} MB`}</p>}
    {error && <p role="alert" className="max-w-full text-center wrap-anywhere text-destructive">{error}</p>}
  </aside>;
}
