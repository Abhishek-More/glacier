import { Film, X } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Progress } from '../components/ui/progress';
import { MAX_VIDEOS, type Upload } from '../lib/chat';
import { uploadVideo } from './publishing/new/upload';

/** A video in the message box. `upload` is set once the file is stored; `src` is the local file until then. */
type Attachment = { key: string; name: string; src: string; progress: number; file?: File; upload?: Upload; error?: string };

const release = (list: Attachment[]) => list.forEach(a => { if (a.file) URL.revokeObjectURL(a.src); });

const stored = (uploads: Upload[]): Attachment[] => uploads.map(u => ({ key: u.id, name: u.name, src: u.url, progress: 1, upload: u }));

/** Starts with videos that are already stored. An upload keeps going while another page is open. */
export function useUploads(first: Upload[]) {
  const [list, setList] = useState(() => stored(first));
  const [problem, setProblem] = useState('');
  const running = useRef(new Map<string, AbortController>());
  // One file at a time: the server stages uploads in a small shared space.
  const line = useRef<Promise<void>>(Promise.resolve());

  const start = useCallback((key: string, file: File) => {
    const patch = (change: Partial<Attachment>) => setList(now => now.map(a => a.key === key ? { ...a, ...change } : a));
    const controller = new AbortController();
    running.current.set(key, controller);
    patch({ error: undefined, progress: 0 });
    line.current = line.current.then(async () => {
      if (controller.signal.aborted) return;
      try {
        const { id, path } = await uploadVideo(file, progress => patch({ progress }), controller.signal);
        patch({ upload: { id, name: file.name, url: path } });
      } catch (error) {
        if (!controller.signal.aborted) patch({ error: error instanceof Error ? error.message : 'Upload failed. Try again.' });
      } finally {
        running.current.delete(key);
      }
    });
  }, []);

  const add = (files: File[]) => {
    const room = MAX_VIDEOS - list.length;
    setProblem(files.length > room ? `Attach up to ${MAX_VIDEOS} videos to a message.` : '');
    const next = files.slice(0, room).map(file => ({ key: crypto.randomUUID(), name: file.name, src: URL.createObjectURL(file), progress: 0, file }));
    setList(now => [...now, ...next]);
    for (const { key, file } of next) start(key, file);
  };
  const remove = (item: Attachment) => {
    running.current.get(item.key)?.abort();
    release([item]);
    setProblem('');
    setList(now => now.filter(a => a.key !== item.key));
  };
  /** Empties the box, handing over what was in it. */
  const take = () => {
    running.current.forEach(controller => controller.abort());
    release(list);
    setProblem('');
    setList([]);
    return list.flatMap(a => a.upload ?? []);
  };
  /** Puts already stored videos back, to edit or resend them. */
  const restore = (uploads: Upload[]) => setList(now => [...stored(uploads), ...now]);
  return { list, problem, ready: list.every(a => a.upload), add, remove, take, restore, retry: (item: Attachment) => { if (item.file) start(item.key, item.file); } };
}
export type Uploads = ReturnType<typeof useUploads>;

export function Attachments({ uploads: { list, problem, remove, retry } }: { uploads: Uploads }) {
  if (!list.length && !problem) return null;
  return <div className="fade mb-2 space-y-2">
    {!!list.length && <ul aria-label="Attached videos" className="flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] @xl/main:flex-wrap">{list.map(a => <li key={a.key}
      className="flex w-56 shrink-0 items-center gap-3 rounded-2xl border p-2 text-sm leading-5">
      <span className="relative grid h-12 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        <Film size={16} aria-hidden /><video src={`${a.src}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="absolute inset-0 size-full object-cover" /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={a.name}>{a.name}</p>
        {a.error ? <p role="alert" className="text-[13px] leading-4.5 text-destructive">{a.error}{' '}
            <button type="button" className="font-medium underline" onClick={() => retry(a)}>Try again</button></p>
          : a.upload ? <p className="text-[13px] text-muted-foreground">Ready</p>
          : <><p className="text-[13px] text-muted-foreground tabular-nums">{a.progress === 1 ? 'Finishing' : a.progress ? `Uploading ${Math.round(a.progress * 100)}%` : 'Waiting to upload'}</p>
            <Progress aria-label={`Uploading ${a.name}`} value={Math.round(a.progress * 100)} className="mt-1" /></>}
      </div>
      <Button variant="ghost" size="icon-sm" className="self-start" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><X /></Button>
    </li>)}</ul>}
    {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
  </div>;
}
