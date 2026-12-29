'use client';

import { Film } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../lib/utils';

const [WIDTH, HEIGHT] = [180, 240];
// A page can show hundreds of videos, and browsers only allow so many players at once. Each video is opened just long
// enough to copy one frame, a few at a time, and the picture is kept while the tab is open.
// Only for videos without a still: ones uploaded before stills were kept, or that the uploader's browser couldn't play.
const AT_ONCE = 4;
const frames = new Map<string, Promise<string | null>>();
const queue: (() => void)[] = [];
let running = 0;

async function turn<T>(work: () => Promise<T>) {
  if (running >= AT_ONCE) {
    const { promise, resolve } = Promise.withResolvers<void>();
    queue.push(resolve);
    await promise;
  }
  running++;
  try {
    return await work();
  } finally {
    running--;
    queue.shift()?.();
  }
}

/** A frame near the start as an image address, or null when the video can't be read. */
async function grab(src: string) {
  const video = Object.assign(document.createElement('video'), { crossOrigin: 'anonymous', muted: true, playsInline: true, preload: 'auto' });
  try {
    const ready = Promise.withResolvers<unknown>();
    const timeout = setTimeout(ready.reject, 15_000);
    video.onloadedmetadata = () => { video.currentTime = Math.min(0.5, video.duration / 2 || 0); };
    video.onseeked = ready.resolve;
    video.onerror = ready.reject;
    // Its own address, because the browser may have kept a copy from a player that can't be read.
    video.src = /^https?:/.test(src) ? `${src}${src.includes('?') ? '&' : '?'}still` : src;
    await ready.promise.finally(() => clearTimeout(timeout));
    const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
    const scale = Math.max(WIDTH / video.videoWidth, HEIGHT / video.videoHeight);
    const [w, h] = [video.videoWidth * scale, video.videoHeight * scale];
    canvas.getContext('2d')!.drawImage(video, (WIDTH - w) / 2, (HEIGHT - h) / 2, w, h);
    const { promise, resolve } = Promise.withResolvers<Blob | null>();
    canvas.toBlob(resolve, 'image/jpeg', 0.8);
    const image = await promise;
    return image && URL.createObjectURL(image);
  } catch {
    return null;
  } finally {
    // Frees the player at once instead of when the page next cleans up.
    video.removeAttribute('src');
    video.load();
  }
}

function frame(src: string) {
  let found = frames.get(src);
  if (!found) frames.set(src, found = turn(() => grab(src)));
  return found;
}

/** A still of a video: the one given, or a frame of its file once it scrolls near. Decorative, so name the video beside it. */
export function Thumbnail({ still, file, className, children }: { still?: string | null; file?: string | null; className?: string; children?: React.ReactNode }) {
  const box = useRef<HTMLSpanElement>(null);
  const [made, setMade] = useState<{ file: string; image: string | null } | null>(null);
  const [broken, setBroken] = useState<string | null>(null);
  useEffect(() => {
    if (still || !file) return;
    let gone = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      void frame(file).then(image => { if (!gone) setMade({ file, image }); });
    }, { rootMargin: '200px' });
    observer.observe(box.current!);
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [still, file]);
  const image = still ?? (made?.file === file ? made?.image : null);
  // Storage that doesn't let this page read its files still plays them.
  const play = !still && file && made?.file === file && !made.image && broken !== file;
  return <span ref={box} aria-hidden className={cn('relative block shrink-0 overflow-hidden rounded-md bg-foreground/10', className)}>
    {image ? <img src={image} alt="" loading="lazy" className="absolute inset-0 size-full object-cover" />
      : play ? <video src={`${file}#t=0.5`} muted playsInline preload="metadata" tabIndex={-1} onError={() => setBroken(file)} className="pointer-events-none absolute inset-0 size-full object-cover" />
      : <Film className="absolute inset-0 m-auto size-4 text-muted-foreground/60" />}
    {children}
  </span>;
}
