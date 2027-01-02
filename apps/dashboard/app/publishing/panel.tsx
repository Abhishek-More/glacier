'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, ChevronLeft, ChevronRight, Copy, Ellipsis, LoaderCircle, MessageCircle, Plus, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type RefObject } from 'react';
import { BrandMark, Message, Status } from '../../components/bits';
import { CopyButton } from '../../components/client';
import { CoverPicker, type Cover } from '../../components/cover-picker';
import { Loading } from '../../components/loading';
import { PlatformIcon } from '../../components/platform-icon';
import { OptionRow, PlatformOptions, type Extras } from '../../components/post-options';
import { getJson } from '../../components/query';
import { TagPicker } from '../../components/tag-picker';
import { TikTokFields } from '../../components/tiktok-fields';
import { YouTubeNotice } from '../../components/youtube-notice';
import { useZone } from '../../components/zone';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupText, InputGroupTextarea } from '@/components/ui/input-group';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { useIsMobile } from '@/hooks/use-mobile';
import { count, hasTitle, platform, postsOnly, zoneLabel } from '../../lib/format';
import { splitTags, tagList } from '../../lib/hashtags';
import { editProblem, mayChange, textLimit, textProblem, tiktokProblem, type Operation } from '../../lib/post-rules';
import { instant, wall } from '../../lib/slots';
import { cn } from '../../lib/utils';
import { changePosts, saveVideo, type SaveInput } from './actions';
import type { BoardProps, Opened } from './board';
import { dayLabel, NO_BRAND, VIDEO_STATE, type BrandItem, type PostBrief, type PostDetails, type PostItem, type VideoItem } from './model';
import { Hashtags } from './new/hashtags';
import { RewriteMenu } from './new/rewrite';
import { uploadVideo } from './new/upload';
import { Platforms, VideoRow } from './video-row';

type Props = BoardProps & {
  opened: Opened; /** False while it slides away. */ open: boolean; onClosed: () => void;
  onOpen: (next: Opened | null) => void; dirty: RefObject<boolean>;
};
type Ask = { title: string; body: string; button: string; destructive?: boolean; operation: Operation; posts: PostBrief[]; then?: () => void };

const SECTION = 'p-4 md:px-5';

/** One brand's day, and any of its videos, in a sheet over the calendar. */
export function Panel({ opened, open, onClosed, onOpen, dirty, view, brands, videos, tags, editor, writer, canRewrite }: Props) {
  const router = useRouter();
  const phone = useIsMobile();
  const [ask, setAsk] = useState<Ask | null>(null);
  // With `sending`, it is about posts on their way and goes once all of them arrived or failed, because their rows say so then.
  const [notice, setNotice] = useState<{ text: string; sending?: PostBrief[] } | null>(null);
  // The page refreshes by itself. Someone typing keeps the video as they found it, and saving is compared with that.
  const [frozen, setFrozen] = useState<VideoItem | null>(null);
  const brand = brands.find(b => b.id === opened.brandId)!;
  const live = opened.post ? videos.find(v => v.posts.some(p => p.id === opened.post)) : undefined;
  const video = frozen?.posts.some(p => p.id === opened.post) ? frozen : live;
  const own = videos.filter(v => v.brandId === opened.brandId && v.day === opened.day);
  const back = view === 'drafts' || view === 'failed' ? null : { brandId: opened.brandId, day: opened.day };
  const next = video ? own.findIndex(v => v.key === video.key) : -1;
  const told = notice && (!notice.sending || notice.sending.some(was => {
    const now = videos.flatMap(v => v.posts).find(p => p.id === was.id);
    // The same version means that the page hasn't caught up with the change yet.
    return !now || now.version === was.version || now.state === 'QUEUE' || now.state === 'PUBLISHING';
  }));
  const go = (to: Opened | null) => { setNotice(null); onOpen(to); };
  function done(message: string, to: Opened | null = back, sending?: PostBrief[]) {
    dirty.current = false;
    setFrozen(null);
    router.refresh();
    onOpen(to);
    setNotice({ text: message, sending });
  }
  const arrow = (label: string, to: Opened | undefined) => <Button variant="ghost" size="icon-lg" aria-label={label} disabled={!to} onClick={() => go(to!)}>{label.startsWith('Prev') ? <ChevronLeft /> : <ChevronRight />}</Button>;
  const postOf = (v?: VideoItem) => v && { brandId: v.brandId, day: v.day, post: v.posts[0].id };

  return <Sheet open={open} onOpenChange={next => { if (!next) go(null); }} onOpenChangeComplete={next => { if (!next) onClosed(); }}>
    <SheetContent side={phone ? 'bottom' : 'right'} showCloseButton={false}
      className={cn('gap-0 overflow-hidden data-[side=bottom]:h-[92dvh] data-[side=bottom]:rounded-t-xl data-[side=right]:w-full', video ? 'data-[side=right]:sm:max-w-[520px]' : 'data-[side=right]:sm:max-w-[400px]')}>
      <header className="flex min-h-14 shrink-0 items-center gap-2.5 border-b px-4 py-2 md:px-5">
        {video && back && <Button variant="ghost" size="icon-lg" className="-ml-2" aria-label="Back to the day" onClick={() => go(back)}><ChevronLeft /></Button>}
        <BrandMark brand={brand} className="size-7 rounded-md text-sm" />
        <div className="min-w-0 flex-1">
          <SheetTitle className="truncate font-semibold">{brand.name}</SheetTitle>
          <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            {!video && <Platforms keys={brand.channels.map(c => c.identifier)} size={13} />}
            {dayLabel(video?.day ?? opened.day, { weekday: 'short', month: 'short', day: 'numeric' })}{!video && `, ${count(own.length, 'video')}`}
          </p>
        </div>
        {video && <Status tone={VIDEO_STATE[video.state][1]}>{VIDEO_STATE[video.state][0]}</Status>}
        {video && back && <span className="flex">{arrow('Previous video', postOf(own[next - 1]))}{arrow('Next video', postOf(own[next + 1]))}</span>}
        <Button variant="ghost" size="icon-lg" className="-mr-2" aria-label="Close" onClick={() => go(null)}><X /></Button>
      </header>
      {told && <p role="status" className="shrink-0 border-b px-4 py-2.5 font-medium md:px-5">{notice.text}</p>}
      {video ? <OpenVideo key={video.posts.map(p => `${p.id}.${p.version}`).join()} video={video} brand={brand} tags={tags} editor={editor} writer={writer} canRewrite={canRewrite}
        onDirty={changed => {
          dirty.current = changed;
          setFrozen(changed ? video : null);
        }} onAsk={setAsk} onDone={done} /> :
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {editor && <Failures videos={own} onAsk={setAsk} />}
          {own.length > 0 && <ul className="divide-y border-b">{own.map(v => <li key={v.key}><VideoRow video={v} onOpen={() => go(postOf(v)!)} /></li>)}</ul>}
          {writer && brand.id !== NO_BRAND && <div className={SECTION}><Button variant="outline" size="lg" className="w-full" nativeButton={false} render={<Link href={`/publishing/new?brand=${brand.id}&day=${opened.day}`} />}>
            <Plus />Add videos to {dayLabel(opened.day, { weekday: 'long' })}</Button></div>}
        </div>}
    </SheetContent>
    {ask && <Confirm ask={ask} onClose={() => setAsk(null)} onDone={message => {
      setAsk(null);
      done(message, back, ['publish', 'retry', 'restart'].includes(ask.operation) ? ask.posts : undefined);
    }} />}
  </Sheet>;
}

/** Why videos failed, once for each platform and reason, with what fixes all of them. */
function Failures({ videos, onAsk }: { videos: VideoItem[]; onAsk: (ask: Ask) => void }) {
  const failed = videos.flatMap(v => v.posts.filter(p => p.state === 'ERROR'));
  return [...Map.groupBy(failed, p => `${platform(p.channel.identifier).name}|${p.error ?? ''}`)].map(([key, posts]) => {
    const name = key.slice(0, key.indexOf('|'));
    return <div key={key} role="status" className={cn(SECTION, 'flex flex-col gap-3 border-b')}>
      <Status tone="danger" wrap>{count(posts.length, 'video')} failed on {name}. {posts[0].error}</Status>
      <div className="flex flex-wrap gap-2"><FailedActions posts={posts} name={name} onAsk={onAsk} /></div>
    </div>;
  });
}

function FailedActions({ posts, name, onAsk }: { posts: PostBrief[]; name: string; onAsk: (ask: Ask) => void }) {
  const started = posts.some(p => p.started), n = posts.length;
  return <>
    <Button variant="outline" onClick={() => onAsk({
      title: 'Try again', button: 'Try again', operation: 'retry', posts,
      body: `Only ${name} is tried again.${started ? ' Glacier first checks whether it already went out.' : ''}`,
    })}>Try again</Button>
    {n === 1 && started && <Button variant="outline" onClick={() => onAsk({
      title: 'Start over', button: 'Start over', operation: 'restart', posts, destructive: true,
      body: `This uploads a new copy to ${posts[0].channel.name}. Look at the channel first: if the video is there, it will be posted twice.`,
    })}>Start over</Button>}
    <Button variant="outline" onClick={() => onAsk({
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
      {['publish', 'retry', 'restart'].includes(ask.operation) && ask.posts.some(onYouTube) && <YouTubeNotice />}
      <Message>{error}</Message>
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
const onYouTube = (post: PostBrief) => platform(post.channel.identifier).key === 'youtube';
/** An instant on the workspace's clock, as <input type="datetime-local"> takes it. */
const local = (at: number, zone: string) => wall(at, zone).slice(0, 16).replace(' ', 'T');

type EditorProps = {
  video: VideoItem; brand: BrandItem; tags: BoardProps['tags']; editor: boolean; writer: boolean; canRewrite: boolean;
  onDirty: (dirty: boolean) => void; onAsk: (ask: Ask) => void; onDone: (message: string) => void;
};

/** The calendar comes without a video's words, so opening one asks for them. */
function OpenVideo(props: EditorProps) {
  // Mounted again for another video, or another version of this one.
  const [briefs] = useState(props.video.posts);
  const { data: posts, isFetching, refetch } = useQuery({
    queryKey: ['posts', briefs.map(p => `${p.id}.${p.version}`)],
    async queryFn({ signal }) {
      const details = new Map((await getJson<PostDetails[]>(`/publishing/posts?${new URLSearchParams(briefs.map(p => ['id', p.id]))}`, signal)).map(p => [p.id, p]));
      return briefs.flatMap((p): PostItem[] => details.has(p.id) ? [{ ...p, ...details.get(p.id)! }] : []);
    },
    // The editor starts from these once, so they have to be new each time it opens.
    gcTime: 0,
  });
  if (!posts && isFetching) return <Loading />;
  if (!posts) return <div role="alert" className="grid flex-1 place-content-center justify-items-center gap-3 p-4 text-muted-foreground">This video couldn’t be loaded.
    <Button variant="outline" onClick={() => refetch()}>Try again</Button></div>;
  if (!posts.length) return <p className="grid flex-1 place-content-center p-4 text-muted-foreground">This video no longer exists.</p>;
  return <VideoEditor {...props} posts={posts} />;
}

function VideoEditor({ video, posts, brand, tags: allTags, editor, writer, canRewrite, onDirty, onAsk, onDone }: EditorProps & { posts: PostItem[] }) {
  const zone = useZone();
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
  const [split, setSplit] = useState(() => new Set(open.map(p => p.caption)).size > 1 || new Set(open.filter(p => hasTitle(p.channel.identifier)).map(p => p.title)).size > 1);
  const [tab, setTab] = useState(open[0]?.id);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  /** The video's length, once the browser read it. */
  const [seconds, setSeconds] = useState<number | null>(null);
  /** Why TikTok won't take a post directly right now, by post. */
  const [limits, setLimits] = useState<Record<string, string>>({});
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
  const titled = targets.filter(p => hasTitle(p.channel.identifier));
  const shown = draft.words[(titled[0] ?? targets[0])?.id];
  const limit = Math.min(...targets.map(p => textLimit(p.channel.identifier)));
  const length = shown ? captionOf(shown).length : 0;
  const problem = open.map(p => textProblem(p.channel.identifier, p.channel.name, draft.words[p.id].title.trim(), captionOf(draft.words[p.id]))).find(Boolean)
    ?? (open.some(p => isInstagram(p) && tagList(draft.words[p.id].hashtags, draft.words[p.id].body).length + (draft.words[p.id].body.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0) > 5) ? 'Instagram takes up to 5 hashtags.' : null)
    ?? open.map(p => {
      const { tiktok } = draft.words[p.id].extras.options;
      return tiktok && (limits[p.id] || tiktokProblem(tiktok));
    }).find(Boolean) ?? '';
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
      setSeconds(null);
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
    <div className="min-h-0 flex-1 divide-y overflow-y-auto overscroll-contain">
      <div className={cn(SECTION, 'flex gap-4')}>
        {file ? <video src={file} controls playsInline preload="metadata" aria-label={video.title} onLoadedMetadata={e => setSeconds(e.currentTarget.duration)} className="h-44 w-26 shrink-0 rounded-lg bg-black object-contain" />
          : <span className="grid h-44 w-26 shrink-0 place-items-center rounded-lg bg-muted p-3 text-center text-xs text-muted-foreground">{video.still ? <img src={video.still} alt="" className="size-full rounded-md object-cover" /> : 'The file was deleted'}</span>}
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-2">
          {open.length ? <>
            <label className="font-medium text-muted-foreground" htmlFor="goes-out">Goes out</label>
            <Input id="goes-out" type="datetime-local" className="font-medium" value={draft.at} onChange={e => put({ at: e.target.value })} />
            <span className="text-xs text-muted-foreground">{zoneLabel(zone)}</span>
          </> : <>
            <p className="line-clamp-3 text-base font-semibold wrap-anywhere">{video.title}</p>
            <p className="text-muted-foreground">{new Date(video.at).toLocaleString('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}, {zoneLabel(zone)}</p>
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

      {failed.map(p => <div key={p.id} role="status" className={cn(SECTION, 'flex flex-col gap-3')}>
        <Status tone="danger" wrap>{platform(p.channel.identifier).name} failed. <span className="font-normal">{p.error}</span></Status>
        {editor && <div className="flex flex-wrap gap-2"><FailedActions posts={[p]} name={platform(p.channel.identifier).name} onAsk={onAsk} /></div>}
      </div>)}

      {shown && <div className={cn(SECTION, 'flex flex-col gap-4')}>
        {split && open.length > 1 && <Tabs value={tab} onValueChange={value => setTab(String(value))}><TabsList aria-label="Text for" className="w-full flex-wrap justify-start">
          {open.map(p => <TabsTrigger key={p.id} value={p.id} className="flex-none"><PlatformIcon identifier={p.channel.identifier} size={16} />{p.channel.handle}</TabsTrigger>)}
        </TabsList></Tabs>}
        {titled.length > 0 && <div className="flex flex-col gap-1.5">
          <span className="flex justify-between gap-2"><label htmlFor="video-title" className="font-medium">Title</label>
            <span className="text-xs text-muted-foreground tabular-nums">{!split && open.length > titled.length && `${titled.map(p => platform(p.channel.identifier).name).join(' and ')}, `}{shown.title.trim().length} / 100</span></span>
          <Input id="video-title" value={shown.title} onChange={e => write({ title: e.target.value }, split ? tab : undefined)} />
        </div>}
        <div className="flex flex-col gap-1.5">
          <span className="flex flex-wrap items-center justify-between gap-2"><label htmlFor="video-caption" className="font-medium">Caption</label>
            <span className="flex items-center gap-1">
              {!split && open.length > 1 && <Button variant="link" onClick={() => setSplit(true)}>Edit per channel</Button>}
              {canRewrite && <RewriteMenu busy={busy} onBusy={setBusy} onError={setError} onText={body => write({ body }, split ? tab : undefined)}
                request={{ platform: targets.length === 1 ? platform(targets[0].channel.identifier).name : null, text: shown.body, disclosure: brand.disclosure, limit: Math.max(1, Math.min(5000, limit - length + shown.body.trim().length)) }} />}
            </span></span>
          <InputGroup>
            <InputGroupTextarea id="video-caption" rows={3} placeholder="Write a caption…" readOnly={busy} value={shown.body} onChange={e => write({ body: e.target.value }, split ? tab : undefined)} />
            <InputGroupAddon align="block-end" className="border-t">
              <Hashtags key={split ? tab : 'all'} value={shown.hashtags} onChange={hashtags => write({ hashtags }, split ? tab : undefined)} />
              <InputGroupText className={cn('text-xs font-normal tabular-nums', length > limit && 'text-destructive')}>{length.toLocaleString('en-US')} / {limit.toLocaleString('en-US')}</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
        </div>
      </div>}

      {/* The rows bring the rest of the padding, so their text lines up with the sections. */}
      <div className="divide-y px-0.5 md:px-1.5">
        {posts.map(p => {
          const extras = draft.words[p.id]?.extras;
          // Always open, unlike the other platforms' rows: what TikTok wants people to see has to be there before they save.
          if (extras && platform(p.channel.identifier).key === 'tiktok') return <div key={p.id} className="flex flex-col gap-3 px-3.5 py-3">
            <span className="flex items-center gap-3 font-medium"><span className="grid size-5 shrink-0 place-items-center"><PlatformIcon identifier={p.channel.identifier} size={16} /></span>TikTok</span>
            <TikTokFields channel={p.channel.id} value={extras.options.tiktok} onChange={tiktok => write({ extras: { ...extras, options: { ...extras.options, tiktok } } }, p.id)}
              madeWithAi={extras.madeWithAi} onMadeWithAi={madeWithAi => write({ extras: { ...extras, madeWithAi } }, p.id)}
              seconds={seconds} onLimit={why => setLimits(all => ({ ...all, [p.id]: why }))} disabled={saving} />
          </div>;
          if (extras) return <PlatformOptions key={p.id} identifier={p.channel.identifier} value={extras} onChange={next => write({ extras: next }, p.id)} disabled={saving} />;
          return <div key={p.id} className="flex min-h-11 items-center gap-3 px-3.5 py-2.5">
            <PlatformIcon identifier={p.channel.identifier} size={16} />
            <span className="min-w-0 flex-1"><span className="block truncate font-medium">{p.channel.handle}</span>
              {p.state === 'PUBLISHED' && p.error && <span className="block text-muted-foreground wrap-anywhere">{p.error}</span>}</span>
            {/* TikTok takes only the video of a draft, so the caption has to be pasted there. */}
            {p.sentDraft && p.caption && <CopyButton text={p.caption} label="Copy caption" />}
            {p.views !== null && <span className="text-muted-foreground tabular-nums">{count(p.views, 'view')}</span>}
            {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="flex items-center gap-1 font-medium text-primary hover:underline">View post<ArrowUpRight className="size-4" /></a> : <Status tone={p.status[1]}>{p.status[0]}</Status>}
          </div>;
        })}
        {open.some(p => !postsOnly(p.channel.identifier)) && <OptionRow icon={<MessageCircle size={16} />} name="First comment" summary={draft.firstComment || 'None'} muted={!draft.firstComment}>
          <Textarea aria-label="First comment" maxLength={500} className="min-h-20 bg-background" value={draft.firstComment} onChange={e => put({ firstComment: e.target.value })} />
          <p className="mt-1.5 text-muted-foreground">Posted under the video if the brand’s comments are set to Live.</p>
        </OptionRow>}
      </div>
      {/* The picker's own line and space above it are for the composer. */}
      {open.length > 0 && file && <div className={cn(SECTION, '[&>section]:border-t-0 [&>section]:pt-0')}>
        <CoverPicker key={file} video={file} value={draft.cover === undefined ? savedCover ? { uploadId: '', ...savedCover } : null : draft.cover} onChange={cover => put({ cover })} onBusy={setBusy} /></div>}
      {mine.length > 0 && <div className={cn(SECTION, 'flex flex-col gap-1.5')}><span className="font-medium">Tags</span><TagPicker tags={allTags} value={draft.tags} onChange={tags => put({ tags })} /></div>}
      {!open.length && posts[0].caption && <p className={cn(SECTION, 'whitespace-pre-line wrap-anywhere text-muted-foreground')}>{posts[0].caption}</p>}
    </div>

    {(mine.length > 0 || writer) && <footer className="shrink-0 border-t bg-popover px-4 py-3 max-md:pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-5">
      <Message className="mb-2.5">{problem || error}</Message>
      {open.some(onYouTube) && <YouTubeNotice className="mb-2.5" />}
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
