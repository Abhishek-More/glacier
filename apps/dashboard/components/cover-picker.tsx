'use client';

import { Image as ImageIcon, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MAX_COVER_BYTES, uploadCover } from '../app/publishing/new/upload';
import { clock } from '../lib/format';
import { Button } from './ui/button';

/** A stored JPEG. `ms` is the moment in the video it shows, or null for an image of its own. */
export type Cover = { uploadId: string; url: string; ms: number | null };

const [WIDTH, HEIGHT] = [1080, 1920];
const BLOCKED = 'Frames of this video can’t be read in your browser. Upload an image instead.';

/** Draws an image or a video frame as a JPEG that every platform takes. */
async function jpeg(source: CanvasImageSource, width: number, height: number) {
  const scale = Math.min(1, WIDTH / width, HEIGHT / height);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) });
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency, which would turn black.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.92, 0.8, 0.6, 0.4]) {
    const { promise, resolve } = Promise.withResolvers<Blob | null>();
    canvas.toBlob(resolve, 'image/jpeg', quality);
    const image = await promise;
    if (image && image.size <= MAX_COVER_BYTES) return image;
  }
  throw new Error('That image is too large. Choose another one.');
}

export function CoverPicker({ video, value, onChange, onBusy }: {
  video: string; value: Cover | null; onChange: (cover: Cover | null) => void;
  /** Told while a cover is on its way, when saving the post would miss it. */
  onBusy?: (busy: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState((value?.ms ?? 0) / 1000);
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const player = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => { shown.current = false; };
  }, []);
  // Its own address, because the browser may have kept a copy from the preview that can't be read.
  const src = /^https?:/.test(video) ? `${video}${video.includes('?') ? '&' : '?'}cover` : video;

  async function save(draw: () => Promise<{ image: Blob; ms: number | null }>) {
    setSaving(true);
    onBusy?.(true);
    setError('');
    try {
      const { image, ms } = await draw();
      const { id, path } = await uploadCover(image);
      // The video may have been swapped for another one meanwhile.
      if (!shown.current) return;
      onChange({ uploadId: id, url: path, ms });
      setOpen(false);
    } catch (e) {
      if ((e as Error).name === 'SecurityError') setBlocked(true);
      else setError(e instanceof Error ? e.message : 'The cover could not be saved. Try again.');
    } finally {
      setSaving(false);
      onBusy?.(false);
    }
  }
  const saveFrame = () => save(async () => {
    const v = player.current!;
    // Phones load no picture until the video plays.
    if (v.readyState < v.HAVE_CURRENT_DATA) {
      await v.play();
      v.pause();
    }
    if (v.seeking) {
      const { promise, resolve } = Promise.withResolvers<Event>();
      v.addEventListener('seeked', resolve, { once: true });
      await promise;
    }
    return { image: await jpeg(v, v.videoWidth, v.videoHeight), ms: Math.round(v.currentTime * 1000) };
  });
  const saveImage = (file: File) => save(async () => {
    const image = await createImageBitmap(file).catch(() => { throw new Error('That image couldn’t be read. Choose a JPEG or PNG.'); });
    return { image: await jpeg(image, image.width, image.height), ms: null };
  });

  return <section className="border-t pt-5">
    <div className="flex flex-wrap items-center gap-3">
      {value ? <img src={value.url} alt="Chosen cover" className="h-14 w-8 rounded-md bg-muted object-cover" />
        : <ImageIcon size={21} aria-hidden className="hidden text-muted-foreground sm:block" />}
      <div className="min-w-40 flex-1"><h2 className="font-[570]">Cover</h2>
        <p className="text-sm text-muted-foreground">{!value ? 'What people see before the video plays.' : value.ms === null ? 'Your image' : `The video at ${clock(value.ms / 1000)}`}</p></div>
      {value && <Button variant="ghost" disabled={saving} onClick={() => onChange(null)}>Remove</Button>}
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : value ? 'Change cover' : 'Choose cover'}</Button>
    </div>
    {open && <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
      {!blocked && <video ref={player} src={src} crossOrigin="anonymous" muted playsInline preload="auto" aria-label="The chosen moment"
        className="aspect-[9/16] h-60 self-center rounded-lg bg-black object-contain sm:self-auto"
        onLoadedMetadata={({ currentTarget: v }) => {
          setDuration(v.duration);
          v.currentTime = Math.min(at, v.duration);
        }}
        onError={() => setBlocked(true)} />}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {blocked ? <p role="status" className="text-sm text-muted-foreground">{BLOCKED}</p> : <label className="block text-sm">
          <span className="flex justify-between gap-2 font-medium">Moment in the video<span className="font-normal text-muted-foreground tabular-nums">{clock(at)} / {clock(duration)}</span></span>
          <input type="range" min={0} max={duration} step={0.05} value={at} disabled={!duration || saving} aria-valuetext={clock(at)} className="mt-2 h-6 w-full accent-primary"
            onChange={e => {
              setAt(Number(e.target.value));
              player.current!.currentTime = Number(e.target.value);
            }} />
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          {!blocked && <Button disabled={!duration || saving} aria-busy={saving} onClick={() => void saveFrame()}>{saving && <LoaderCircle className="animate-spin" />}Use this frame</Button>}
          <Button variant="outline" disabled={saving} onClick={() => picker.current?.click()}>Upload an image</Button>
          <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={e => {
            const file = e.target.files?.[0];
            if (file) void saveImage(file);
            e.target.value = '';
          }} />
        </div>
        <p className="text-sm text-muted-foreground">YouTube only takes covers from accounts with a verified phone number.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </div>
    </div>}
  </section>;
}
