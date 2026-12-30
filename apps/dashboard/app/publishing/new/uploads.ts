import { useCallback, useEffect, useRef, useState } from 'react';
import { frame, uploadVideo } from './upload';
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
  /** The file each row last began with, because a row can get another one. */
  const begun = useRef(new Map<string, File>());
  const running = useRef(new Map<string, AbortController>());

  function fillUp() {
    for (const { id, file } of latest.current) {
      if (running.current.size >= AT_ONCE) return;
      if (file && begun.current.get(id) !== file) void upload(id, file);
    }
  }
  async function upload(id: string, file: File) {
    const controller = new AbortController();
    const { signal } = controller;
    begun.current.set(id, file);
    running.current.set(id, controller);
    while (!signal.aborted) {
      try {
        const stored = await uploadVideo(file, fraction => setProgress(all => ({ ...all, [id]: fraction })), signal);
        change(id, { source: { kind: 'upload', id: stored.id, name: file.name, path: stored.path, bytes: file.size } });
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
    // Another file for this row may be uploading by now.
    if (running.current.get(id) === controller) running.current.delete(id);
    fillUp();
  }

  useEffect(() => {
    latest.current = rows;
    for (const [id, controller] of running.current) {
      if (rows.some(row => row.id === id && row.file === begun.current.get(id))) continue;
      controller.abort();
      running.current.delete(id);
      setProgress(({ [id]: _, ...rest }) => rest);
    }
    fillUp();
    // Only `rows` matters: everything else it reads is a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);
  useEffect(() => {
    const uploads = running.current;
    const files = begun.current;
    return () => {
      latest.current = [];
      // Next can bring this page back as it was, and they start over then.
      for (const [id, controller] of uploads) {
        controller.abort();
        files.delete(id);
      }
      uploads.clear();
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

/** Draws them one after another: browsers only keep so many videos open, and a list can hold more. Null when the browser can't play one. */
export async function drawStills(rows: Row[], change: Change) {
  for (const { id, file } of rows) if (file) change(id, { thumb: (await frame(file, WIDTH, HEIGHT))?.toDataURL('image/jpeg', 0.75) ?? null });
}
