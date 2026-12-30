import { Check } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef } from 'react';
import { PlatformIcon } from '../../../components/platform-icon';
import { Button } from '@/components/ui/button';
import { count, platform } from '../../../lib/format';
import { wall } from '../../../lib/slots';
import type { Composed, Row, Sent } from './plan';
import { Thumb } from './row';
import { timeLabel } from './when';

/** What was sent, as it looked then. `posts` counts every channel and every repeat. */
export type Delivered = Sent & { row: Row; composed: Composed; posts: number };

/** '3 posts scheduled' for one video, '4 videos scheduled, 1 video saved as a draft' for several. */
export function receipt(sent: Delivered[], canPublish: boolean) {
  const part = (some: Delivered[], word: string, unit = '') => {
    const n = sent.length === 1 ? sent[0].posts : some.length;
    return some.length > 0 && `${count(n, sent.length === 1 ? 'post' : 'video')} ${word}${unit && (n === 1 ? ` as a ${unit}` : ` as ${unit}s`)}`;
  };
  if (!canPublish) return part(sent, 'sent for approval') || '';
  return [
    part(sent.filter(s => s.type === 'now'), 'publishing now'), part(sent.filter(s => s.type === 'schedule'), 'scheduled'), part(sent.filter(s => s.type === 'draft'), 'saved', 'draft'),
  ].filter(Boolean).join(', ');
}

/** The end of Compose, once the server has everything. `children` go below. */
export function Success({ sent, zone, now, canPublish, onNew, children }: {
  sent: Delivered[]; zone: string; now: number; canPublish: boolean; onNew: () => void; children?: React.ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  // The button that was pressed is gone.
  useEffect(() => heading.current?.focus(), []);
  const listed = sent.toSorted((a, b) => a.at - b.at), dated = listed.filter(s => s.type !== 'draft');
  const next = !canPublish ? 'An editor or the owner has to approve this before it goes out.'
    : !dated.length ? 'Nothing goes out until you schedule it.'
    : dated.every(s => s.type === 'now') ? 'This takes a minute or two.' : 'You can still change everything in Publishing.';
  return <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
    <div className="mx-auto flex w-full max-w-xl flex-col items-center px-4 py-12 text-center md:py-20">
      <span className="grid size-10 place-items-center rounded-lg bg-muted"><Check size={20} aria-hidden /></span>
      <h2 ref={heading} tabIndex={-1} className="mt-5 text-xl font-semibold tracking-tight text-balance outline-none">{receipt(sent, canPublish)}</h2>
      <p className="mt-1 text-balance text-muted-foreground">{next}</p>
      <ul className="mt-8 w-full border-t text-left">{listed.map(({ id, row, composed: { brand, shared, platforms, render }, type, at }) => <li key={id} className="flex items-center gap-3.5 border-b py-2.5">
        <Thumb row={row} preview={row.source?.kind === 'upload' ? row.source.path : render?.preview} className="h-13 w-[1.8125rem]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="truncate font-medium">{shared.title || row.file?.name || 'No title'}</p>
          <p className="flex items-center gap-2 text-muted-foreground">
            <span className="truncate">{brand?.name ?? 'No brand'}</span>
            <span className="flex shrink-0 items-center gap-1.5" role="img" aria-label={platforms.map(p => platform(p.key).name).join(', ')}>{platforms.map(p => <PlatformIcon key={p.key} identifier={p.key} size={14} />)}</span>
          </p>
        </div>
        <div className="flex max-w-1/2 shrink-0 flex-col items-end gap-0.5 text-right">
          <span>{type === 'now' ? 'Now' : type === 'draft' ? 'Draft' : timeLabel(at, zone, now)}</span>
          {type === 'schedule' && row.repeat && !render && <span className="text-muted-foreground">Repeats, {row.repeat.times} times</span>}
        </div>
      </li>)}</ul>
      <div className="mt-6 flex flex-wrap justify-center gap-2.5">
        <Button size="lg" nativeButton={false} render={<Link href={canPublish && dated.length ? `/publishing?day=${wall(dated[0].at, zone).slice(0, 10)}` : '/publishing?view=drafts'} />}>View in Publishing</Button>
        <Button size="lg" variant="outline" onClick={onNew}>New post</Button>
      </div>
    </div>
    {children}
  </div>;
}
