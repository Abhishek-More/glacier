'use client';

import { Clapperboard, ExternalLink, Repeat2 } from 'lucide-react';
import Link from 'next/link';
import { useContext, useState } from 'react';
import { Empty } from '../../components/bits';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useWorkspaceZone } from '../../components/zone';
import { clock, compact, platform, zoneLabel } from '../../lib/format';
import type { Tag } from '../../lib/tags';
import { cn } from '../../lib/utils';
import type { Account, PostNumber, PostRow, Report } from './model';
import { span } from './range';
import { CURVE_COLORS, RetentionChart } from './retention';
import { HEAD, Identity, int, LG, Note, NUM, Pager, pct, Printing, ROW, usePage, useSort } from './table';

const MOST = CURVE_COLORS.length;
const seconds = (n: number | null) => n == null ? '–' : n < 60 ? `${n.toFixed(1)} s` : clock(n);
const watched = (n: number | null) => n == null ? '–' : n < 36_000 ? clock(n) : `${compact(n / 3600)} h`;
/** Paper fits this many. On screen the table scrolls sideways, so every number can be sorted by. */
const PRINTED = 6;
const COLUMNS: { key: PostNumber; label: string; text: (n: number | null) => string }[] = [
  { key: 'views', label: 'Views', text: int },
  { key: 'engagement', label: 'Engagement', text: pct },
  { key: 'likes', label: 'Likes', text: int },
  { key: 'comments', label: 'Comments', text: int },
  { key: 'shares', label: 'Shares', text: int },
  { key: 'percent', label: 'Avg. % viewed', text: pct },
  { key: 'saves', label: 'Saves', text: int },
  { key: 'reach', label: 'Reach', text: int },
  { key: 'follows', label: 'Follows', text: int },
  { key: 'watch', label: 'Watch time', text: watched },
  { key: 'average', label: 'Avg. watch', text: seconds },
  { key: 'skip', label: 'Skip rate', text: pct },
];
type Key = PostNumber | 'at';

const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const day = (at: number) => span({ from: utcDay(at), to: utcDay(at) });

export function Posts({ report, postCount, compose }: { report: Report; postCount: number; compose: boolean }) {
  const { posts, period } = report;
  const sort = useSort<Key>('at');
  const printing = useContext(Printing).on;
  const pages = usePage(sort.sort(posts), `${sort.key}|${sort.dir}`);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<PostRow | null>(null);
  if (!posts.length) return <Empty>No posts {report.filter.tag && 'with this tag '}published {period}.</Empty>;

  const accounts = new Map(report.accounts.map(a => [a.id, a]));
  const columns = COLUMNS.filter(c => posts.some(p => p[c.key] != null)).slice(0, printing ? PRINTED : undefined);
  const chosen = picked.flatMap(id => posts.find(p => p.id === id && p.curve) ?? []);
  const curves = posts.some(p => p.curve);
  const pick = (post: PostRow) => curves && <Checkbox checked={picked.includes(post.id)} aria-label={`Compare retention of ${post.title}`}
    disabled={!post.curve || (chosen.length === MOST && !picked.includes(post.id))} title={post.curve ? undefined : 'No retention curve'}
    onCheckedChange={on => setPicked(on ? [...chosen.map(p => p.id), post.id] : picked.filter(id => id !== post.id))} className="z-20 print:hidden" />;
  const account = (post: PostRow) => accounts.get(post.channelId);
  const sub = (post: PostRow) => {
    const a = account(post);
    return `${a ? `${a.name}, ${platform(a.identifier).name}` : 'Unknown channel'} · ${day(post.at)}`;
  };
  const status = (post: PostRow) => [post.outside && 'Posted outside Glacier', post.checked && `checked ${post.checked}`].filter(Boolean).join(' · ');
  const extra = columns.find(c => c.key === sort.key && !['views', 'likes', 'engagement'].includes(c.key));

  return (
    <>
      {chosen.length > 0 && <div className="border-b px-4 py-4 @2xl:px-5">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h3 className="font-semibold">Viewers still watching{chosen.length < MOST && <span className="font-normal text-muted-foreground print:hidden"> · pick up to {MOST - chosen.length} more</span>}</h3>
          <Button variant="ghost" size="sm" onClick={() => setPicked([])} className="print:hidden">Clear</Button>
        </div>
        <RetentionChart curves={chosen.map((p, i) => ({ id: p.id, name: `${p.title} (${platform(account(p)?.identifier ?? '').name})`, color: CURVE_COLORS[i], values: p.curve! }))} />
      </div>}
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead className="sticky left-0 z-10 bg-sidebar">Post</TableHead>
              {accounts.size > 1 && <TableHead className={LG}>Channel</TableHead>}
              {sort.th('at', 'Published', LG)}
              {columns.map(c => sort.th(c.key, c.label))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.shown.map(p => {
              const a = account(p);
              return (
                <TableRow key={p.id} className={cn(ROW, 'hover:bg-transparent')}>
                  {/* Stays in view while the numbers scroll. */}
                  <TableCell className="sticky left-0 z-10 w-full bg-background">
                    <div className="flex w-60 items-center gap-3 @5xl:w-72">
                      {pick(p)}
                      <Thumb post={p} />
                      <div className="min-w-0">
                        <Title post={p} onOpen={setOpen} />
                        <p className="truncate text-xs text-muted-foreground @4xl:hidden">{sub(p)}</p>
                        {status(p) && <p className="truncate text-xs text-muted-foreground">{status(p)}</p>}
                      </div>
                    </div>
                  </TableCell>
                  {accounts.size > 1 && <TableCell className={cn(LG, 'max-w-44')}>{a ? <Identity name={a.name} identifier={a.identifier} /> : '–'}</TableCell>}
                  <TableCell className={cn(NUM, LG)}>{day(p.at)}</TableCell>
                  {columns.map(c => <TableCell key={c.key} className={cn(NUM, c.key === 'views' && 'font-semibold')}>{c.text(p[c.key])}</TableCell>)}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="@2xl:hidden">
        <div className="flex items-center justify-between gap-3 border-b px-4 py-2 text-[13px] text-muted-foreground print:hidden">
          <span>Sort by</span>
          <NativeSelect aria-label="Sort posts" value={sort.key} onChange={e => sort.set([e.target.value as Key, 1])} className="text-foreground">
            <NativeSelectOption value="at">Newest</NativeSelectOption>
            {columns.map(c => <NativeSelectOption key={c.key} value={c.key}>{c.label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <ul className="divide-y px-4">
          {pages.shown.map(p => (
            <li key={p.id} className="relative flex items-center gap-3 py-3">
              {pick(p)}
              <Thumb post={p} />
              <div className="min-w-0 flex-1">
                <Title post={p} onOpen={setOpen} />
                <p className="truncate text-xs text-muted-foreground">{sub(p)}{p.outside && ' · outside Glacier'}</p>
                <p className="truncate text-xs text-muted-foreground tabular-nums">
                  {compact(p.views)} views · {compact(p.likes)} likes · {extra ? `${extra.label.toLowerCase()} ${extra.text(p[extra.key])}` : `${pct(p.engagement)} engagement`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <Note>
        <p>
          All-time numbers for posts published {period}. Engagement is likes and comments per view.
          {postCount > posts.length && ` These are the ${posts.length} newest of ${postCount.toLocaleString('en-US')}. The CSV has them all.`}
        </p>
        <Pager pages={pages} noun="posts" />
      </Note>
      <PostDialog post={open} account={open && account(open)} tags={report.options.tags} compose={compose} onClose={() => setOpen(null)} />
    </>
  );
}

function PostDialog({ post, account, tags, compose, onClose }: { post: PostRow | null; account?: Account | null; tags: Tag[]; compose: boolean; onClose: () => void }) {
  const timeZone = useWorkspaceZone();
  return <Dialog open={!!post} onOpenChange={open => !open && onClose()}>
    {post && <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
      <div className="flex min-w-0 gap-3 pr-8">
        <Thumb post={post} />
        <div className="min-w-0">
          <DialogTitle className="leading-snug [overflow-wrap:anywhere]">{post.title}</DialogTitle>
          <DialogDescription className="mt-1">
            {account && `${account.name} on ${platform(account.identifier).name}, `}
            {new Date(post.at).toLocaleString('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' })}, {zoneLabel(timeZone)}
            {post.outside && '. Posted outside Glacier'}
          </DialogDescription>
          {post.tags.length > 0 && <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-1.5">
            {tags.filter(t => post.tags.includes(t.id)).map(t => <li key={t.id} className="flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs">
              <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--chart-${t.color})` }} />{t.name}
            </li>)}
          </ul>}
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 tabular-nums @container sm:grid-cols-4">
        {/* The first four are on every platform, so a gap there is worth showing. */}
        {COLUMNS.filter((c, i) => i < 4 || post[c.key] != null).map(c => <div key={c.key}>
          <dt className="text-xs text-muted-foreground">{c.label}</dt>
          <dd className="text-lg font-semibold tracking-tight">{c.text(post[c.key])}</dd>
        </div>)}
      </dl>
      <p className="text-xs text-muted-foreground">{post.checked ? `All-time numbers, checked ${post.checked}.` : 'No numbers collected for this post yet.'}</p>
      {post.curve && <div className="border-t pt-4">
        <h3 className="mb-3 font-semibold">Viewers still watching</h3>
        <RetentionChart curves={[{ id: post.id, name: 'This post', color: CURVE_COLORS[0], values: post.curve }]} />
      </div>}
      <div className="flex flex-wrap gap-2 border-t pt-4 empty:hidden">
        {post.url && <Button variant="outline" nativeButton={false} render={<a href={post.url} target="_blank" rel="noreferrer" />}><ExternalLink />Open {account ? `on ${platform(account.identifier).name}` : 'post'}</Button>}
        {compose && !post.outside && <Button variant="outline" nativeButton={false} render={<Link href={`/publishing/new?from=${encodeURIComponent(post.id)}`} />}><Repeat2 />Post again</Button>}
        {post.library && <Button variant="outline" nativeButton={false} render={<Link href={post.library} />}><Clapperboard />Video library</Button>}
      </div>
    </DialogContent>}
  </Dialog>;
}

function Title({ post, onOpen }: { post: PostRow; onOpen: (post: PostRow) => void }) {
  return <button type="button" title={post.title} onClick={() => onOpen(post)}
    className="block max-w-full truncate rounded-sm text-left font-medium outline-none after:absolute after:inset-0 hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50">
    {post.title}
  </button>;
}

function Thumb({ post }: { post: PostRow }) {
  const printing = useContext(Printing).on;
  const [broken, setBroken] = useState(false);
  if (printing) return null;
  const fit = 'size-full object-cover';
  return <span className="flex h-10 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground @2xl:h-12">
    {post.video ? <video src={`${post.video}#t=0.5`} preload="metadata" muted playsInline aria-hidden className={fit} />
      // Instagram's picture links stop working after a while.
      : post.image && !broken ? <img src={post.image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={fit} />
      : <Clapperboard size={18} aria-hidden />}
  </span>;
}
