import { ArrowUpRight, ChevronLeft, ChevronRight, CircleAlert, CornerDownRight, Film, Settings } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty, Status, Still, type Tone } from '../../components/bits';
import { Refresh } from '../../components/client';
import { FilterMenu } from '../../components/filter-menu';
import { Loading } from '../../components/loading';
import { PlatformIcon } from '../../components/platform-icon';
import { PageHeader } from '../../components/shell';
import { Button } from '../../components/ui/button';
import { Fresh } from '../../components/shell';
import { ZoneProvider } from '../../components/zone';
import {
  accounts, brands, commentControl, conversation, inbox, isId, PAGE_SIZE, QUEUES, savedReplies, STATES,
  type Account, type Comment, type State,
} from '../../lib/comments';
import { ago, platform, today } from '../../lib/format';
import { channels, posts, settle } from '../../lib/posts';
import { isDemo } from '../../lib/session';
import { can, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { zone } from '../../lib/zone';
import { AnsweredProvider, CommentActions, CommentRow, LoadMore, PauseComments, SearchComments } from './controls';

export default function Page({ searchParams }: PageProps<'/comments'>) {
  return <><Suspense fallback={<Frame><Loading /></Frame>}><Comments searchParams={searchParams} /></Suspense><Fresh /></>;
}

/** The page's own header and full-height body. */
const Frame = ({ tools, children }: { tools?: React.ReactNode; children: React.ReactNode }) =>
  <div className="@container/main flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl">
    {/* On phones an open comment has its own bar instead, and an open search takes the title's place. */}
    <div className="shrink-0 @max-3xl/main:[&:has(~_div_[data-detail-open])]:hidden max-md:has-[[role=search]]:[&_h1]:sr-only">
      <PageHeader title="Comments">{tools}</PageHeader>
    </div>
    {children}
  </div>;

const LABELS = { all: 'All', review: 'Review', issues: 'Issues', queued: 'Queued' };
const STATUS: Record<State, [string, Tone]> = {
  review: ['Needs review', 'warning'], quarantined: ['Quarantined', 'danger'], pending: ['Classifying', 'neutral'],
  ready: ['Queued', 'accent'], sending: ['Sending', 'accent'], shadow: ['Preview', 'neutral'], replied: ['Replied', 'success'],
  failed: ['Failed', 'danger'], unknown: ['Delivery unconfirmed', 'warning'], ignored: ['Ignored', 'neutral'],
};
const COLOR: Partial<Record<Tone, string>> = { warning: 'text-warning', danger: 'text-destructive' };
type Query = { brand?: string; channel?: string; state?: string; edit?: string; q?: string; page?: string };
type Channel = Account & { name: string };
type Queue = keyof typeof QUEUES;
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1]));
  return params.size ? `/comments?${params}` : '/comments';
};
/** Answered, about to be, or set aside: nobody has to act on these, so their rows are muted. */
const DONE: readonly State[] = ['ready', 'sending', 'shadow', 'replied', 'ignored'];

async function Comments({ searchParams }: Pick<PageProps<'/comments'>, 'searchParams'>) {
  'use cache: private';
  cacheLife('page');
  if (await studioAccess() !== 'open') return <Frame><div className="p-4 md:p-5"><Access /><Empty>Sign in to see comments.</Empty></div></Frame>;
  const raw = await searchParams;
  const one = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() || undefined : undefined;
  const query: Query = {
    brand: isId(raw.brand) ? raw.brand : undefined, channel: isId(raw.channel) ? raw.channel : undefined,
    edit: isId(raw.edit) ? raw.edit : undefined,
    q: one('q')?.slice(0, 100), state: one('state'), page: one('page'),
  };
  const state = STATES.find(s => s === query.state && s !== 'review');
  const queue = query.state && Object.hasOwn(QUEUES, query.state) ? query.state as Queue : 'all';
  const [brandList, { paused }, list, live, local, editor, found] = await Promise.all([
    brands(), commentControl(), accounts(), settle(channels()), zone(), can('editor'),
    inbox({ ...query, page: Math.floor(Number(query.page)) || 1, states: state ? [state] : QUEUES[queue] }),
  ]);
  const names = new Map(live?.map(c => [c.id, c.name]));
  const scoped = list.filter(a => !query.brand || a.brand_id === query.brand).map(a => ({ ...a, name: names.get(a.integration) || a.brand }));
  const filter = (change: Partial<Query>) => href(query, { page: undefined, edit: undefined, ...change });
  return <ZoneProvider value={local}><Frame tools={<>
      <SearchComments q={query.q} keep={{ brand: query.brand, channel: query.channel, state: query.state }} clear={filter({ q: undefined })} />
      <FilterMenu clear={href({}, { q: query.q })} groups={[
        { label: 'Queue', value: state || queue === 'all' ? '' : queue, options: Object.entries(LABELS).map(([key, label]) => key === 'all'
          ? { value: '', label, href: filter({ state: key }) } : { value: key, label, href: filter({ state: key }), count: found.count(QUEUES[key as Queue]) }) },
        { label: 'Status', value: state ?? '', options: [
          { value: '', label: 'All statuses', href: filter({ state: 'all' }) },
          ...STATES.filter(s => s !== 'review').map(s => ({ value: s, label: STATUS[s][0], href: filter({ state: s }) })),
        ] },
        { label: 'Brand', value: query.brand ?? '', options: [
          { value: '', label: 'All brands', href: href({}, {}) },
          ...brandList.map(b => ({ value: b.id, label: b.name, href: href({}, { brand: b.id }) })),
        ] },
        { label: 'Account', value: query.channel ?? '', options: [
          { value: '', label: 'All accounts', href: filter({ channel: undefined }) },
          ...scoped.map(a => ({ value: a.channel_id, label: `${a.name} · ${platform(a.platform).name}`, href: filter({ channel: a.channel_id }), icon: <PlatformIcon identifier={a.platform} size={16} /> })),
        ] },
      ]} />
      <Button variant="ghost" size="icon" aria-label="Comment settings" title="Comment settings" nativeButton={false} render={<Link href="/settings?view=comments" />}><Settings /></Button>
      {editor && <div className="hidden @3xl/main:block"><PauseComments paused={paused} /></div>}
    </>}>
    {paused && <p className="border-b bg-warning/10 px-4 py-2.5 text-warning md:px-5">Comments are paused for every account. New ones aren’t loaded and nothing is sent until you resume.</p>}
    <div className="relative grid min-h-0 flex-1 grid-rows-1 @3xl/main:grid-cols-[clamp(330px,36%,400px)_minmax(0,1fr)]">
      <Inbox query={query} label={state ? STATUS[state][0] : LABELS[queue]} found={found} accounts={scoped} paused={paused} editor={editor} />
    </div>
  </Frame></ZoneProvider>;
}

function Pager({ previous, next, children }: { previous?: string; next?: string; children: React.ReactNode }) {
  return <nav aria-label="comment" className="ml-auto flex items-center gap-1 tabular-nums @3xl/main:-mr-2">
    <span className="mr-1 text-muted-foreground @3xl/main:mr-2">{children}</span>
    {([['Previous', 'K', previous, ChevronLeft], ['Next', 'J', next, ChevronRight]] as const).map(([action, key, url, Icon]) =>
      <Button key={action} variant="ghost" size="icon" className="@max-3xl/main:size-10" aria-label={`${action} comment`} title={`${action} comment (${key})`} disabled={!url} nativeButton={false}
        render={url ? <Link href={url} scroll={false} prefetch data-nav-prev={key === 'K' || undefined} data-nav-next={key === 'J' || undefined} /> : <span />}><Icon /></Button>)}
  </nav>;
}

async function Inbox({ query, label, found: { rows, total, page }, accounts, paused, editor }: {
  query: Query; label: string; found: Awaited<ReturnType<typeof inbox>>; accounts: Channel[]; paused: boolean; editor: boolean;
}) {
  const shown = rows.slice(0, page * PAGE_SIZE);
  const index = Math.max(0, rows.findIndex(c => c.id === query.edit));
  const current = rows[index];
  const open = !!current && !!query.edit;
  const saved = editor && (current?.state === 'review' || current?.state === 'replied') ? await savedReplies(current) : [];
  const account = accounts.find(a => a.channel_id === current?.channel_id)?.name ?? current?.brand ?? '';
  const select = (edit?: string, number = page) => href(query, { edit, page: String(number) });
  const previous = index ? select(rows[index - 1].id) : undefined;
  const next = rows[index + 1] && select(rows[index + 1].id, index + 1 < shown.length ? page : page + 1);
  return <AnsweredProvider at={Date.now()}>
    <section aria-label="Inbox" className={cn('flex min-w-0 flex-col @3xl/main:border-r', open && '@max-3xl/main:hidden')}>
      {current?.state !== 'review' && current?.state !== 'replied' && <Refresh />}
      <div key={href(query, { page: undefined, edit: undefined })} className="flex-1 overflow-y-auto overscroll-y-contain">
        {shown.map(c => {
          const [status, tone] = STATUS[c.state];
          return <CommentRow key={c.id} comment={c.id} done={DONE.includes(c.state)} id={`comment-${c.id}`} href={select(c.id)} scroll={false} aria-current={current === c ? 'true' : undefined}
            className="relative flex min-w-0 flex-col gap-0.5 border-b px-4 py-2.5 outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:ring-inset @3xl/main:aria-current:bg-muted">
            <span className="flex items-center gap-2 text-xs text-muted-foreground"><PlatformIcon identifier={c.platform} size={14} /><span className="mr-auto truncate">{c.brand}</span>
              <span className={c.state === 'review' ? 'sr-only' : cn('shrink-0', COLOR[tone])}>{status}</span>
              <span className="shrink-0 tabular-nums">{ago(c.occurred_at).replace(/ ago$/, '')}</span></span>
            <span className="truncate font-medium">{c.title || 'Untitled post'}</span>
            <span className="truncate text-foreground/80 group-data-done/row:text-muted-foreground">
              {c.thread_id && <CornerDownRight size={14} role="img" aria-label="Reply in a thread:" className="mr-1 inline align-[-2px]" />}{c.body || 'Waiting for comment text'}</span>
          </CommentRow>;
        })}
        {rows.length > shown.length && <LoadMore href={select(query.edit, page + 1)} />}
        {!current && <Empty>No comments in this view.</Empty>}
      </div>
    </section>
    <CommentActions open={open} editor={editor} saved={saved} selected={current && {
      id: current.id, state: current.state, draft: current.state === 'review' ? current.response ?? '' : '', answered: current.state === 'replied' || !!current.reply_id,
      platform: current.platform, channel: current.channel_id, blocked: paused ? 'comments' : current.mode !== 'live' ? 'account' : current.brand_paused ? 'brand' : null, brand: current.brand,
      account, restore: select(current.id),
    }} back={select()} label={label} advance={next ?? previous ?? select()}
      pager={<Pager previous={previous} next={next}>{index + 1} of {total}</Pager>}>
      {current && <Detail comment={current} account={account} />}
    </CommentActions>
  </AnsweredProvider>;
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

const ours = 'text-[#224078] dark:text-primary';

async function Detail({ comment: c, account }: { comment: Comment; account: string }) {
  const [url, messages] = await Promise.all([postUrl(c), conversation(c)]);
  const network = platform(c.platform).name;
  const several = messages.filter(m => !m.ours).length > 1;
  const post = <>
    <span className="flex h-14 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
      {c.preview_url ? <Still src={c.preview_url} /> : <Film size={16} />}
    </span>
    <div className="min-w-0"><h2 className="line-clamp-2 text-xl font-semibold tracking-tight">{c.title || 'Untitled post'}</h2>
      <p className="mt-0.5 text-muted-foreground">{c.brand} · {network}</p></div>
  </>;
  return <>
    <div className="flex items-center gap-3.5 border-b px-4 py-5 @3xl/main:px-6">
      {c.video_id ? <Link className="flex min-w-0 flex-1 items-center gap-3.5" href={`/videos/${c.video_id}`}>{post}</Link> : post}
      {url && <a href={url} target="_blank" rel="noreferrer noopener" aria-label="View post"
        className="ml-auto inline-flex shrink-0 items-center justify-center gap-1 font-medium text-primary hover:underline @max-3xl/main:size-10"><span className="hidden @4xl/main:inline">View post</span><ArrowUpRight size={16} /></a>}
    </div>
    <ol className="space-y-5 px-4 py-6 @3xl/main:px-6">
      {messages.map(m => <li key={m.id} aria-current={several && m.id === c.id ? 'true' : undefined} className={cn('flex flex-col gap-2', m.ours ? 'items-end' : 'items-start')}>
        <p className="flex flex-wrap items-center gap-x-2 text-muted-foreground"><span className={cn('font-medium', m.ours ? ours : 'text-foreground')}>{m.ours ? account : 'Viewer'}</span>
          {m.ours && m.state === 'shadow' && <span>Preview only · never sent</span>}
          {m.ours && m.state && m.state !== 'replied' && m.state !== 'shadow' ? <Status tone={STATUS[m.state][1]}>{STATUS[m.state][0]}</Status> : <span>{ago(m.at)}</span>}
          {m.id === c.id && c.state !== 'review' && c.state !== 'unknown' && <Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status>}
          {several && m.id === c.id && c.state === 'review' && <span className="font-medium text-primary">Replying to this</span>}</p>
        <p className={cn('max-w-[min(88%,28rem)] rounded-[18px] px-4 py-3 text-base wrap-break-word whitespace-pre-wrap',
          m.ours ? cn('rounded-br-[4px] bg-(--primary)/10 dark:bg-(--primary)/15', ours) : 'rounded-tl-[4px] bg-muted',
          several && !m.ours && (m.id === c.id ? 'ring-2 ring-primary/50' : 'text-muted-foreground'))}>{m.body || 'Waiting for comment text'}</p>
      </li>)}
    </ol>
    {c.error && c.state !== 'unknown' && <p className="px-4 pb-5 text-destructive @3xl/main:px-6">{c.error}</p>}
    {c.state === 'unknown' && <div className="space-y-3 px-4 pb-5 @3xl/main:px-6">
      <div className="space-y-1 rounded-lg bg-warning/10 p-4 text-warning"><h3 className="flex items-center gap-2 text-base font-semibold"><CircleAlert size={16} />Delivery unconfirmed</h3>
        <p>Check the {network} post{!url && ` (${c.post_id})`} before marking this sent or not sent. We won’t retry automatically.</p></div>
      {url && <Button className="@max-3xl/main:h-11 @max-3xl/main:w-full" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer noopener" />}>Check {network} post <ArrowUpRight /></Button>}
    </div>}
  </>;
}
