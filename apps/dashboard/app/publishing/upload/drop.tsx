'use client';

import { Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Message, StillBox } from '../../../components/bits';
import { Button } from '../../../components/ui/button';
import { Progress } from '../../../components/ui/progress';
import { cn } from '../../../lib/utils';
import { useUploads } from '../../chat-uploads';
import { MAX_UPLOAD_BYTES } from '../new/upload';

/** Only stores videos. The AI app finds them with list_uploads and posts them. */
export function Drop() {
  const { list, ready, add, remove, retry } = useUploads([], Infinity);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const uploading = list.some(a => !a.upload && !a.error);
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [uploading]);

  return <div className="mx-auto w-full max-w-xl space-y-5">
    <div className={cn('flex min-h-60 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input p-6 text-center', over && 'border-ring bg-muted')}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={e => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}>
      <Upload size={20} className="mb-2 text-muted-foreground" aria-hidden />
      <h2 className="text-xl font-semibold tracking-tight">Drop your videos here</h2>
      <p className="text-balance text-muted-foreground">MP4, up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB each. Nothing is posted yet.</p>
      <Button size="lg" className="mt-3" onClick={() => picker.current?.click()}>Choose videos</Button>
      <input ref={picker} type="file" multiple hidden accept="video/mp4,.mp4" onChange={e => { add([...e.target.files!]); e.target.value = ''; }} />
    </div>
    {list.length > 0 && <ul aria-label="Videos" className="divide-y border-y">{list.map(a => <li key={a.key} className="flex items-center gap-3 py-2.5">
      <StillBox src={a.src} className="h-12 w-9" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium" title={a.name}>{a.name}</p>
        {a.error ? <Message>{a.error}</Message> : a.upload ? <p className="text-muted-foreground">Uploaded</p>
          : <><p className="text-muted-foreground tabular-nums">{a.progress === 1 ? 'Finishing' : a.progress ? `Uploading ${Math.round(a.progress * 100)}%` : 'Waiting to upload'}</p>
            <Progress aria-label={`Uploading ${a.name}`} value={Math.round(a.progress * 100)} className="mt-1" /></>}
      </div>
      {a.error && <Button variant="outline" onClick={() => retry(a)}>Try again</Button>}
      {/* A stored one stays in Glacier for the app to find, so it can't be taken off here. */}
      {!a.upload && <Button variant="ghost" size="icon" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><X /></Button>}
    </li>)}</ul>}
    {list.length > 0 && (ready ? <Message ok>Done. Go back to your AI app and say what to post, for which brand and when.</Message>
      : uploading && <p className="text-muted-foreground">Keep this page open until everything is uploaded.</p>)}
  </div>;
}
