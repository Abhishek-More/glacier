import { ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, CircleAlert, Film, Layers, Search, SlidersHorizontal } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty, Status, type Tone } from '../../components/bits';
import { Jump, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { SidebarTrigger } from '../../components/ui/sidebar';
import {
  accounts, bankFor, brands, commentControl, inbox, isId, PAGE_SIZE, QUEUES, replyVideos, STATES,
  type Account, type Comment, type State,
} from '../../lib/comments';
import { ago, compact, platform, today } from '../../lib/format';
import { channels, posts, settle } from '../../lib/postiz';
import { isDemo } from '../../lib/session';
import { studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { AccountSettings, CommentActions, PauseComments } from './controls';
import { BankEditor } from './bank-editor';

export default function Page({ searchParams }: PageProps<'/comments'>) {
  return <Suspense fallback={<Empty>Loading…</Empty>}><Comments searchParams={searchParams} /></Suspense>;
}

const VIEWS = { inbox: 'Inbox', accounts: 'Accounts' };
const MODES = { off: 'Off', shadow: 'Preview', live: 'Live' };
const LABELS = { review: 'Review', issues: 'Issues', queued: 'Queued', all: 'All' };
const STATUS: Record<State, [string, Tone]> = {
  review: ['Needs review', 'warning'], quarantined: ['Quarantined', 'danger'], pending: ['Classifying', 'neutral'],
  ready: ['Queued', 'accent'], sending: ['Sending', 'accent'], shadow: ['Preview', 'neutral'], replied: ['Replied', 'success'],
  failed: ['Failed', 'danger'], unknown: ['Delivery unconfirmed', 'warning'], ignored: ['Ignored', 'neutral'],
};
type Query = { view: keyof typeof VIEWS; brand?: string; channel?: string; state?: string; edit?: string; q?: string; page?: string; mode?: string; override?: string };
type Channel = Account & { name: string };
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1] && !(e[0] === 'view' && e[1] === 'inbox')));
  return params.size ? `/comments?${params}` : '/comments';
};
const row = 'flex min-w-0 border-b border-l-[3px] border-l-transparent pr-5 pl-[17px] hover:bg-muted/60 @3xl/main:aria-current:border-l-primary @3xl/main:aria-current:bg-tint';
const link = 'inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline';

async function Comments({ searchParams }: Pick<PageProps<'/comments'>, 'searchParams'>) {
  await io(); // The database and sign-in settings are only available at request time.
  if (await studioAccess() !== 'open') return <div className="p-5"><SidebarTrigger /><Access /><Empty>Sign in to see comments.</Empty></div>;
  const [raw, brandList, control, list, live] = await Promise.all([searchParams, brands(), commentControl(), accounts(),
    process.env.POSTIZ_URL && process.env.POSTIZ_API_KEY ? settle(channels()) : null]);
  const one = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() || undefined : undefined;
  const query: Query = {
    view: raw.view === 'accounts' ? 'accounts' : 'inbox',
    brand: isId(raw.brand) ? raw.brand : undefined, channel: isId(raw.channel) ? raw.channel : undefined,
    edit: raw.edit === 'default' || raw.edit === 'last' || isId(raw.edit) ? raw.edit : undefined,
    override: raw.override === 'default' || isId(raw.override) ? raw.override : undefined,
    q: one('q')?.slice(0, 100), state: one('state'), page: one('page'), mode: one('mode'),
  };
  const names = new Map(live?.data.map(c => [c.id, c.name]));
  const scoped = list.filter(a => !query.brand || a.brand_id === query.brand).map(a => ({ ...a, name: names.get(a.integration) || a.brand }));
  const paused = control.comments || control.paused;
  return <div className="@container/main flex h-[calc(100dvh-var(--demo-banner,0px))] min-w-0 flex-col overflow-hidden md:h-[calc(100dvh-1rem-var(--demo-banner,0px))] md:rounded-xl">
    <header className="flex h-16 shrink-0 items-center gap-2 border-b px-3 @max-3xl/main:[&:has(~_div_[data-detail-open])]:hidden @3xl/main:gap-4 @3xl/main:px-5">
      <SidebarTrigger className="-ml-1" />
      <span aria-hidden className="hidden h-5 border-l @3xl/main:block" />
      <nav aria-label="Comments" className="flex rounded-lg bg-muted p-[3px]">
        {Object.entries(VIEWS).map(([key, label]) => <Link key={key} href={href({ view: key as Query['view'] }, { brand: query.brand })}
          aria-current={query.view === key ? 'page' : undefined}
          className="rounded-md px-2 py-1.5 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:bg-background dark:aria-[current=page]:bg-input aria-[current=page]:text-primary aria-[current=page]:shadow-sm @3xl/main:px-4">{label}</Link>)}
      </nav>
      <div className="relative ml-auto min-w-0 max-w-44 [&_select]:h-9 [&_select]:truncate [&_select]:pl-8 [&>div]:max-w-full">
        <Layers size={16} className="pointer-events-none absolute top-2.5 left-2.5" />
        <Jump label="Filter by brand" value={query.brand ?? ''} options={[
          { value: '', label: 'All brands', href: href({ view: query.view }, {}) },
          ...brandList.map(b => ({ value: b.id, label: b.name, href: href({ view: query.view }, { brand: b.id }) })),
        ]} />
      </div>
      <div className="hidden @3xl/main:block"><PauseComments paused={control.comments} /></div>
    </header>
    {paused && <p className="bg-warning/10 px-5 py-3 text-warning">{control.paused
      ? <>Sending is stopped in <Link href="/automation" className="underline">Automation</Link>.</>
      : 'Comment sending is paused for every account.'}</p>}
    <div className="relative grid min-h-0 flex-1 grid-rows-1 @3xl/main:grid-cols-[clamp(330px,36%,480px)_minmax(0,1fr)]">
      {query.view === 'accounts' ? <Accounts query={query} accounts={scoped} paused={control.comments} />
        : <Inbox query={query} accounts={scoped} paused={paused} />}
    </div>
  </div>;
}

function Pager({ label, previous, next, children }: { label: string; previous?: string; next?: string; children: React.ReactNode }) {
  return <nav aria-label={label} className="ml-auto flex items-center gap-1 text-[13px] tabular-nums">
    <span className="mr-1 text-muted-foreground @3xl/main:mr-3">{children}</span>
    {([['Previous', previous, ChevronLeft], ['Next', next, ChevronRight]] as const).map(([action, url, Icon]) =>
      <Button key={action} variant="ghost" size="icon" aria-label={`${action} ${label}`} disabled={!url} nativeButton={false}
        render={url ? <Link href={url} scroll={false} /> : <span />}><Icon /></Button>)}
  </nav>;
}

async function Inbox({ query, accounts, paused }: { query: Query; accounts: Channel[]; paused: boolean }) {
  const state = STATES.find(s => s === query.state && s !== 'review');
  const queue = query.state && Object.hasOwn(QUEUES, query.state) ? query.state as keyof typeof QUEUES : 'all';
  const { rows, count, total, page } = await inbox({ ...query, page: Math.floor(Number(query.page)) || 1, states: state ? [state] : QUEUES[queue] });
  const index = query.edit === 'last' ? rows.length - 1 : Math.max(0, rows.findIndex(c => c.id === query.edit));
  const current = rows[index];
  const open = !!current && !!query.edit;
  const offset = (page - 1) * PAGE_SIZE;
  const position = offset + index + 1;
  const filter = (change: Partial<Query>) => href(query, { page: undefined, edit: undefined, ...change });
  const select = (edit?: string, number = page) => href(query, { edit, page: String(number) });
  const previous = position > 1 ? index ? select(rows[index - 1].id) : select('last', page - 1) : undefined;
  const next = position < total ? rows[index + 1] ? select(rows[index + 1].id) : select('default', page + 1) : undefined;
  // Removing a review pulls the first item of the following page onto this page.
  const advance = queue === 'all' ? next ?? previous : next && !rows[index + 1] ? select('last') : next ?? previous;
  return <>
    <section aria-label="Inbox" className={cn('flex min-w-0 flex-col @3xl/main:border-r', open && '@max-3xl/main:hidden')}>
      {current?.state !== 'review' && <Refresh active={false} />}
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
      <div key={select()} className="flex-1 overflow-y-auto">
        {rows.map(c => <Link key={c.id} href={select(c.id)} scroll={false} aria-current={current === c ? 'true' : undefined}
          className={cn(row, 'min-h-[115px] flex-col gap-[3px] py-[15px] @3xl/main:min-h-[120px] @3xl/main:pt-[18px]')}>
          <span className="flex items-center gap-2.5 font-semibold"><PlatformIcon identifier={c.platform} size={20} /><span className="truncate">{c.brand}</span>
            <span className="ml-auto shrink-0 text-[13px] font-normal text-muted-foreground">{ago(c.occurred_at).replace(/ ago$/, '')}</span></span>
          <span className="truncate text-[15px] font-semibold">{c.title || `Post ${c.post_id}`}</span>
          <span className="line-clamp-2 leading-[19px] wrap-anywhere text-muted-foreground">{c.external_id ? c.body || 'Waiting for comment text' : 'First comment on this post'}</span>
          {queue !== 'review' && <span><Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status></span>}
        </Link>)}
        {!current && <Empty>No comments in this view.</Empty>}
      </div>
      {!!total && <div className="flex h-13 shrink-0 items-center border-t px-5 [&_nav]:w-full [&_nav>span:first-child]:mr-auto">
        <Pager label="page" previous={page > 1 ? select(undefined, page - 1) : undefined} next={offset + rows.length < total ? select(undefined, page + 1) : undefined}>
          {offset + 1}–{offset + rows.length} of {total}
        </Pager>
      </div>}
    </section>
    <CommentActions open={open} selected={current && {
      id: current.id, state: current.state, platform: current.platform, channel: current.channel_id, live: !!current.eligible && !paused,
      account: accounts.find(a => a.channel_id === current.channel_id)?.name ?? current.brand, restore: select(current.id),
    }} back={select()} label={state ? STATUS[state][0] : LABELS[queue]} advance={advance ?? select()}
      pager={<Pager label="comment" previous={previous} next={next}>{position} of {total}</Pager>}>
      {current && <Detail comment={current} />}
    </CommentActions>
  </>;
}

async function postUrl(c: Comment) {
  if (await isDemo()) return c.preview_url;
  if (c.platform === 'youtube') return `https://www.youtube.com/watch?v=${encodeURIComponent(c.post_id)}${c.external_id ? `&lc=${encodeURIComponent(c.external_id)}` : ''}`;
  if (c.platform === 'facebook') return `https://www.facebook.com/${encodeURIComponent(c.post_id)}`;
  if (c.platform !== 'instagram' || !process.env.POSTIZ_URL || !process.env.POSTIZ_API_KEY) return null;
  const feed = await settle(posts(today()));
  const url = feed?.data.find(p => p.integration.id === c.integration && p.releaseId === c.post_id)?.releaseURL;
  return url && /^https:\/\/(www\.)?instagram\.com\//i.test(url) ? url : null;
}

async function Detail({ comment: c }: { comment: Comment }) {
  const url = await postUrl(c);
  const network = platform(c.platform).name;
  const post = <>
    <span className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground @3xl/main:h-[59px] @3xl/main:w-[84px]">
      {c.preview_url ? <video src={`${c.preview_url}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full object-cover" /> : <Film size={20} />}
    </span>
    <div className="min-w-0"><h2 className="line-clamp-2 text-[15px] leading-snug font-semibold tracking-tight @3xl/main:text-[23px]">{c.title || `Post ${c.post_id}`}</h2>
      <p className="mt-1 text-muted-foreground">{c.brand} · {network}</p></div>
  </>;
  return <>
    <div className="flex items-center gap-3 border-b py-5 @3xl/main:gap-4 @3xl/main:py-6">
      {c.video_id ? <Link className="flex min-w-0 flex-1 items-center gap-3 @3xl/main:gap-4" href={`/videos/${c.video_id}`}>{post}</Link> : post}
      {url && <a href={url} target="_blank" rel="noreferrer noopener" className={cn(link, 'ml-auto')} aria-label="View post"><span className="hidden @4xl/main:inline">View post</span><ArrowUpRight size={18} /></a>}
    </div>
    <div className="space-y-2 py-5 @3xl/main:py-7">
      <p className="flex flex-wrap items-center gap-2.5"><span className="font-medium">{c.external_id ? 'Viewer' : 'First comment'}</span>
        <span className="text-[13px] text-muted-foreground">{ago(c.occurred_at)}</span>
        {c.state !== 'review' && c.state !== 'unknown' && <Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status>}</p>
      <p className="w-fit max-w-[min(85%,28rem)] rounded-[18px] rounded-tl-sm bg-muted px-4 py-3 text-base leading-6 whitespace-pre-wrap @3xl/main:px-[18px] @3xl/main:py-[14px]">{c.external_id ? c.body || 'Waiting for comment text' : 'First comment on this post'}</p>
    </div>
    {c.response && <div className="mb-5 flex flex-col items-end gap-2 text-[#224078] dark:text-primary"><p className="font-medium">{c.state === 'shadow' ? 'Preview only · never sent' : c.state === 'review' ? 'Previous reply' : `Reply from ${c.brand}`}</p>
      <p className="max-w-[min(88%,28rem)] rounded-[18px] rounded-br-sm bg-tint px-4 py-3 text-base leading-6 whitespace-pre-wrap">{c.response}</p></div>}
    {c.error && c.state !== 'unknown' && <p className="mb-4 text-destructive">{c.error}</p>}
    {c.state === 'unknown' && <div className="space-y-3 pb-4">
      <div className="space-y-2 rounded-xl bg-warning/10 p-4 text-warning"><h3 className="flex items-center gap-2 text-base font-semibold"><CircleAlert size={18} />Delivery unconfirmed</h3>
        <p>Check the {network} post{!url && ` (${c.post_id})`} before marking this sent or not sent. We won’t retry automatically.</p></div>
      {url && <Button className="h-11 w-full" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer noopener" />}>Check {network} post <ArrowUpRight /></Button>}
    </div>}
  </>;
}

async function Accounts({ query, accounts, paused }: { query: Query; accounts: Channel[]; paused: boolean }) {
  const shown = accounts.filter(a => !query.mode || a.mode === query.mode);
  const editing = isId(query.override) ? await bankFor({ video: query.override }) : null;
  const current = shown.find(a => a.channel_id === query.edit) ?? (editing ? shown.find(a => a.brand_id === editing.brandId) : shown[0]);
  const open = !!(query.override || (current && query.edit));
  const back = href(query, { edit: undefined, override: undefined });
  const select = (edit: string, override?: string) => href(query, { edit, override });
  const view = query.override === 'default' && current ? await bankFor({ brand: current.brand_id }) : editing;
  const videos = current && !query.override ? await replyVideos(current.brand_id) : [];
  return <>
    <section className={cn('min-w-0 overflow-y-auto @3xl/main:border-r', open && '@max-3xl/main:hidden')}>
      <div className="border-b px-5 pt-6 pb-4">
        <div className="flex items-center justify-between"><h2 className="text-[23px] font-semibold tracking-tight">Accounts</h2>
          <Jump label="Filter by mode" value={query.mode ?? ''} options={[
            { value: '', label: 'All modes', href: href(query, { mode: undefined, edit: undefined, override: undefined }) },
            ...Object.entries(MODES).map(([mode, label]) => ({ value: mode, label, href: href(query, { mode, edit: undefined, override: undefined }) })),
          ]} />
        </div>
        <div className="mt-5 flex items-center justify-between gap-2 text-muted-foreground">{shown.length} connected {shown.length === 1 ? 'account' : 'accounts'}
          <div className="@3xl/main:hidden"><PauseComments paused={paused} /></div>
        </div>
      </div>
      {shown.map(a => <Link key={a.channel_id} href={select(a.channel_id)} aria-current={current === a ? 'true' : undefined} className={cn(row, 'min-h-20 items-center gap-3')}>
        <PlatformIcon identifier={a.platform} size={21} />
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-semibold">{a.name}</span>
          <span className="truncate text-[13px] text-muted-foreground">{platform(a.platform).name}{a.brand !== a.name && ` · ${a.brand}`}</span></span>
        {a.error && <CircleAlert size={16} className="text-destructive" aria-label="Account error" />}
        <span className={cn('flex w-20 items-center gap-2 font-medium', a.mode === 'live' ? 'text-success' : a.mode === 'shadow' ? 'text-primary' : 'text-muted-foreground')}>
          <span className="size-2 rounded-full bg-current" />{MODES[a.mode]}</span>
      </Link>)}
      {!shown.length && <Empty>{query.mode ? 'No accounts in this mode.' : 'No accounts registered yet.'}</Empty>}
    </section>
    <section key={query.override ?? current?.channel_id} data-detail-open={open || undefined} className={cn('min-w-0 overflow-y-auto px-5 pb-6 wrap-anywhere @3xl/main:px-8', !open && '@max-3xl/main:hidden')}>
      <Link href={query.override && current ? select(current.channel_id) : back} className={cn('flex h-14 items-center gap-2 border-b font-medium', !query.override && '@3xl/main:hidden')}>
        <ArrowLeft size={18} />{query.override && current ? current.name : 'Accounts'}
      </Link>
      {query.override ? view && (!query.brand || query.brand === view.brandId) && (!query.edit || current?.brand_id === view.brandId)
        ? <BankEditor key={`${view.brandId}-${view.bank?.version ?? 'new'}`} {...view} /> : <Empty>Reply settings unavailable.</Empty>
        : current && <AccountSettings key={`${current.channel_id}-${current.account_id}-${current.mode}-${current.first_enabled}-${current.replies_enabled}-${current.daily_limit}`}
          account={current} name={current.name} modes={MODES} defaults={select(current.channel_id, 'default')}>
          <Jump label="Choose video" value="" options={[{ value: '', label: videos.length ? 'Choose video' : 'No videos', href: select(current.channel_id) },
            ...videos.map(v => ({ value: v.id, label: v.title, href: select(current.channel_id, v.id) }))]} />
        </AccountSettings>}
    </section>
  </>;
}
