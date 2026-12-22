import { ArrowLeft, ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, CircleAlert, Film, Plus, Search, SlidersHorizontal } from 'lucide-react';
import Link from 'next/link';
import { Access } from '../../components/access';
import { Empty, Status, type Tone } from '../../components/bits';
import { Jump, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Shell } from '../../components/shell';
import { Button } from '../../components/ui/button';
import { Input } from '../../components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  accounts, approvedBrands, bankFor, brands, commentControl, inbox, isId, PAGE_SIZE, QUEUES, replyOptions, replySets, STATES, videoContext,
  type Account, type Comment, type State,
} from '../../lib/comments';
import { ago, compact, platform, today } from '../../lib/format';
import { channels, posts, settle } from '../../lib/postiz';
import { studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { AccountSettings, CommentActions, PauseComments } from './controls';
import { BankEditor } from './bank-editor';

export default function Page({ searchParams }: PageProps<'/comments'>) {
  return <Shell title="Comments" section="/comments"><Comments searchParams={searchParams} /></Shell>;
}

const VIEWS = { inbox: 'Inbox', banks: 'Saved replies', accounts: 'Accounts' };
const MODES = { off: 'Off', shadow: 'Preview', live: 'Live' };
const LABELS = { review: 'Review', issues: 'Issues', queued: 'Queued', all: 'All' };
const STATUS: Record<State, [string, Tone]> = {
  review: ['Needs review', 'warning'], quarantined: ['Quarantined', 'danger'], pending: ['Classifying', 'neutral'],
  ready: ['Queued', 'accent'], sending: ['Sending', 'accent'], shadow: ['Preview', 'neutral'], replied: ['Replied', 'success'],
  failed: ['Failed', 'danger'], unknown: ['Delivery unconfirmed', 'warning'], ignored: ['Ignored', 'neutral'],
};
type Query = { view: keyof typeof VIEWS; brand?: string; channel?: string; state?: string; edit?: string; target?: string; q?: string; page?: string; sets?: string; mode?: string };
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1] && !(e[0] === 'view' && e[1] === 'inbox')));
  return params.size ? `/comments?${params}` : '/comments';
};
const row = 'flex min-w-0 items-center gap-3 border-b py-4 hover:bg-muted/60 @3xl/main:px-3 @3xl/main:aria-current:rounded-xl @3xl/main:aria-current:border-transparent @3xl/main:aria-current:bg-[#EAF0FF]';
const title = 'text-[23px] leading-8 font-semibold tracking-tight';
const link = 'inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline';

async function Comments({ searchParams }: Pick<PageProps<'/comments'>, 'searchParams'>) {
  if (await studioAccess() !== 'open') return <><Access /><Empty>Sign in to see comments and saved replies.</Empty></>;
  const [raw, brandList, control] = await Promise.all([searchParams, brands(), commentControl()]);
  const one = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() || undefined : undefined;
  const view = one('view');
  const query: Query = {
    view: view === 'banks' || view === 'accounts' ? view : 'inbox',
    brand: isId(raw.brand) ? raw.brand : undefined, channel: isId(raw.channel) ? raw.channel : undefined,
    edit: raw.edit === 'default' || isId(raw.edit) ? raw.edit : undefined, target: isId(raw.target) ? raw.target : undefined,
    q: one('q')?.slice(0, 100),
    state: one('state'), page: one('page'), sets: one('sets'), mode: one('mode'),
  };
  const paused = control.comments || control.paused;
  return <div className="mx-auto -mt-3 w-full max-w-7xl lg:-mt-5">
    <div className="flex flex-wrap-reverse items-center justify-between gap-x-4 border-b @max-3xl/main:[&:has(~_[data-detail-open])]:hidden">
      <Tabs value={query.view}>
        <TabsList variant="line" aria-label="Comments" className="gap-6 px-0 group-data-horizontal/tabs:h-12 *:flex-none *:px-0 *:after:bg-primary *:data-active:text-primary @3xl/main:gap-8 @3xl/main:group-data-horizontal/tabs:h-14">
          {Object.entries(VIEWS).map(([key, label]) => <TabsTrigger key={key} value={key} nativeButton={false}
            render={<Link href={href({ view: key as Query['view'] }, { brand: query.brand })} />}>{label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <div className="flex min-w-0 items-center justify-between gap-3 py-2 @max-2xl/main:w-full">
        <div className="min-w-0 max-w-44 truncate [&_select]:max-w-full"><Jump label="Filter by brand" value={query.brand ?? ''} options={[
          { value: '', label: 'All brands', href: href({ view: query.view }, {}) },
          ...brandList.map(b => ({ value: b.id, label: b.name, href: href({ view: query.view }, { brand: b.id }) })),
        ]} /></div>
        {!paused && <span className="hidden items-center gap-2 text-[13px] text-muted-foreground @4xl/main:flex"><span className="size-2 rounded-full bg-success" />Sending on</span>}
        <PauseComments paused={control.comments} />
      </div>
    </div>
    {paused && <p className="mt-3 rounded-lg bg-warning/10 px-4 py-3 text-warning">{control.paused
      ? <>Sending is stopped in <Link href="/automation" className="underline">Automation</Link>.</>
      : 'Comment sending is paused for every account.'}</p>}
    {query.view === 'banks' ? <Banks query={query} /> : <ChannelView query={query} paused={paused} />}
  </div>;
}

function Split({ list, children, open, back, next }: {
  list: React.ReactNode; children: React.ReactNode; open: boolean; back: string; next?: React.ReactNode;
}) {
  return <div data-detail-open={open || undefined} className="grid min-w-0 @3xl/main:grid-cols-[minmax(330px,38%)_minmax(0,1fr)]">
    <div className={cn('min-w-0 pt-4 @3xl/main:sticky @3xl/main:top-0 @3xl/main:max-h-dvh @3xl/main:self-start @3xl/main:overflow-y-auto @3xl/main:border-r @3xl/main:pt-6 @3xl/main:pr-5 @5xl/main:pr-6', open && '@max-3xl/main:hidden')}>{list}</div>
    <section className={cn('min-w-0 wrap-anywhere @3xl/main:pl-6 @5xl/main:pl-9', !open && '@max-3xl/main:hidden')}>
      <div className="flex items-center justify-between border-b py-3 @3xl/main:hidden">
        <Link href={back} className="flex items-center gap-2 py-1 text-base font-medium"><ArrowLeft size={18} />Back to list</Link>{next}
      </div>
      {children}
    </section>
  </div>;
}

function SearchBox({ query, label }: { query: Query; label: string }) {
  return <form action="/comments" role="search" className="relative min-w-0 flex-1">
    <button type="submit" aria-label="Search" className="absolute inset-y-0 left-0 px-2.5 text-muted-foreground"><Search size={17} /></button>
    <Input key={query.q} type="search" name="q" defaultValue={query.q} maxLength={100} aria-label={label} placeholder={label} className="h-10 pl-9" />
    {Object.entries(query).map(([key, value]) => value && !['q', 'page', 'edit', 'target'].includes(key) && <input key={key} type="hidden" name={key} value={value} />)}
  </form>;
}

function Cover({ src }: { src?: string | null }) {
  return src ? <video src={`${src}#t=0.5`} aria-hidden muted playsInline preload="metadata" className="size-full rounded-lg object-cover" />
    : <span className="flex size-full items-center justify-center rounded-lg bg-muted text-muted-foreground"><Film size={20} /></span>;
}

async function ChannelView({ query, paused }: { query: Query; paused: boolean }) {
  const [list, live] = await Promise.all([accounts(), process.env.POSTIZ_URL && process.env.POSTIZ_API_KEY ? settle(channels()) : null]);
  const names = new Map(live?.data.map(c => [c.id, c.name]));
  const scoped = list.filter(a => !query.brand || a.brand_id === query.brand).map(a => ({ ...a, name: names.get(a.integration) || a.brand }));
  if (query.view === 'inbox') return <Inbox query={query} paused={paused} accounts={scoped} />;
  const shown = scoped.filter(a => !query.mode || a.mode === query.mode);
  const current = shown.find(a => a.channel_id === query.edit) ?? shown[0];
  const approved = current && (await approvedBrands()).has(current.brand_id);
  return <Split open={!!query.edit && !!current} back={href(query, { edit: undefined })} list={<>
    <div className="flex items-center justify-between"><h2 className={title}>Accounts</h2>
      <Jump label="Filter by mode" value={query.mode ?? ''} options={[
        { value: '', label: 'All modes', href: href(query, { mode: undefined, edit: undefined }) },
        ...Object.entries(MODES).map(([mode, label]) => ({ value: mode, label, href: href(query, { mode, edit: undefined }) })),
      ]} />
    </div>
    <p className="py-4 text-muted-foreground">{shown.length} connected {shown.length === 1 ? 'account' : 'accounts'}</p>
    {shown.map(a => <Link key={a.channel_id} href={href(query, { edit: a.channel_id })} aria-current={current === a ? 'true' : undefined} className={cn(row, 'min-h-20')}>
      <PlatformIcon identifier={a.platform} size={21} />
      <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-semibold">{a.name}</span>
        <span className="truncate text-[13px] text-muted-foreground">{platform(a.platform).name}{a.brand !== a.name && ` · ${a.brand}`}</span></span>
      {a.error && <CircleAlert size={16} className="text-destructive" aria-label="Account error" />}
      <span className={cn('flex w-20 items-center gap-2 font-medium', a.mode === 'live' ? 'text-success' : a.mode === 'shadow' ? 'text-primary' : 'text-muted-foreground')}>
        <span className="size-2 rounded-full bg-current" />{MODES[a.mode]}</span>
    </Link>)}
    {!current && <Empty>{query.mode ? 'No accounts in this mode.' : 'No accounts registered yet.'}</Empty>}
  </>}>
    {current && <AccountSettings key={`${current.channel_id}-${current.account_id}-${current.mode}-${current.first_enabled}-${current.replies_enabled}-${current.daily_limit}`}
      account={current} name={current.name} approved={approved} modes={MODES} />}
  </Split>;
}

async function Inbox({ query, accounts, paused }: { query: Query; accounts: (Account & { name: string })[]; paused: boolean }) {
  const state = STATES.find(s => s === query.state && s !== 'review');
  const queue = query.state && Object.hasOwn(QUEUES, query.state) ? query.state as keyof typeof QUEUES : state ? 'all' : 'review';
  const { rows, count, total, page } = await inbox({ ...query, page: Math.floor(Number(query.page)) || 1, states: state ? [state] : QUEUES[queue] });
  const index = Math.max(0, rows.findIndex(c => c.id === query.edit));
  const current = rows[index];
  const offset = (page - 1) * PAGE_SIZE;
  const filter = (change: Partial<Query>) => href(query, { page: undefined, edit: undefined, ...change });
  const selectedAccount = accounts.find(a => a.channel_id === query.channel);
  const next = index + 1 < rows.length ? href(query, { edit: rows[index + 1].id }) : filter({ page: String(page + 1), edit: 'default' });
  return <Split open={!!current && (query.edit === 'default' || current.id === query.edit)} back={href(query, { edit: undefined })}
    next={<div className="flex items-center gap-3 text-muted-foreground">{offset + index + 1} of {total}
      {offset + index + 1 < total && <Link aria-label="Next comment" href={next} className="p-2"><ChevronRight size={18} /></Link>}</div>} list={<>
    {current?.state !== 'review' && <Refresh active={false} />}
    <nav aria-label="Comment status" className="flex rounded-full bg-muted p-[3px] text-[13px] @5xl/main:text-sm">
      {Object.entries(LABELS).map(([key, label]) => <Link key={key} href={filter({ state: key })} aria-current={queue === key ? 'true' : undefined}
        className="flex h-[34px] flex-auto items-center justify-center gap-1.5 rounded-full font-medium text-muted-foreground hover:text-foreground aria-current:bg-background aria-current:font-semibold aria-current:text-foreground aria-current:shadow-sm">
        {label}{key !== 'all' && <span className={cn('text-[13px] tabular-nums', queue === key && 'text-primary', key === 'issues' && count(QUEUES.issues) && 'text-destructive')}>{compact(count(QUEUES[key as keyof typeof QUEUES]))}</span>}
      </Link>)}
    </nav>
    <div className="flex items-center gap-2.5 py-4"><SearchBox query={query} label="Search comments or posts" />
      <Popover key={`${query.channel}-${query.state}`}><PopoverTrigger render={<Button aria-label="Filters" className="h-10" variant={query.channel || state ? 'secondary' : 'outline'} />}>
        <SlidersHorizontal /><span className="hidden @5xl/main:inline">Filters</span>
      </PopoverTrigger><PopoverContent align="end" className="p-4 [&_select]:max-w-60">
        <span className="font-medium">Account</span><Jump label="Filter by account" value={query.channel ?? ''} options={[
          { value: '', label: 'All accounts', href: filter({ channel: undefined }) },
          ...accounts.map(a => ({ value: a.channel_id, label: `${a.name} · ${platform(a.platform).name}`, href: filter({ channel: a.channel_id }) })),
        ]} />
        <span className="font-medium">Status</span><Jump label="Filter by status" value={state ?? (queue === 'review' ? 'review' : '')} options={[
          { value: '', label: 'All statuses', href: filter({ state: 'all' }) },
          ...STATES.map(s => ({ value: s, label: STATUS[s][0], href: filter({ state: s }) })),
        ]} />
      </PopoverContent></Popover>
    </div>
    {(query.q || query.channel || state) && <div className="mb-3 flex items-center gap-2 text-[13px] text-muted-foreground">
      <span className="min-w-0 flex-1 truncate">{[query.q, selectedAccount?.name, state && STATUS[state][0]].filter(Boolean).join(' · ')}</span>
      <Link href={filter({ channel: undefined, q: undefined, state: queue })} className={link}>Clear filters</Link></div>}
    {rows.map(c => <Link key={c.id} href={href(query, { edit: c.id })} aria-current={current === c ? 'true' : undefined} className={cn(row, 'min-h-[92px] flex-col items-stretch justify-center gap-1.5 @3xl/main:min-h-[98px] @3xl/main:px-4')}>
      <span className="flex items-center gap-2"><PlatformIcon identifier={c.platform} size={20} /><span className="sr-only">{platform(c.platform).name}</span>
        <span className="truncate font-semibold">{c.brand}</span><span className="ml-auto shrink-0 text-[13px] text-muted-foreground">{ago(c.occurred_at)}</span></span>
      <span className="line-clamp-2 text-[15px] leading-[21px] wrap-anywhere">{c.external_id ? c.body || 'Waiting for comment text' : 'First comment on this post'}</span>
      {queue !== 'review' && <span className="self-start"><Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status></span>}
    </Link>)}
    {!current && <Empty>{queue === 'review' && !query.q && !query.channel ? 'Nothing needs review.' : 'No matching comments.'}</Empty>}
    {total > PAGE_SIZE && <div className="flex items-center gap-2 py-3 text-[13px] text-muted-foreground"><span className="mr-auto">{offset + 1}–{offset + rows.length} of {total}</span>
      {page > 1 && <Link aria-label="Previous page" className="p-2" href={filter({ page: String(page - 1) })}><ChevronLeft size={17} /></Link>}
      {offset + rows.length < total && <Link aria-label="Next page" className="p-2" href={filter({ page: String(page + 1) })}><ChevronRight size={17} /></Link>}
    </div>}
  </>}>
    {current && <Detail comment={current} name={accounts.find(a => a.channel_id === current.channel_id)?.name ?? current.brand} paused={paused} />}
  </Split>;
}

async function postUrl(c: Comment) {
  if (c.platform === 'youtube') return `https://www.youtube.com/watch?v=${encodeURIComponent(c.post_id)}${c.external_id ? `&lc=${encodeURIComponent(c.external_id)}` : ''}`;
  if (c.platform === 'facebook') return `https://www.facebook.com/${encodeURIComponent(c.post_id)}`;
  if (c.platform !== 'instagram' || !process.env.POSTIZ_URL || !process.env.POSTIZ_API_KEY) return null;
  const feed = await settle(posts(today()));
  const url = feed?.data.find(p => p.integration.id === c.integration && p.releaseId === c.post_id)?.releaseURL;
  return url && /^https:\/\/(www\.)?instagram\.com\//i.test(url) ? url : null;
}

async function Detail({ comment: c, name, paused }: { comment: Comment; name: string; paused: boolean }) {
  const [video, url, options] = await Promise.all([c.video_id ? videoContext(c.video_id) : null, postUrl(c),
    c.state === 'review' && c.eligible && !paused ? replyOptions(c) : []]);
  const network = platform(c.platform).name;
  return <>
    <div className="flex items-center gap-3 border-b py-5 @3xl/main:gap-4 @3xl/main:py-6">
      <span className="h-11 w-16 shrink-0 @3xl/main:h-[59px] @3xl/main:w-[84px]"><Cover src={video?.preview} /></span>
      <div className="min-w-0 flex-1"><h2 className="line-clamp-2 text-[15px] leading-snug font-semibold @3xl/main:text-[17px]">{c.title || `Post ${c.post_id}`}</h2>
        <p className="mt-1 text-muted-foreground">{c.brand} · {network}</p></div>
      {url && <a href={url} target="_blank" rel="noreferrer noopener" className={link} aria-label="View post"><span className="hidden @4xl/main:inline">View post</span><ArrowUpRight size={18} /></a>}
    </div>
    <div className="space-y-2 py-5 @3xl/main:space-y-3 @3xl/main:py-8">
      <p className="flex flex-wrap items-center gap-2 text-muted-foreground">{c.external_id ? 'Viewer comment' : 'First comment'} · {ago(c.occurred_at)}
        {c.state !== 'review' && c.state !== 'unknown' && <Status tone={STATUS[c.state][1]}>{STATUS[c.state][0]}</Status>}</p>
      <p className="max-w-[36rem] text-xl leading-snug font-[570] tracking-tight whitespace-pre-wrap @3xl/main:text-[25px]">{c.external_id ? c.body || 'Waiting for comment text' : 'First comment on this post'}</p>
    </div>
    {c.response && <div className="space-y-2 border-t py-5"><p className="font-medium text-muted-foreground">{c.state === 'shadow' ? 'Preview only · never sent' : c.state === 'review' ? 'Previous reply' : `Reply from ${name}`}</p>
      <p className="text-base whitespace-pre-wrap">{c.response}</p></div>}
    {c.error && c.state !== 'unknown' && <p className="mb-4 text-destructive">{c.error}</p>}
    {c.state === 'unknown' && <div className="space-y-4 border-b pb-5">
      <div className="space-y-2 rounded-xl bg-warning/10 p-4 text-warning"><h3 className="flex items-center gap-2 text-base font-semibold"><CircleAlert size={18} />Delivery unconfirmed</h3>
        <p>{network} didn’t confirm this reply. Check the post{!url && ` (${c.post_id})`} before marking it sent or not sent. We won’t retry automatically.</p></div>
      {url && <Button className="h-11 w-full" nativeButton={false} render={<a href={url} target="_blank" rel="noreferrer noopener" />}>Check {network} post <ArrowUpRight /></Button>}
    </div>}
    <CommentActions key={`${c.id}-${c.state}`} id={c.id} state={c.state} account={name} platform={c.platform} live={!!c.eligible && !paused} options={options} brand={c.brand_id} />
    {c.video_id && <div className="mt-5 space-y-3 border-t py-5"><div className="flex items-center justify-between">
      <h3 className="flex items-center gap-2 text-[15px] font-semibold"><BookOpen size={17} />{video?.script ? 'Video script' : 'Video'}</h3>
      <Link className={link} href={`/videos/${c.video_id}`}>Open video <ArrowUpRight size={16} /></Link></div>
      {video?.script && <p className="border-l-2 pl-3.5 text-[15px] leading-relaxed text-muted-foreground">{video.script}</p>}
    </div>}
  </>;
}

async function Banks({ query }: { query: Query }) {
  const all = await replySets(query.brand);
  const matches = all.filter(s => !query.q || `${s.brand} ${s.title ?? ''}`.toLowerCase().includes(query.q.toLowerCase()));
  const groups = query.sets === 'new' ? [['Create a set', matches.filter(s => !s.id)]] as const
    : query.sets === 'videos' ? [['All video replies', matches.filter(s => s.video_id)]] as const
    : [['Needs approval', matches.filter(s => s.id && !s.approved)], ['Brand defaults', matches.filter(s => !s.video_id && (!s.id || s.approved))],
        [query.q ? 'Videos' : 'Approved videos', matches.filter(s => s.video_id && (s.approved || (query.q && !s.id)))]] as const;
  const first = groups.find(([, items]) => items.length)?.[1][0];
  const choosing = query.sets === 'new' && !query.edit;
  const video = isId(query.edit) ? query.edit : !query.edit ? first?.video_id : null;
  const brand = query.edit === 'default' ? query.target ?? query.brand : first?.niche_id;
  const editing = choosing ? null : video ? await bankFor({ video }) : brand ? await bankFor({ brand }) : null;
  const view = editing && (!query.brand || editing.brandId === query.brand) ? editing : null;
  const back = href(query, { edit: undefined, target: undefined });
  return <Split open={!!query.edit && !!view} back={back} list={<>
    <div className="mb-5 flex items-center justify-between"><h2 className={title}>Reply sets</h2>
      {query.sets || query.q ? <Link className={link} href={href({ view: 'banks' }, { brand: query.brand })}>All sets</Link>
        : <Button variant="outline" size="lg" nativeButton={false} render={<Link href={href(query, { sets: 'new', edit: undefined, target: undefined })} />}><Plus />New set</Button>}
    </div>
    <SearchBox query={query} label="Find a brand or video" />
    {groups.map(([label, items]) => !!items.length && <div key={label}>
      <h3 className="pt-5 pb-3 font-medium text-muted-foreground">{label} <span className="ml-1">{items.length}</span></h3>
      {items.slice(0, !query.q && !query.sets && label === 'Approved videos' ? 3 : undefined).map(s => <Link key={s.video_id ?? s.niche_id}
        href={href(query, { edit: s.video_id ?? 'default', target: s.video_id ? undefined : s.niche_id, sets: query.sets === 'new' ? undefined : query.sets })} prefetch={false}
        aria-current={view?.brandId === s.niche_id && (view.video?.id ?? null) === s.video_id ? 'true' : undefined} className={cn(row, 'min-h-20')}>
        <span className="h-[41px] w-[58px] shrink-0">{s.video_id ? <Cover src={s.preview_url} /> : <span className="flex size-full items-center justify-center rounded-lg bg-muted font-semibold text-muted-foreground">{s.brand.split(/\s+/).map(w => w[0]).join('').slice(0, 2)}</span>}</span>
        <span className="flex min-w-0 flex-col gap-1"><span className="truncate text-[15px] font-semibold">{s.title || s.brand}</span>
          <span className="truncate text-[13px] text-muted-foreground">{s.video_id ? s.brand : 'Brand default'} · {s.id ? `${s.count} ${s.count === 1 ? 'reply' : 'replies'}` : 'Not set up'}</span></span>
      </Link>)}
    </div>)}
    {!first && <Empty>{query.sets === 'new' && !query.q ? 'Every available brand and video already has a set.' : 'No matching reply sets.'}</Empty>}
    {!query.sets && <Link className={cn(link, 'py-5')} href={href(query, { sets: 'videos', edit: undefined })}>All video replies <ChevronRight size={16} /></Link>}
  </>}>
    {choosing && first && <Empty>Choose a brand or video to create its first reply set.</Empty>}
    {view && <BankEditor key={`${view.video?.id ?? view.brandId}-${view.bank?.version ?? 'new'}`} {...view} />}
  </Split>;
}
