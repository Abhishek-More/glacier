import { useCallback, useEffect, useRef, useState } from 'react';
import { uploadVideo } from '../new/upload';
import type { Row } from './plan';

export type Change = (id: string, patch: Partial<Row>) => void;

// The server stages 512 MB for a workspace, which is two of the largest videos.
const AT_ONCE = 2;
// ponytail: known by its words, because uploadVideo() doesn't pass on the status.
const BUSY = /^Another upload is in progress/;

/** Uploads the rows in order. A row that leaves the list stops uploading. Progress is by row id, from 0 to 1. */
export function useUploads(rows: Row[], change: Change) {
  const [progress, setProgress] = useState<Record<string, number>>({});
  const latest = useRef(rows);
  const begun = useRef(new Set<string>());
  const running = useRef(new Map<string, AbortController>());

  function fillUp() {
    for (const row of latest.current) {
      if (running.current.size >= AT_ONCE) return;
      if (!begun.current.has(row.id)) void upload(row);
    }
  }
  async function upload({ id, file }: Row) {
    const controller = new AbortController();
    const { signal } = controller;
    begun.current.add(id);
    running.current.set(id, controller);
    while (!signal.aborted) {
      try {
        const stored = await uploadVideo(file, fraction => setProgress(all => ({ ...all, [id]: fraction })), signal);
        change(id, { upload: stored.id });
        break;
      } catch (error) {
        if (signal.aborted) break;
        const message = error instanceof Error ? error.message : 'Upload failed. Try again.';
        if (!BUSY.test(message)) {
          change(id, { uploadError: message });
          break;
        }
        // Someone else in the workspace is uploading.
        const { promise, resolve } = Promise.withResolvers<void>();
        setTimeout(resolve, 5000);
        await promise;
      }
    }
    running.current.delete(id);
    fillUp();
  }

  useEffect(() => {
    latest.current = rows;
    for (const [id, controller] of running.current) if (!rows.some(row => row.id === id)) controller.abort();
    fillUp();
    // Only `rows` matters: everything else it reads is a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  useEffect(() => {
    const uploads = running.current;
    return () => {
      latest.current = [];
      for (const controller of uploads.values()) controller.abort();
    };
  }, []);

  const retry = useCallback((ids: string[]) => {
    setProgress(all => Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id))));
    for (const id of ids) {
      begun.current.delete(id);
      change(id, { uploadError: '' });
    }
  }, [change]);
  return { progress, retry };
}

// Twice the size it is shown at.
const [WIDTH, HEIGHT] = [96, 136];

/** A small picture of a video, or null when the browser can't play it. */
async function still(file: File) {
  const url = URL.createObjectURL(file);
  const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', src: url });
  const happens = (event: string) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    video.addEventListener(event, () => resolve(), { once: true });
    video.addEventListener('error', reject, { once: true });
    setTimeout(reject, 8000);
    return promise;
  };
  try {
    await happens('loadedmetadata');
    // Phones load no picture until the video plays.
    await Promise.race([video.play().catch(() => {}), happens('playing')]);
    video.pause();
    const seeked = happens('seeked');
    video.currentTime = Math.min(0.5, video.duration / 2);
    await seeked;
    const canvas = Object.assign(document.createElement('canvas'), { width: WIDTH, height: HEIGHT });
    const scale = Math.max(WIDTH / video.videoWidth, HEIGHT / video.videoHeight);
    const [width, height] = [video.videoWidth * scale, video.videoHeight * scale];
    canvas.getContext('2d')!.drawImage(video, (WIDTH - width) / 2, (HEIGHT - height) / 2, width, height);
    return canvas.toDataURL('image/jpeg', 0.75);
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Draws them one after another: browsers only keep so many videos open, and a list can hold more. */
export async function drawStills(rows: Row[], change: Change) {
  for (const row of rows) change(row.id, { thumb: await still(row.file) });
}
