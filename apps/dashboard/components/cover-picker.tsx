'use client';

import { Image as ImageIcon, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { MAX_COVER_BYTES, uploadCover } from '../app/publishing/new/upload';
import { clock } from '../lib/format';
import { cn } from '../lib/utils';
import { Message } from './bits';
import { Button } from './ui/button';

type Props = {
  video: string; value: Cover | null; onChange: (cover: Cover | null) => void;
  /** Told while a cover is on its way, when saving the post would miss it. */
  onBusy?: (busy: boolean) => void;
};

/** A stored JPEG. `ms` is the moment in the video it shows, or null for an image of its own. */
export type Cover = { uploadId: string; url: string; ms: number | null };

const [WIDTH, HEIGHT] = [1080, 1920];
// Its own address, because the browser may have kept a copy from the preview that can't be read.
const readable = (video: string) => /^https?:/.test(video) ? `${video}${video.includes('?') ? '&' : '?'}cover` : video;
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

/** Stores covers one after another, and hands over the last one asked for. With `keep` also once the picker is gone. */
function useSaving({ onChange, onBusy }: Pick<Props, 'onChange' | 'onBusy'>, keep = false) {
  const [blocked, setBlocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const latest = useRef(0);
  useEffect(() => () => { if (!keep) latest.current = -1; }, [keep]);

  async function save(draw: () => Promise<{ image: Blob; ms: number | null }>) {
    const turn = ++latest.current;
    setSaving(true);
    onBusy?.(true);
    setError('');
    try {
      const { image, ms } = await draw();
      // The video may have been swapped for another one meanwhile, or another moment picked.
      if (turn !== latest.current) return false;
      const { id, path } = await uploadCover(image);
      if (turn !== latest.current) return false;
      onChange({ uploadId: id, url: path, ms });
      return true;
    } catch (e) {
      if ((e as Error).name === 'SecurityError') setBlocked(true);
      else if (turn === latest.current) setError(e instanceof Error ? e.message : 'The cover could not be saved. Try again.');
      return false;
    } finally {
      if (turn === latest.current || latest.current === -1) {
        setSaving(false);
        onBusy?.(false);
      }
    }
  }
  const saveImage = (file: File) => save(async () => {
    const image = await createImageBitmap(file).catch(() => { throw new Error('That image couldn’t be read. Choose a JPEG or PNG.'); });
    return { image: await jpeg(image, image.width, image.height), ms: null };
  });
  /** Forgets a cover still on its way. */
  const drop = () => {
    latest.current++;
    setSaving(false);
    onBusy?.(false);
  };
  return { blocked, setBlocked, saving, error, save, saveImage, drop };
}

type FrameReader = {
  /** How long the video is, once it can be read. */
  ready: Promise<number>;
  at: <T>(seconds: number, draw: (video: HTMLVideoElement) => T | Promise<T>) => Promise<T>;
  close: () => void;
};

/** A hidden player that only gives frames, one at a time and in the order asked. */
function frameReader(src: string): FrameReader {
  const video = Object.assign(document.createElement('video'), { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto' });
  const happens = (event: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    video.addEventListener(event, () => resolve(), { once: true });
    video.addEventListener('error', reject, { once: true });
    setTimeout(reject, 15_000);
    return promise;
  };
  const loaded = happens('loadedmetadata');
  video.src = src;
  const ready = loaded.then(async () => {
    // Phones load no picture until the video plays.
    await Promise.race([video.play().catch(() => {}), happens('playing').catch(() => {})]);
    video.pause();
    return video.duration;
  });
  let last: Promise<unknown> = ready;
  return {
    ready,
    at(seconds, draw) {
      const turn = last.catch(() => {}).then(async () => {
        await ready;
        if (Math.abs(video.currentTime - seconds) > 0.001) {
          const seeked = happens('seeked');
          video.currentTime = seconds;
          await seeked;
        }
        return draw(video);
      });
      last = turn;
      return turn;
    },
    close() {
      video.removeAttribute('src');
      video.load();
    },
  };
}

const FRAMES = 11;
// Twice the size they are shown at.
const [FRAME_WIDTH, FRAME_HEIGHT] = [110, 176];

/** The whole video as a strip of frames to drag along. Letting go makes the chosen one the cover. Give it a `key` of the video. */
export function CoverFilm({ video, value, note, onChange, onBusy, onSeek }: Props & {
  /** Said beside a chosen cover. */
  note?: string;
  /** Told the moment while it is dragged, so a preview can follow. */
  onSeek?: (seconds: number) => void;
}) {
  const [duration, setDuration] = useState(0);
  const [frames, setFrames] = useState<string[]>([]);
  // Null until someone picks a moment.
  const [at, setAt] = useState(value?.ms != null ? value.ms / 1000 : null);
  const { blocked, setBlocked, saving, error, save, saveImage, drop } = useSaving({ onChange, onBusy }, true);
  const reader = useRef<FrameReader>(null);
  /** The moment to store once dragging stops. */
  const waiting = useRef<{ timer: number; store: () => Promise<unknown> }>(null);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let gone = false;
    const made = reader.current = frameReader(readable(video));
    void (async () => {
      const length = await made.ready;
      if (gone) return;
      setDuration(length);
      const canvas = Object.assign(document.createElement('canvas'), { width: FRAME_WIDTH, height: FRAME_HEIGHT });
      for (let i = 0; i < FRAMES && !gone; i++) {
        const image = await made.at((i + 0.5) / FRAMES * length, v => {
          const scale = Math.max(FRAME_WIDTH / v.videoWidth, FRAME_HEIGHT / v.videoHeight), w = v.videoWidth * scale, h = v.videoHeight * scale;
          canvas.getContext('2d')!.drawImage(v, (FRAME_WIDTH - w) / 2, (FRAME_HEIGHT - h) / 2, w, h);
          return canvas.toDataURL('image/jpeg', 0.7);
        });
        if (!gone) setFrames(list => [...list, image]);
      }
    })().catch(() => { if (!gone) setBlocked(true); });
    return () => {
      gone = true;
      setFrames([]);
      // Someone went on to the next video right after picking a moment.
      const store = waiting.current?.store;
      forget();
      void (store?.() ?? Promise.resolve()).finally(made.close);
    };
  }, [video, setBlocked]);

  function forget() {
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = null;
  }
  function choose(seconds: number) {
    const from = reader.current!;
    const store = () => save(() => from.at(seconds, async v => ({ image: await jpeg(v, v.videoWidth, v.videoHeight), ms: Math.round(seconds * 1000) })));
    setAt(seconds);
    onSeek?.(seconds);
    onBusy?.(true);
    // Dragging passes many moments, and only the last one is worth storing.
    forget();
    waiting.current = { store, timer: window.setTimeout(() => {
      waiting.current = null;
      void store();
    }, 400) };
  }
  const share = at === null || !duration ? 0 : at / duration;
  const own = value && value.ms === null;
  return <section aria-label="Cover" className="flex w-full flex-col gap-2">
    {!blocked && <div className="relative h-16 rounded-md has-focus-visible:ring-3 has-focus-visible:ring-ring/50 md:h-20">
      <div aria-hidden className={cn('flex h-full overflow-hidden rounded-md bg-muted', (at !== null || own) && '[&>img]:opacity-45')}>
        {frames.map((frame, i) => <img key={i} src={frame} alt="" className="h-full min-w-0 object-cover" style={{ width: `${100 / FRAMES}%` }} />)}
      </div>
      {at !== null && !own && frames.length > 0 && <span aria-hidden className="pointer-events-none absolute -inset-y-0.5 overflow-hidden rounded-md border-2 border-foreground"
        style={{ width: `${100 / FRAMES}%`, left: `${share * (100 - 100 / FRAMES)}%` }}>
        <img src={frames[Math.min(frames.length - 1, Math.floor(share * FRAMES))]} alt="" className="size-full object-cover" />
      </span>}
      <input type="range" aria-label="Cover, a moment in the video" min={0} max={Math.max(0, duration - 0.05)} step={0.05} value={at ?? 0} disabled={!duration} aria-valuetext={clock(at ?? 0)}
        className="absolute inset-0 size-full cursor-ew-resize opacity-0 disabled:cursor-default" onChange={e => choose(Number(e.target.value))} />
    </div>}
    <div className="flex min-h-(--control) flex-wrap items-center gap-x-2 gap-y-1">
      <h2 className="font-medium">Cover</h2>
      <p className="min-w-0 flex-1 text-muted-foreground tabular-nums">{blocked ? BLOCKED : own ? 'Your image' : at === null ? 'Drag to pick a frame' : `${clock(at)} of ${clock(duration)}`}</p>
      {saving && <LoaderCircle size={14} role="img" aria-label="Saving the cover" className="animate-spin text-muted-foreground" />}
      {(value || at !== null) && <Button variant="ghost" onClick={() => { forget(); drop(); setAt(null); onChange(null); }}>Remove</Button>}
      <Button variant="ghost" className="-mr-2.5" onClick={() => picker.current?.click()}><ImageIcon />Upload image</Button>
      <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        forget();
        setAt(null);
        void saveImage(file);
      }} />
    </div>
    {value && note && <p className="text-muted-foreground">{note}</p>}
    <Message>{error}</Message>
  </section>;
}

export const COVER_NOTE = 'YouTube only takes covers from accounts with a verified phone number.';
/** Only for a cover that is an image of its own. */
export const TIKTOK_COVER_NOTE = 'TikTok only takes a moment of the video as its cover, so your image isn’t used there.';

export function CoverPicker({ video, value, onChange, onBusy }: Props) {
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState(0);
  const [at, setAt] = useState((value?.ms ?? 0) / 1000);
  const player = useRef<HTMLVideoElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const { blocked, setBlocked, saving, error, save, saveImage } = useSaving({ onChange, onBusy });
  const done = (saved: boolean) => { if (saved) setOpen(false); };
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
  }).then(done);

  return <section className="border-t pt-5">
    <div className="flex flex-wrap items-center gap-3">
      {value ? <img src={value.url} alt="Chosen cover" className="h-14 w-8 rounded-md bg-muted object-cover" />
        : <ImageIcon size={16} aria-hidden className="hidden text-muted-foreground sm:block" />}
      <div className="min-w-40 flex-1"><h2 className="font-medium">Cover</h2>
        <p className="text-muted-foreground">{!value ? 'What people see before the video plays.' : value.ms === null ? 'Your image' : `The video at ${clock(value.ms / 1000)}`}</p></div>
      {value && <Button variant="ghost" disabled={saving} onClick={() => onChange(null)}>Remove</Button>}
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : value ? 'Change cover' : 'Choose cover'}</Button>
    </div>
    {open && <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
      {!blocked && <video ref={player} src={readable(video)} crossOrigin="anonymous" muted playsInline preload="auto" aria-label="The chosen moment"
        className="aspect-[9/16] h-60 self-center rounded-lg bg-black object-contain sm:self-auto"
        onLoadedMetadata={({ currentTarget: v }) => {
          setDuration(v.duration);
          v.currentTime = Math.min(at, v.duration);
        }}
        onError={() => setBlocked(true)} />}
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {blocked ? <p role="status" className="text-muted-foreground">{BLOCKED}</p> : <label className="block">
          <span className="flex justify-between gap-2 font-medium">Moment in the video<span className="font-normal text-muted-foreground tabular-nums">{clock(at)} / {clock(duration)}</span></span>
          <input type="range" min={0} max={duration} step={0.05} value={at} disabled={!duration || saving} aria-valuetext={clock(at)} className="mt-2 h-6 w-full accent-primary"
            onChange={e => {
              setAt(Number(e.target.value));
              player.current!.currentTime = Number(e.target.value);
            }} />
        </label>}
        <div className="flex flex-wrap items-center gap-2">
          {!blocked && <Button variant="secondary" disabled={!duration || saving} aria-busy={saving} onClick={() => void saveFrame()}>{saving && <LoaderCircle className="animate-spin" />}Use this frame</Button>}
          <Button variant="outline" disabled={saving} onClick={() => picker.current?.click()}>Upload an image</Button>
          <input ref={picker} type="file" accept="image/jpeg,image/png" hidden onChange={e => {
            const file = e.target.files?.[0];
            if (file) void saveImage(file).then(done);
            e.target.value = '';
          }} />
        </div>
        <p className="text-muted-foreground">{COVER_NOTE}</p>
        <Message>{error}</Message>
      </div>
    </div>}
  </section>;
}
