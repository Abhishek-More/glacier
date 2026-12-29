'use client';

import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Copy, Ellipsis, LoaderCircle, MessageCircle, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type RefObject } from 'react';
import { Status } from '../../components/bits';
import { CoverPicker, type Cover } from '../../components/cover-picker';
import { PlatformIcon } from '../../components/platform-icon';
import { OPTION_BOX, OptionRow, PlatformOptions, type Extras } from '../../components/post-options';
import { TagPicker } from '../../components/tag-picker';
import { useWorkspaceZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupText, InputGroupTextarea } from '@/components/ui/input-group';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { platform, zoneLabel } from '../../lib/format';
import { splitTags, tagList } from '../../lib/hashtags';
import { editProblem, mayChange, textLimit, textProblem, type Operation } from '../../lib/post-rules';
import { instant, wall } from '../../lib/slots';
import { cn } from '../../lib/utils';
import { changePosts, saveVideo, type SaveInput } from './actions';
import { BrandMark, Platforms, VideoRow, type BoardProps, type Opened } from './board';
import { count, dayLabel, NO_BRAND, VIDEO_STATE, type BrandItem, type PostItem, type VideoItem } from './model';
import { Hashtags } from './new/hashtags';
import { RewriteMenu } from './new/rewrite';
import { uploadVideo } from './new/upload';

type Props = BoardProps & {
  opened: Opened; /** The days to switch between. */ days: string[]; phone: boolean; /** Set to open from the left, this far in. */ left?: number;
  onOpen: (next: Opened | null) => void; dirty: RefObject<boolean>; weekHref: (brand: string) => string;
};
type Ask = { title: string; body: string; button: string; destructive?: boolean; operation: Operation; posts: PostItem[]; then?: () => void };

/** One brand's day, and any of its videos, beside the calendar. */
export function Panel({ opened, days, phone, left, onOpen, dirty, weekHref, view, brands, videos, tags, editor, writer, canRewrite }: Props) {
  const router = useRouter();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [notice, setNotice] = useState('');
  // The page refreshes by itself. Someone typing keeps the video as they found it, and saving is compared with that.
  const [frozen, setFrozen] = useState<VideoItem | null>(null);
  const brand = brands.find(b => b.id === opened.brandId)!;
  const live = opened.post ? videos.find(v => v.posts.some(p => p.id === opened.post)) : undefined;
  const video = frozen?.posts.some(p => p.id === opened.post) ? frozen : live;
  const own = videos.filter(v => v.brandId === opened.brandId && v.day === opened.day);
  const back = view === 'drafts' || view === 'failed' ? null : { brandId: opened.brandId, day: opened.day };
  const at = days.indexOf(opened.day), next = video ? own.findIndex(v => v.key === video.key) : -1;
  const go = (to: Opened | null) => { setNotice(''); onOpen(to); };
  function done(message: string, to: Opened | null = back) {
    dirty.current = false;
    setFrozen(null);
    router.refresh();
    onOpen(to);
    setNotice(message);
  }
  const arrow = (label: string, to: Opened | undefined) => <Button variant="ghost" size="icon-lg" aria-label={label} disabled={!to} onClick={() => go(to!)}>{label.startsWith('Prev') ? <ChevronLeft /> : <ChevronRight />}</Button>;
  const postOf = (v?: VideoItem) => v && { brandId: v.brandId, day: v.day, post: v.posts[0].id };
  const dayOf = (d?: string) => (d ? { brandId: opened.brandId, day: d } : undefined);

  return <Sheet open modal={phone} disablePointerDismissal={!phone} onOpenChange={open => { if (!open) go(null); }}>
    <SheetContent side={phone ? 'bottom' : left === undefined ? 'right' : 'left'} showCloseButton={false} overlayClassName={phone ? undefined : 'hidden'} style={left === undefined ? undefined : { left }}
      className={cn('gap-0 overflow-hidden data-[side=bottom]:h-[92dvh] data-[side=bottom]:rounded-t-2xl md:inset-y-2! md:h-auto! md:rounded-xl md:border data-[side=right]:right-2 data-[side=left]:w-full data-[side=right]:w-full',
        video ? 'data-[side=left]:sm:max-w-[520px] data-[side=right]:sm:max-w-[520px]' : 'data-[side=left]:sm:max-w-[400px] data-[side=right]:sm:max-w-[400px]')}>
      <header className="flex min-h-16 shrink-0 items-center gap-2.5 px-4 py-2">
        {video && back && <Button variant="ghost" size="icon-lg" className="-ml-2" aria-label="Back to the day" onClick={() => go(back)}><ChevronLeft /></Button>}
        <BrandMark brand={brand} className={cn('rounded-lg text-base', video ? 'size-7 text-sm' : 'size-8')} />
        <div className="min-w-0 flex-1">
          <SheetTitle className="truncate text-base leading-5 font-semibold tracking-tight">{brand.name}</SheetTitle>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {video ? dayLabel(video.day, { weekday: 'short', month: 'short', day: 'numeric' }) : <><Platforms keys={brand.channels.map(c => c.identifier)} size={13} />{count(own.length, 'video')}</>}
          </p>
        </div>
        {video ? <Status tone={VIDEO_STATE[video.state][1]}>{VIDEO_STATE[video.state][0]}</Status>
          : view !== 'drafts' && view !== 'failed' && <Button variant="outline" nativeButton={false} render={<Link href={weekHref(brand.id)} />}>Open week<ArrowRight /></Button>}
        {video && back && <span className="flex">{arrow('Previous video', postOf(own[next - 1]))}{arrow('Next video', postOf(own[next + 1]))}</span>}
        <Button variant="ghost" size="icon-lg" className="-mr-2" aria-label="Close" onClick={() => go(null)}><X /></Button>
      </header>
      {notice && <p role="status" className="mb-3 shrink-0 bg-success/10 px-4 py-2.5 text-[13px] font-medium text-success">{notice}</p>}
      {video ? <VideoEditor key={video.posts.map(p => `${p.id}.${p.version}`).join()} video={video} brand={brand} tags={tags} editor={editor} writer={writer} canRewrite={canRewrite}
        onDirty={changed => {
          dirty.current = changed;
          setFrozen(changed ? video : null);
        }} onAsk={setAsk} onDone={done} /> : <>
        {days.length > 1 && <div role="group" aria-label="Day" className="flex shrink-0 items-center gap-1 border-b px-4 pb-3.5 max-md:justify-between">
          <span className="md:hidden">{arrow('Previous day', dayOf(days[at - 1]))}</span>
          <span className="font-medium md:hidden">{dayLabel(opened.day, { weekday: 'long', month: 'long', day: 'numeric' })}</span>
          <span className="md:hidden">{arrow('Next day', dayOf(days[at + 1]))}</span>
          {days.map(d => <button key={d} type="button" aria-pressed={d === opened.day} aria-label={dayLabel(d, { weekday: 'long', month: 'long', day: 'numeric' })} onClick={() => go(dayOf(d)!)}
            className={cn('hidden h-12 flex-1 cursor-pointer flex-col items-center justify-center rounded-[10px] bg-muted text-xs text-muted-foreground hover:text-foreground md:flex', d === opened.day && 'bg-primary text-primary-foreground hover:text-primary-foreground')}>
            {dayLabel(d, { weekday: 'short' })}<span className="text-[15px] leading-[18px] font-semibold text-foreground in-aria-pressed:text-primary-foreground">{Number(d.slice(-2))}</span>
          </button>)}
        </div>}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {editor && <Failures videos={own} onAsk={setAsk} />}
          {own.length ? <ul className="divide-y border-b">{own.map(v => <li key={v.key}><VideoRow video={v} onOpen={() => go(postOf(v)!)} /></li>)}</ul>
            : <p className="px-4 py-8 text-center text-muted-foreground">No videos on {dayLabel(opened.day, { weekday: 'long' })}.</p>}
          {writer && brand.id !== NO_BRAND && <Button variant="link" className="m-2 h-10" nativeButton={false} render={<Link href={`/publishing/add?brand=${brand.id}&day=${opened.day}`} />}>
            <Plus />Add videos to {dayLabel(opened.day, { weekday: 'long' })}</Button>}
        </div>
      </>}
    </SheetContent>
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} onDone={message => { setAsk(null); done(message); }} />}
  </Sheet>;
}

/** The same failures for a whole week, above its days. */
export function WeekFailures({ videos }: { videos: VideoItem[] }) {
  const router = useRouter();
  const [ask, setAsk] = useState<Ask | null>(null);
  return <div className="overflow-hidden rounded-xl empty:hidden [&>div:last-child]:border-b-0">
    <Failures videos={videos} onAsk={setAsk} />
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} onDone={() => { setAsk(null); router.refresh(); }} />}
  </div>;
}

/** Why videos failed, once for each platform and reason, with what fixes all of them. */
function Failures({ videos, onAsk }: { videos: VideoItem[]; onAsk: (ask: Ask) => void }) {
  const failed = videos.flatMap(v => v.posts.filter(p => p.state === 'ERROR'));
  return [...Map.groupBy(failed, p => `${platform(p.channel.identifier).name}|${p.error ?? ''}`)].map(([key, posts]) => {
    const name = key.slice(0, key.indexOf('|'));
    return <div key={key} role="status" className="@container border-b bg-destructive/10 px-4 py-3.5 text-[13px]"><div className="flex flex-col gap-2.5 @2xl:flex-row @2xl:items-center @2xl:justify-between">
      <p className="font-medium wrap-anywhere text-destructive">{count(posts.length, 'video')} failed on {name}. {posts[0].error}</p>
      <div className="flex shrink-0 flex-wrap gap-2"><FailedActions posts={posts} name={name} onAsk={onAsk} /></div>
    </div></div>;
  });
}

function FailedActions({ posts, name, onAsk }: { posts: PostItem[]; name: string; onAsk: (ask: Ask) => void }) {
  const started = posts.some(p => p.started), n = posts.length;
  return <>
    <Button variant="outline" className="bg-background" onClick={() => onAsk({
      title: 'Try again', button: 'Try again', operation: 'retry', posts,
      body: `Only ${name} is tried again.${started ? ' Glacier first checks whether it already went out.' : ''}`,
    })}>Try again</Button>
    {n === 1 && started && <Button variant="outline" className="bg-background" onClick={() => onAsk({
      title: 'Start over', button: 'Start over', operation: 'restart', posts, destructive: true,
      body: `This uploads a new copy to ${posts[0].channel.name}. Look at the channel first: if the video is there, it will be posted twice.`,
    })}>Start over</Button>}
    <Button variant="outline" className="bg-background" onClick={() => onAsk({
      title: `Skip ${name}`, button: `Skip ${name}`, operation: 'cancel', posts, destructive: true,
      body: `This removes the failed ${name} ${n === 1 ? 'post' : 'posts'}. Other channels stay as they are.${started ? ' Anything that reached the platform stays there.' : ''}`,
    })}>Skip {name}</Button>
  </>;
}

function Confirm({ ask, onClose, onDone }: { ask: Ask; onClose: () => void; onDone: (message: string) => void }) {
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const run = () => start(async () => {
    try {
      const result = await changePosts({ posts: ask.posts.map(({ id, version, date }) => ({ id, version, date })), operation: ask.operation });
      if (!result.ok) return setError(result.message);
      onDone(result.message);
    } catch {
      setError('The connection dropped before the change was confirmed. Refresh and check before trying again.');
    }
  });
  return <Dialog open onOpenChange={open => { if (!open && !pending) onClose(); }}>
    <DialogContent showCloseButton={false}>
      <DialogHeader><DialogTitle>{ask.title}</DialogTitle><DialogDescription>{ask.body}</DialogDescription></DialogHeader>
      {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[13px] text-destructive">{error}</p>}
      <DialogFooter>
        <DialogClose disabled={pending} render={<Button variant="outline" />}>Keep as is</DialogClose>
        <Button variant={ask.destructive ? 'destructive' : 'default'} disabled={pending} aria-busy={pending} onClick={run}>{pending && <LoaderCircle className="animate-spin" />}{ask.button}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

type Words = { title: string; body: string; hashtags: string; extras: Extras };
const wordsOf = ({ title, caption, visibility, madeWithAi, options }: PostItem): Words => {
  const { body, tags } = splitTags(caption);
  return { title, body, hashtags: tags, extras: { visibility, madeWithAi, options } };
};
const captionOf = ({ body, hashtags }: Words) => [body.trim(), tagList(hashtags, body).join(' ')].filter(Boolean).join('\n\n');
const isInstagram = (post: PostItem) => platform(post.channel.identifier).key === 'instagram';
/** An instant on the workspace's clock, as <input type="datetime-local"> takes it. */
const local = (at: number, zone: string) => wall(at, zone).slice(0, 16).replace(' ', 'T');

function VideoEditor({ video, brand, tags: allTags, editor, writer, canRewrite, onDirty, onAsk, onDone }: {
  video: VideoItem; brand: BrandItem; tags: BoardProps['tags']; editor: boolean; writer: boolean; canRewrite: boolean;
  onDirty: (dirty: boolean) => void; onAsk: (ask: Ask) => void; onDone: (message: string) => void;
}) {
  const zone = useWorkspaceZone();
  const { posts } = video;
  const mine = posts.filter(p => writer && mayChange(editor, p));
  // Anything else is out already, or may be.
  const open = mine.filter(p => !editProblem(p, true));
  const [start] = useState(() => {
    const words = Object.fromEntries(open.map(p => [p.id, wordsOf(p)]));
    return {
      words, at: local(open.length ? Math.min(...open.map(p => Date.parse(p.date))) : video.at, zone), firstComment: open.find(p => p.firstComment)?.firstComment ?? '',
      tags: [...new Set(posts.flatMap(p => p.tags.map(t => t.id)))], cover: undefined as Cover | null | undefined, file: null as { uploadId: string; url: string } | null,
    };
  });
  const [draft, setDraft] = useState(start);
  const [split, setSplit] = useState(() => new Set(open.map(p => p.caption)).size > 1 || new Set(open.filter(p => !isInstagram(p)).map(p => p.title)).size > 1);
  const [tab, setTab] = useState(open[0]?.id);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [saving, startSaving] = useTransition();
  const picker = useRef<HTMLInputElement>(null);
  const changed = JSON.stringify(draft) !== JSON.stringify(start);
  useEffect(() => {
    onDirty(changed);
    // Only when it flips: the parent makes a new function every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changed]);
  const url = draft.file?.url;
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const put = (change: Partial<typeof draft>) => { setError(''); setDraft(d => ({ ...d, ...change })); };
  /** Changes one post's words, or every post's while they share them. */
  const write = (change: Partial<Words>, only?: string) => put({
    words: Object.fromEntries(Object.entries(draft.words).map(([id, words]) => [id, only ? id === only ? { ...words, ...change } : words : { ...words, ...change }])),
  });
  const targets = split ? open.filter(p => p.id === tab) : open;
  const titled = targets.filter(p => !isInstagram(p));
  const shown = draft.words[(titled[0] ?? targets[0])?.id];
  const limit = Math.min(...targets.map(p => textLimit(p.channel.identifier)));
  const length = shown ? captionOf(shown).length : 0;
  const problem = open.map(p => textProblem(p.channel.identifier, p.channel.name, draft.words[p.id].title.trim(), captionOf(draft.words[p.id]))).find(Boolean)
    ?? (open.some(p => isInstagram(p) && tagList(draft.words[p.id].hashtags, draft.words[p.id].body).length + (draft.words[p.id].body.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 5) ? 'Instagram takes up to 5 hashtags.' : '');
  const drafts = open.filter(p => p.state === 'DRAFT'), queued = open.filter(p => p.state === 'QUEUE'), failed = posts.filter(p => p.state === 'ERROR');
  const approving = drafts.some(p => p.needsApproval);
  const removable = mine.filter(p => p.state !== 'PUBLISHED' && p.state !== 'PUBLISHING' && (editor || p.state === 'DRAFT'));

  async function replace(file?: File) {
    if (!file) return;
    setError('');
    setProgress(0);
    try {
      const { id } = await uploadVideo(file, setProgress);
      // The cover was a frame of the old one.
      put({ file: { uploadId: id, url: URL.createObjectURL(file) }, cover: null });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Try again.');
    } finally {
      setProgress(null);
    }
  }

  function save(schedule: boolean) {
    const [day, clock] = draft.at.split('T');
    const ms = clock ? instant(day, clock, zone) : NaN;
    const moved = draft.at !== start.at;
    if (open.length && (moved || schedule)) {
      if (Number.isNaN(ms)) return setError('Pick a date and a time.');
      if (local(ms, zone) !== draft.at) return setError('The clocks change that day and skip this time. Pick another one.');
      if (ms < Date.now() + 2 * 60_000) return setError('Pick a time in the future.');
    }
    const input: SaveInput = {
      posts: (open.length ? posts.filter(p => mine.includes(p) && !editProblem(p, false)) : mine).map(p => ({
        id: p.id, version: p.version, ...(draft.words[p.id] && { words: { title: draft.words[p.id].title, caption: captionOf(draft.words[p.id]), ...draft.words[p.id].extras } }),
      })),
      tags: draft.tags, ...(schedule && { schedule }), ...(open.length && (moved || schedule) && { at: new Date(ms).toISOString() }),
      ...(draft.firstComment !== start.firstComment && { firstComment: draft.firstComment }),
      ...(draft.cover !== undefined && { cover: draft.cover && { uploadId: draft.cover.uploadId, ms: draft.cover.ms } }), ...(draft.file && { uploadId: draft.file.uploadId }),
    };
    startSaving(async () => {
      try {
        const result = await saveVideo(input);
        if (!result.ok) return setError(result.message);
        onDone(result.message);
      } catch {
        setError('The connection dropped before the change was confirmed. Refresh and check this video before trying again.');
      }
    });
  }

  const savedCover = open.find(p => p.cover)?.cover;
  const file = url ?? video.file;
  const blocked = saving || busy || progress !== null || !!problem;
  return <>
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain border-t p-4 md:p-5">
      <div className="flex gap-4">
        {file ? <video src={file} controls playsInline preload="metadata" aria-label={video.title} className="h-44 w-[104px] shrink-0 rounded-xl bg-black object-contain" />
          : <span className="grid h-44 w-[104px] shrink-0 place-items-center rounded-xl bg-muted p-3 text-center text-xs text-muted-foreground">{video.still ? <img src={video.still} alt="" className="size-full rounded-lg object-cover" /> : 'The file was deleted'}</span>}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          {open.length ? <>
            <label className="text-[13px] font-medium text-muted-foreground" htmlFor="goes-out">Goes out</label>
            <Input id="goes-out" type="datetime-local" className="h-10 font-semibold" value={draft.at} onChange={e => put({ at: e.target.value })} />
            <span className="text-xs text-muted-foreground">{zoneLabel(zone)}</span>
          </> : <>
            <p className="line-clamp-3 text-base font-semibold wrap-anywhere">{video.title}</p>
            <p className="text-[13px] text-muted-foreground">{new Date(video.at).toLocaleString('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {zoneLabel(zone)}</p>
          </>}
          {posts.some(p => p.needsApproval && p.author) && <p className="truncate text-xs text-muted-foreground">Made by {posts.find(p => p.author)?.author}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {open.length > 0 && !video.library && <Button variant="outline" disabled={progress !== null || saving} aria-busy={progress !== null} onClick={() => picker.current?.click()}>
              {progress === null ? 'Replace' : progress === 1 ? 'Finishing…' : `Uploading ${Math.round(progress * 100)}%`}</Button>}
            {video.library && <Button variant="outline" nativeButton={false} render={<Link href={`/videos/${video.library}`} />}>Open video</Button>}
            <input ref={picker} type="file" accept="video/mp4,.mp4" hidden onChange={e => { void replace(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
      </div>

      {failed.map(p => <div key={p.id} role="status" className="flex flex-col gap-2.5 rounded-xl bg-destructive/10 p-3.5 text-[13px]">
        <p className="wrap-anywhere text-destructive"><span className="font-semibold">{platform(p.channel.identifier).name} failed.</span> {p.error}</p>
        {editor && <div className="flex flex-wrap gap-2"><FailedActions posts={[p]} name={platform(p.channel.identifier).name} onAsk={onAsk} /></div>}
      </div>)}

      {shown && <>
        {split && open.length > 1 && <Tabs value={tab} onValueChange={value => setTab(String(value))}><TabsList variant="line" aria-label="Text for" className="w-full flex-wrap justify-start border-b">
          {open.map(p => <TabsTrigger key={p.id} value={p.id} className="flex-none"><PlatformIcon identifier={p.channel.identifier} size={16} />{p.channel.handle}</TabsTrigger>)}
        </TabsList></Tabs>}
        {titled.length > 0 && <div className="flex flex-col gap-1.5">
          <span className="flex justify-between gap-2"><label htmlFor="video-title" className="font-[570]">Title</label>
            <span className="text-[13px] text-muted-foreground tabular-nums">{!split && open.length > titled.length && `${titled.map(p => platform(p.channel.identifier).name).join(' and ')}, `}{shown.title.trim().length} / 100</span></span>
          <Input id="video-title" className="h-9 max-md:h-11 max-md:text-base" value={shown.title} onChange={e => write({ title: e.target.value }, split ? tab : undefined)} />
        </div>}
        <div className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="video-caption" className="font-[570]">Caption</label>
            <span className="flex items-center gap-1">
              {!split && open.length > 1 && <Button variant="link" size="sm" onClick={() => setSplit(true)}>Edit per channel</Button>}
              {canRewrite && <RewriteMenu busy={busy} onBusy={setBusy} onError={setError} onText={body => write({ body }, split ? tab : undefined)}
                request={{ platform: targets.length === 1 ? platform(targets[0].channel.identifier).name : null, text: shown.body, disclosure: brand.disclosure, limit: Math.max(1, Math.min(5000, limit - length + shown.body.trim().length)) }} />}
            </span></span>
          <InputGroup>
            <InputGroupTextarea id="video-caption" rows={3} className="max-md:text-base" placeholder="Write a caption…" readOnly={busy} value={shown.body} onChange={e => write({ body: e.target.value }, split ? tab : undefined)} />
            <InputGroupAddon align="block-end" className="border-t">
              <Hashtags key={split ? tab : 'all'} value={shown.hashtags} onChange={hashtags => write({ hashtags }, split ? tab : undefined)} />
              <InputGroupText className={cn('font-normal tabular-nums', length > limit && 'text-destructive')}>{length.toLocaleString('en-US')} / {limit.toLocaleString('en-US')}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </div>
      </>}

      <div className={cn(OPTION_BOX, 'shrink-0')}>
        {posts.map(p => draft.words[p.id] ? <PlatformOptions key={p.id} identifier={p.channel.identifier} value={draft.words[p.id].extras} onChange={extras => write({ extras }, p.id)} disabled={saving} />
          : <div key={p.id} className="flex min-h-11 items-center gap-3 px-3.5 py-2.5 text-sm">
            <PlatformIcon identifier={p.channel.identifier} size={18} />
            <span className="min-w-0 flex-1"><span className="block truncate font-[570]">{p.channel.handle}</span>
              {p.state === 'PUBLISHED' && p.error && <span className="block text-[13px] text-muted-foreground wrap-anywhere">{p.error}</span>}</span>
            {p.views !== null && <span className="text-[13px] text-muted-foreground">{count(p.views, 'view')}</span>}
            {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-primary hover:underline">View post<ArrowUpRight className="size-4" /></a> : <Status tone={p.status[1]}>{p.status[0]}</Status>}
          </div>)}
        {open.length > 0 && <OptionRow icon={<MessageCircle size={18} />} name="First comment" summary={draft.firstComment || 'None'} muted={!draft.firstComment}>
          <Textarea aria-label="First comment" maxLength={500} className="min-h-20 bg-background max-md:text-base" value={draft.firstComment} onChange={e => put({ firstComment: e.target.value })} />
          <p className="mt-1.5 text-[13px] text-muted-foreground">Posted under the video on accounts whose comments are set to Live in Settings.</p>
        </OptionRow>}
      </div>
      {open.length > 0 && file && <CoverPicker key={file} video={file} value={draft.cover === undefined ? savedCover ? { uploadId: '', ...savedCover } : null : draft.cover} onChange={cover => put({ cover })} onBusy={setBusy} />}
      {mine.length > 0 && <div className="flex flex-col gap-1.5"><span className="font-[570]">Tags</span><TagPicker tags={allTags} value={draft.tags} onChange={tags => put({ tags })} /></div>}
      {!open.length && posts[0].caption && <p className="text-[13px] whitespace-pre-line wrap-anywhere text-muted-foreground">{posts[0].caption}</p>}
    </div>

    {(mine.length > 0 || writer) && <footer className="shrink-0 border-t bg-popover px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5">
      {(problem || error) && <p role="alert" className="mb-2.5 text-[13px] text-destructive">{problem || error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        {writer && <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-lg" aria-label="More" disabled={saving} />}><Ellipsis /></DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-auto min-w-44">
            {editor && (queued.length > 0 || drafts.length > 0) && <DropdownMenuItem disabled={changed} onClick={() => onAsk({
              title: 'Publish now', button: 'Publish now', operation: 'publish', posts: [...queued, ...drafts], body: `This goes out on ${[...queued, ...drafts].map(p => p.channel.handle).join(', ')} within a minute or two.`,
            })}><ArrowUpRight />Publish now</DropdownMenuItem>}
            {editor && queued.length > 0 && <DropdownMenuItem disabled={changed} onClick={() => onAsk({
              title: 'Move to drafts', button: 'Move to drafts', operation: 'draft', posts: queued, body: 'It won’t go out until someone schedules it again.',
            })}><ChevronLeft />Move to drafts</DropdownMenuItem>}
            <DropdownMenuItem render={<Link href={`/publishing/new?from=${encodeURIComponent(posts[0].id)}`} />}><Copy />Post again</DropdownMenuItem>
            {removable.length > 0 && <DropdownMenuItem variant="destructive" onClick={() => onAsk({
              title: 'Delete', button: 'Delete', operation: 'cancel', posts: removable, destructive: true,
              body: `This deletes ${removable.length === 1 ? 'the post' : `${removable.length} posts`} for ${removable.map(p => p.channel.handle).join(', ')}. It can’t be undone.${removable.some(p => p.started) ? ' If it reached the platform, it stays there.' : ''}`,
            })}><Trash2 />Delete</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
        <span className="flex-1" />
        {mine.length > 0 && <Button size="lg" variant={editor && drafts.length ? 'outline' : 'default'} disabled={blocked || !changed} aria-busy={saving} onClick={() => save(false)}>
          {saving && <LoaderCircle className="animate-spin" />}{drafts.length ? 'Save draft' : draft.at !== start.at && open.some(p => p.state === 'ERROR') ? 'Save and schedule' : 'Save changes'}</Button>}
        {editor && drafts.length > 0 && <Button size="lg" disabled={blocked} onClick={() => save(true)}>{approving ? 'Approve and schedule' : 'Schedule'}</Button>}
      </div>
    </footer>}
  </>;
}
