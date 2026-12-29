import { ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, CornerDownRight, Film, Layers, Search, Settings, SlidersHorizontal } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty, Status, type Tone } from '../../components/bits';
import { Jump, Refresh } from '../../components/client';
import { Loading } from '../../components/loading';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { SidebarTrigger } from '../../components/ui/sidebar';
import { ZoneProvider } from '../../components/zone';
import {
  accounts, brands, commentControl, conversation, inbox, isId, PAGE_SIZE, QUEUES, savedReplies, STATES,
  type Account, type Comment, type State,
} from '../../lib/comments';
import { ago, compact, platform, today } from '../../lib/format';
import { channels, posts, settle } from '../../lib/posts';
import { isDemo } from '../../lib/session';
import { can, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { zone } from '../../lib/zone';
import { CommentActions, LoadMore, PauseComments } from './controls';

export default function Page({ searchParams }: PageProps<'/comments'>) {
  return <Suspense fallback={<Frame><Loading /></Frame>}><Comments searchParams={searchParams} /></Suspense>;
}

/** The page's own header and full-height body. */
const Frame = ({ tools, children }: { tools?: React.ReactNode; children: React.ReactNode }) =>
  <div className="@container/main flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl">
    <header className="flex h-16 shrink-0 items-center gap-2 border-b px-3 @max-3xl/main:[&:has(~_div_[data-detail-open])]:hidden @3xl/main:gap-4 @3xl/main:px-5">
      <SidebarTrigger className="-ml-1" />
      <span aria-hidden className="hidden h-5 border-l @3xl/main:block" />
      <h1 className="text-base font-medium">Comments</h1>
      {tools}
    </header>
    {children}
  </div>;

const LABELS = { review: 'Review', issues: 'Issues', queued: 'Queued', all: 'All' };
const STATUS: Record<State, [string, Tone]> = {
  review: ['Needs review', 'warning'], quarantined: ['Quarantined', 'danger'], pending: ['Classifying', 'neutral'],
  ready: ['Queued', 'accent'], sending: ['Sending', 'accent'], shadow: ['Preview', 'neutral'], replied: ['Replied', 'success'],
  failed: ['Failed', 'danger'], unknown: ['Delivery unconfirmed', 'warning'], ignored: ['Ignored', 'neutral'],
};
type Query = { brand?: string; channel?: string; state?: string; edit?: string; q?: string; page?: string };
type Channel = Account & { name: string };
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1]));
  return params.size ? `/comments?${params}` : '/comments';
};
const row = 'flex min-w-0 border-b border-l-[3px] border-l-transparent pr-5 pl-[17px] hover:bg-muted/60 @3xl/main:aria-current:border-l-primary @3xl/main:aria-current:bg-tint';
const DONE: readonly State[] = ['ready', 'sending', 'replied', 'ignored'];
const link = 'inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline';

async function Comments({ searchParams }: Pick<PageProps<'/comments'>, 'searchParams'>) {
  await io(); // The database and sign-in settings are only available at request time.
  if (await studioAccess() !== 'open') return <div className="p-5"><SidebarTrigger /><Access /><Empty>Sign in to see comments.</Empty></div>;
  const [raw, brandList, control, list, live, local, editor] = await Promise.all([
    searchParams, brands(), commentControl(), accounts(), settle(channels()), zone(), can('editor'),
  ]);
  const one = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() || undefined : undefined;
  const query: Query = {
    brand: isId(raw.brand) ? raw.brand : undefined, channel: isId(raw.channel) ? raw.channel : undefined,
    edit: isId(raw.edit) ? raw.edit : undefined,
    q: one('q')?.slice(0, 100), state: one('state'), page: one('page'),
  };
  const names = new Map(live?.map(c => [c.id, c.name]));
  const scoped = list.filter(a => !query.brand || a.brand_id === query.brand).map(a => ({ ...a, name: names.get(a.integration) || a.brand }));
  const { paused } = control;
  return <ZoneProvider value={local}><Frame tools={<>
      <div className="relative ml-auto min-w-0 max-w-44 [&_select]:h-9 [&_select]:truncate [&_select]:pl-8 [&>div]:max-w-full">
        <Layers size={16} className="pointer-events-none absolute top-2.5 left-2.5" />
        <Jump label="Filter by brand" value={query.brand ?? ''} options={[
          { value: '', label: 'All brands', href: href({}, {}) },
          ...brandList.map(b => ({ value: b.id, label: b.name, href: href({}, { brand: b.id }) })),
        ]} />
      </div>
      <Button variant="outline" size="icon-lg" aria-label="Comment settings" title="Comment settings" nativeButton={false} render={<Link href="/settings?view=comments" />}><Settings /></Button>
      {editor && <div className="hidden @3xl/main:block"><PauseComments paused={paused} /></div>}
    </>}>
    {paused && <p className="bg-warning/10 px-5 py-3 text-warning">Comments are paused for every account. New ones aren’t loaded and nothing is sent until you resume.</p>}
    <div className="relative grid min-h-0 flex-1 grid-rows-1 @3xl/main:grid-cols-[clamp(330px,36%,480px)_minmax(0,1fr)]">
      <Inbox query={query} accounts={scoped} paused={paused} editor={editor} />
    </div>
  </Frame></ZoneProvider>;
}

function Pager({ previous, next, children }: { previous?: string; next?: string; children: React.ReactNode }) {
  return <nav aria-label="comment" className="ml-auto flex items-center gap-1 text-[13px] tabular-nums">
    <span className="mr-1 text-muted-foreground @3xl/main:mr-3">{children}</span>
    {([['Previous', previous, ChevronLeft], ['Next', next, ChevronRight]] as const).map(([action, url, Icon]) =>
      <Button key={action} variant="ghost" size="icon" aria-label={`${action} comment`} disabled={!url} nativeButton={false}
        render={url ? <Link href={url} scroll={false} /> : <span />}><Icon /></Button>)}
  </nav>;
}

async function Inbox({ query, accounts, paused, editor }: { query: Query; accounts: Channel[]; paused: boolean; editor: boolean }) {
  const state = STATES.find(s => s === query.state && s !== 'review');
  const queue = query.state && Object.hasOwn(QUEUES, query.state) ? query.state as keyof typeof QUEUES : 'all';
  const { rows, count, total, page } = await inbox({ ...query, page: Math.floor(Number(query.page)) || 1, states: state ? [state] : QUEUES[queue] });
  const shown = rows.slice(0, page * PAGE_SIZE);
  const index = Math.max(0, rows.findIndex(c => c.id === query.edit));
  const current = rows[index];
  const open = !!current && !!query.edit;
  const saved = editor && (current?.state === 'review' || current?.state === 'replied') ? await savedReplies(current) : [];
  const filter = (change: Partial<Query>) => href(query, { page: undefined, edit: undefined, ...change });
  const select = (edit?: string, number = page) => href(query, { edit, page: String(number) });
  const previous = index ? select(rows[index - 1].id) : undefined;
  const next = rows[index + 1] && select(rows[index + 1].id, index + 1 < shown.length ? page : page + 1);
  return <>
    <section aria-label="Inbox" className={cn('flex min-w-0 flex-col @3xl/main:border-r', open && '@max-3xl/main:hidden')}>
      {current?.state !== 'review' && current?.state !== 'replied' && <Refresh />}
      <div className="flex h-16 shrink-0 items-center gap-2 border-b px-5">
        <form action="/comments" role="search" className="flex min-w-0 flex-1 items-center gap-2.5 text-muted-foreground focus-within:text-primary">
          <button type="submit" aria-label="Search"><Search size={20} /></button>
          <input key={query.q} type="search" name="q" defaultValue={query.q} maxLength={100} aria-label="Search comments or posts" placeholder="Search comments or posts"
            className="h-10 min-w-0 flex-1 text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-b focus-visible:border-primary" />
          {(['brand', 'channel', 'state'] as const).map(k => query[k] && <input key={k} type="hidden" name={k} value={query[k]} />)}
        </form>
        <Popover key={filter({})}>
          <PopoverTrigger render={<Button variant="outline" size="lg" className={cn('gap-2 px-3', (queue !== 'all' || state || query.channel) && 'text-primary')} />}>
            <SlidersHorizontal />Filters
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-(--available-height) gap-1 overflow-y-auto">
            {Object.entries(LABELS).map(([key, label]) => <Link key={key} href={filter({ state: key })} aria-current={!state && queue === key ? 'true' : undefined}
              className="flex h-10 items-center gap-2 rounded-md px-2 font-medium hover:bg-muted aria-current:bg-tint aria-current:text-primary">
              {label}{key !== 'all' && <span className={cn('text-[13px] tabular-nums', key === 'issues' && count(QUEUES.issues) && 'text-destructive')}>{compact(count(QUEUES[key as keyof typeof QUEUES]))}</span>}
              {!state && queue === key && <Check className="ml-auto" size={16} />}
            </Link>)}
            <div className="mt-1 grid gap-2 border-t pt-3 [&>div]:w-full">
              <Jump label="Filter by account" value={query.channel ?? ''} options={[
                { value: '', label: 'All accounts', href: filter({ channel: undefined }) },
                ...accounts.map(a => ({ value: a.channel_id, label: `${a.name} · ${platform(a.platform).name}`, href: filter({ channel: a.channel_id }) })),
              ]} />
              <Jump label="Filter by status" value={state ?? ''} options={[
                { value: '', label: 'All statuses', href: filter({ state: 'all' }) },
                ...STATES.filter(s => s !== 'review').map(s => ({ value: s, label: STATUS[s][0], href: filter({ state: s }) })),
              ]} />
            </div>
          </PopoverContent>
        </Popover>
      </div>
      <div key={filter({})} className="flex-1 overflow-y-auto overscroll-y-contain">
        {shown.map(c => <Link key={c.id} id={`comment-${c.id}`} href={select(c.id)} scroll={false} aria-current={current === c ? 'true' : undefined}
          className={cn(row, 'min-h-[115px] flex-col gap-[3px] py-[15px] @3xl/main:min-h-[120px] @3xl/main:pt-[18px]',
            DONE.includes(c.state) && 'bg-muted/50 text-muted-foreground **:font-normal [&_svg]:opacity-50 [&_svg]:grayscale')}>
          <span className="flex items-center gap-2.5 font-semibold"><PlatformIcon identifier={c.platform} size={20} /><span className="truncate">{c.brand}</span>
            <span className="ml-auto shrink-0 text-[13px] font-normal text-muted-foreground">{ago(c.occurred_at).replace(/ ago$/, '')}</span></span>
          <span className="truncate text-[15px] font-semibold">{c.title || 'Untitled post'}</span>
          <span className="line-clamp-2 leading-[19px] wrap-anywhere text-muted-foreground">
            {c.thread_id && <CornerDownRight size={14} role="img" aria-label="Reply in a thread:" className="mr-1 inline align-[-2px]" />}{c.body || 'Waiting for comment text'}</span>
          {queue !== 'review' && <span><Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status></span>}
        </Link>)}
        {rows.length > shown.length && <LoadMore href={select(query.edit, page + 1)} />}
        {!current && <Empty>No comments in this view.</Empty>}
      </div>
    </section>
    <CommentActions open={open} editor={editor} saved={saved} selected={current && {
      id: current.id, state: current.state, draft: current.state === 'review' ? current.response ?? '' : '', answered: current.state === 'replied' || !!current.reply_id,
      platform: current.platform, channel: current.channel_id, live: !!current.eligible && !paused,
      account: accounts.find(a => a.channel_id === current.channel_id)?.name ?? current.brand, restore: select(current.id),
    }} back={select()} label={state ? STATUS[state][0] : LABELS[queue]} advance={next ?? previous ?? select()}
      pager={<Pager previous={previous} next={next}>{index + 1} of {total}</Pager>}>
      {current && <Detail comment={current} />}
    </CommentActions>
  </>;
}

async function postUrl(c: Comment) {
  if (await isDemo()) return c.preview_url;
  if (c.platform === 'youtube') return `https://www.youtube.com/watch?v=${encodeURIComponent(c.post_id)}&lc=${encodeURIComponent(c.external_id)}`;
  if (c.platform === 'facebook') return `https://www.facebook.com/${encodeURIComponent(c.post_id)}`;
  if (c.platform !== 'instagram') return null;
  const feed = await settle(posts(today()));
  const url = feed?.find(p => p.integration.id === c.integration && p.releaseId === c.post_id)?.releaseURL;
  return url && /^https:\/\/(www\.)?instagram\.com\//i.test(url) ? url : null;
}

async function Detail({ comment: c }: { comment: Comment }) {
  const [url, messages] = await Promise.all([postUrl(c), conversation(c)]);
  const network = platform(c.platform).name;
  const several = messages.filter(m => !m.ours).length > 1;
  const post = <>
    <span className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground @3xl/main:h-[59px] @3xl/main:w-[84px]">
      {c.preview_url ? <video src={`${c.preview_url}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" /> : <Film size={20} />}
    </span>
    <div className="min-w-0"><h2 className="line-clamp-2 text-[15px] leading-snug font-semibold tracking-tight @3xl/main:text-[23px]">{c.title || 'Untitled post'}</h2>
      <p className="mt-1 text-muted-foreground">{c.brand} · {network}</p></div>
  </>;
  return <>
    <div className="flex items-center gap-3 border-b py-5 @3xl/main:gap-4 @3xl/main:py-6">
      {c.video_id ? <Link className="flex min-w-0 flex-1 items-center gap-3 @3xl/main:gap-4" href={`/videos/${c.video_id}`}>{post}</Link> : post}
      {url && <a href={url} target="_blank" rel="noreferrer noopener" className={cn(link, 'ml-auto')} aria-label="View post"><span className="hidden @4xl/main:inline">View post</span><ArrowUpRight size={18} /></a>}
    </div>
    <ol className="space-y-5 py-5 @3xl/main:py-7">
      {messages.map(m => m.ours
        ? <li key={m.id} className="flex flex-col items-end gap-2 text-[#224078] dark:text-primary">
          <p className="flex flex-wrap items-center gap-2.5"><span className="font-medium">{m.state === 'shadow' ? 'Preview only · never sent' : c.brand}</span>
            {m.state && m.state !== 'replied' && m.state !== 'shadow' ? <Status tone={STATUS[m.state][1]}>{STATUS[m.state][0]}</Status>
              : <span className="text-[13px] text-muted-foreground">{ago(m.at)}</span>}</p>
          <p className="max-w-[min(88%,28rem)] rounded-[18px] rounded-br-sm bg-tint px-4 py-3 text-base leading-6 whitespace-pre-wrap">{m.body}</p>
        </li>
        : <li key={m.id} aria-current={several && m.id === c.id ? 'true' : undefined} className="space-y-2">
          <p className="flex flex-wrap items-center gap-2.5"><span className="font-medium">Viewer</span>
            <span className="text-[13px] text-muted-foreground">{ago(m.at)}</span>
            {m.id === c.id && c.state !== 'review' && c.state !== 'unknown' && <Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status>}
            {several && m.id === c.id && c.state === 'review' && <span className="text-[13px] font-medium text-primary">Replying to this</span>}</p>
          <p className={cn('w-fit max-w-[min(85%,28rem)] rounded-[18px] rounded-tl-sm bg-muted px-4 py-3 text-base leading-6 whitespace-pre-wrap @3xl/main:px-[18px] @3xl/main:py-[14px]',
            several && (m.id === c.id ? 'ring-2 ring-primary/50' : 'text-muted-foreground'))}>{m.body || 'Waiting for comment text'}</p>
        </li>)}
    </ol>
    {c.error && c.state !== 'unknown' && <p className="mb-4 text-destructive">{c.error}</p>}
    {c.state === 'unknown' && <div className="space-y-3 pb-4">
      <div className="space-y-2 rounded-xl bg-warning/10 p-4 text-warning"><h3 className="flex items-center gap-2 text-base font-semibold"><CircleAlert size={18} />Delivery unconfirmed</h3>
        <p>Check the {network} post{!url && ` (${c.post_id})`} before marking this sent or not sent. We won’t retry automatically.</p></div>
      {url && <Button className="h-11 w-full" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer noopener" />}>Check {network} post <ArrowUpRight /></Button>}
    </div>}
  </>;
}
