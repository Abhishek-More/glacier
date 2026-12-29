'use client';

import { Clapperboard, ExternalLink, Repeat2 } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useContext, useEffect, useState } from 'react';
import { Empty } from '../../components/bits';
import { Loading } from '../../components/loading';
import { Button } from '../../components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../../components/ui/dialog';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { useWorkspaceZone } from '../../components/zone';
import { clock, compact, platform, zoneLabel } from '../../lib/format';
import { cn } from '../../lib/utils';
import { sortVideos, type PageReport, type PostDetail, type PostNumber, type VideoOrder, type VideoRow } from './model';
import { address, span } from './range';
import { RetentionChart } from './retention';
import { HEAD, int, More, Note, NUM, Pager, pct, Printing, ROW, useMore, usePage, useSort } from './table';

const seconds = (n: number | null) => n == null ? '–' : n < 60 ? `${n.toFixed(1)} s` : clock(n);
const watched = (n: number | null) => n == null ? '–' : n < 36_000 ? clock(n) : `${compact(n / 3600)} h`;
const NUMBERS: { key: PostNumber; label: string; text: (n: number | null) => string }[] = [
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
type Key = 'at' | 'views';
const SORTS = { 'at|1': 'Newest first', 'at|-1': 'Oldest first', 'views|1': 'Most views', 'views|-1': 'Fewest views' };

const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const day = (at: number) => span({ from: utcDay(at), to: utcDay(at) });

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * The first `needed` of all videos in this order. The page comes with the newest ones. When there are more, the server sorts,
 * and the rest arrives as someone gets to it.
 */
function useVideos(newest: VideoRow[], total: number, { key, dir }: VideoOrder, needed: number) {
  const params = useSearchParams();
  const query = address(params, { view: null, key, dir: String(dir) }).split('?')[1];
  const [loaded, setLoaded] = useState<{ query: string; rows: VideoRow[]; done: boolean; failed: boolean }>();
  const here = loaded?.query === query ? loaded : null;
  const all = newest.length >= total;
  const start = key === 'at' && dir === 1 ? newest : [];
  const rows = all ? sortVideos(newest, { key, dir }) : here?.rows ?? start;
  const missing = !all && !here?.done && rows.length < Math.min(needed, total);
  const failed = !!here?.failed;
  const offset = rows.length;
  useEffect(() => {
    if (!missing || failed) return;
    const stop = new AbortController();
    const before = rows;
    fetchJson<VideoRow[]>(`/analytics/videos?${query}&offset=${offset}`, stop.signal).then(
      found => {
        // A video that went out since would push one it already has into the next piece.
        const known = new Set(before.map(v => v.id));
        setLoaded({ query, rows: [...before, ...found.filter(v => !known.has(v.id))], done: !found.length, failed: false });
      },
      () => { if (!stop.signal.aborted) setLoaded({ query, rows: before, done: false, failed: true }); },
    );
    return () => stop.abort();
    // `rows` only changes along with these.
  }, [missing, failed, query, offset]);
  return { rows, loading: missing && !failed, failed: missing && failed, retry: () => setLoaded(undefined) };
}

export function Videos({ report, videoCount, compose }: { report: PageReport; videoCount: number; compose: boolean }) {
  const { videos, period } = report;
  const sort = useSort<Key>('at');
  const order: VideoOrder = { key: sort.key, dir: sort.dir === 1 ? 1 : -1 };
  const sig = `${sort.key}|${sort.dir}`;
  const [needed, setNeeded] = useState(0);
  const { rows, loading, failed, retry } = useVideos(videos, videoCount, order, needed);
  const pages = usePage(rows, sig, videoCount);
  const more = useMore(rows, videoCount);
  const wanted = Math.max((pages.page + 1) * pages.size, more.size);
  if (needed !== wanted) setNeeded(wanted);
  const [open, setOpen] = useState<VideoRow | null>(null);
  if (!videos.length) return <Empty>No videos published {period}.</Empty>;
  return (
    <>
      <div className="hidden @2xl:block">
        <Table>
          <TableHeader>
            <TableRow className={HEAD}>
              <TableHead>Video</TableHead>
              {sort.th('at', 'Published')}
              {sort.th('views', 'Views')}
              <TableHead className="text-right">Engagement</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pages.shown.map(v => (
              <TableRow key={v.id} className={cn(ROW, '[&_td]:py-2')}>
                <TableCell className="w-full max-w-0">
                  <div className="flex items-center gap-3">
                    <Thumb video={v} />
                    <div className="min-w-0"><Title video={v} onOpen={setOpen} /><p className="truncate text-[13px] text-muted-foreground">{v.brand}</p></div>
                  </div>
                </TableCell>
                <TableCell className={NUM}>{day(v.at)}</TableCell>
                <TableCell className={cn(NUM, 'font-semibold')}>{int(v.views)}</TableCell>
                <TableCell className={NUM}>{pct(v.engagement)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="@2xl:hidden">
        <div className="flex items-center justify-between gap-3 py-2 text-[13px] text-muted-foreground print:hidden">
          <span>Views and engagement</span>
          <NativeSelect aria-label="Sort videos" value={sig} onChange={e => { const [key, dir] = e.target.value.split('|'); sort.set([key as Key, Number(dir)]); }} className="text-foreground">
            {Object.entries(SORTS).map(([key, label]) => <NativeSelectOption key={key} value={key}>{label}</NativeSelectOption>)}
          </NativeSelect>
        </div>
        <ul className="divide-y border-t">
          {more.shown.map(v => (
            <li key={v.id} className="relative flex items-center gap-3 py-2.5">
              <Thumb video={v} />
              <div className="min-w-0 flex-1"><Title video={v} onOpen={setOpen} /><p className="truncate text-[13px] text-muted-foreground">{v.brand}, {day(v.at)}</p></div>
              <div className="shrink-0 text-right tabular-nums">
                <div className="font-semibold">{compact(v.views)}</div>
                <div className="text-[13px] text-muted-foreground">{pct(v.engagement)}</div>
              </div>
            </li>
          ))}
        </ul>
        <More more={more} noun="videos" />
      </div>
      {loading && <p role="status" className="border-t py-3 text-center text-[13px] text-muted-foreground">Loading videos…</p>}
      {failed && <p role="alert" className="border-t py-2 text-center text-[13px]">These videos couldn’t be loaded. <Button variant="link" size="sm" onClick={retry}>Try again</Button></p>}
      <Note>
        <p>
          Views and engagement are all-time, added up across platforms.
        </p>
        <div className="hidden @2xl:block"><Pager pages={pages} noun="videos" /></div>
      </Note>
      <Dialog open={!!open} onOpenChange={next => !next && setOpen(null)}>
        {open && <Details key={open.id} video={open} report={report} compose={compose} />}
      </Dialog>
    </>
  );
}

/** Everything the platforms say about a video, one post at a time. */
function Details({ video, report, compose }: { video: VideoRow; report: PageReport; compose: boolean }) {
  const timeZone = useWorkspaceZone();
  const [id, setId] = useState(video.posts[0].id);
  const [posts, setPosts] = useState<PostDetail[] | 'failed'>();
  useEffect(() => {
    const stop = new AbortController();
    fetchJson<PostDetail[]>(`/analytics/posts?${new URLSearchParams(video.posts.map(p => ['id', p.id]))}`, stop.signal)
      .then(setPosts, () => { if (!stop.signal.aborted) setPosts('failed'); });
    return () => stop.abort();
  }, [video]);
  const post = Array.isArray(posts) ? posts.find(p => p.id === id) : undefined;
  const accountOf = (channelId: string) => report.accounts.find(a => a.id === channelId);
  const account = accountOf(video.posts.find(p => p.id === id)!.channelId);
  const platforms = video.posts.map(p => platform(accountOf(p.channelId)?.identifier ?? '').name);
  return <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
    <div className="flex min-w-0 gap-3 pr-8">
      <Thumb video={video} />
      <div className="min-w-0">
        <DialogTitle className="leading-snug [overflow-wrap:anywhere]">{video.title}</DialogTitle>
        <DialogDescription className="mt-1">
          {account && `${account.name} on ${platform(account.identifier).name}, `}
          {new Date(post?.at ?? video.at).toLocaleString('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'short' })}, {zoneLabel(timeZone)}
          {post?.outside && '. Posted outside Glacier'}
        </DialogDescription>
        {!!post?.tags.length && <ul aria-label="Tags" className="mt-2 flex flex-wrap gap-1.5">
          {report.options.tags.filter(t => post.tags.includes(t.id)).map(t => <li key={t.id} className="flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 text-xs">
            <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--chart-${t.color})` }} />{t.name}
          </li>)}
        </ul>}
      </div>
    </div>
    {video.posts.length > 1 && <RadioGroup variant="pills" aria-label="Post" value={id} onValueChange={next => setId(String(next))}>
      {video.posts.map((p, i) => <RadioGroupPill key={p.id} value={p.id} className="min-w-0">
        {/* Two accounts on one platform go by their names. */}
        <span className="truncate">{platforms.filter(name => name === platforms[i]).length > 1 ? accountOf(p.channelId)?.name : platforms[i]}</span>
      </RadioGroupPill>)}
    </RadioGroup>}
    {!posts ? <Loading className="min-h-40 border-t" />
      : !post ? <p role="status" className="grid min-h-40 place-items-center border-t text-muted-foreground">These numbers couldn’t be loaded.</p> : <>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t pt-4 tabular-nums sm:grid-cols-4">
      {/* The first four are on every platform, so a gap there is worth showing. */}
      {NUMBERS.filter((n, i) => i < 4 || post[n.key] != null).map(n => <div key={n.key}>
        <dt className="text-xs text-muted-foreground">{n.label}</dt>
        <dd className="text-lg font-semibold tracking-tight">{n.text(post[n.key])}</dd>
      </div>)}
    </dl>
    <p className="text-xs text-muted-foreground">{post.checked ? `All-time numbers, checked ${post.checked}.` : 'No numbers collected for this post yet.'}</p>
    {post.curve && <div className="border-t pt-4">
      <h3 className="mb-3 font-semibold">Viewers still watching</h3>
      <RetentionChart curve={post.curve} />
    </div>}
    <div className="flex flex-wrap gap-2 border-t pt-4 empty:hidden">
      {post.url && <Button variant="outline" nativeButton={false} render={<a href={post.url} target="_blank" rel="noreferrer" />}><ExternalLink />Open {account ? `on ${platform(account.identifier).name}` : 'post'}</Button>}
      {compose && !post.outside && <Button variant="outline" nativeButton={false} render={<Link href={`/publishing/new?from=${encodeURIComponent(post.id)}`} />}><Repeat2 />Post again</Button>}
      {post.library && <Button variant="outline" nativeButton={false} render={<Link href={post.library} />}><Clapperboard />Video library</Button>}
    </div>
    </>}
  </DialogContent>;
}

function Title({ video, onOpen }: { video: VideoRow; onOpen: (video: VideoRow) => void }) {
  return <button type="button" title={video.title} onClick={() => onOpen(video)}
    className="block max-w-full truncate rounded-sm text-left font-semibold outline-none after:absolute after:inset-0 hover:text-primary focus-visible:ring-3 focus-visible:ring-ring/50">
    {video.title}
  </button>;
}

function Thumb({ video: { video: file, image } }: { video: VideoRow }) {
  const printing = useContext(Printing);
  const [broken, setBroken] = useState(false);
  if (printing) return null;
  const fit = 'size-full object-cover';
  return <span className="flex h-12 w-9.5 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted text-muted-foreground">
    {file ? <video src={`${file}#t=0.5`} preload="metadata" muted playsInline aria-hidden className={fit} />
      // Instagram's picture links stop working after a while.
      : image && !broken ? <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} className={fit} />
      : <Clapperboard size={18} aria-hidden />}
  </span>;
}
