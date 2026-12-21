import Link from 'next/link';
import { Access } from '../../components/access';
import { Empty, Panel, Status, type Tone } from '../../components/bits';
import { LocalTime, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Shell } from '../../components/shell';
import { Button } from '../../components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '../../components/ui/tabs';
import {
  accounts, bankFor, bankStatuses, brands, brandVideos, commentControl, inbox, isId, STATES, type Account, type BankStatus, type Comment, type State,
} from '../../lib/comments';
import { ago, platform } from '../../lib/format';
import { channels, settle } from '../../lib/postiz';
import { studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { AccountSettings, BankEditor, CommentActions, Jump, PauseComments } from './controls';

export default function Page({ searchParams }: PageProps<'/comments'>) {
  return <Shell title="Comments" section="/comments"><Comments searchParams={searchParams} /></Shell>;
}

const STATE_LABEL: Record<State, [string, Tone]> = {
  review: ['Needs review', 'warning'],
  quarantined: ['Quarantined', 'danger'],
  pending: ['Classifying', 'neutral'],
  ready: ['Queued', 'accent'],
  sending: ['Sending', 'accent'],
  shadow: ['Shadow', 'neutral'],
  replied: ['Replied', 'success'],
  failed: ['Failed', 'danger'],
  unknown: ['Outcome unknown', 'warning'],
  ignored: ['Ignored', 'neutral'],
};
const VIEWS = { inbox: 'Inbox', banks: 'Reply banks', accounts: 'Accounts' } as const;
type View = keyof typeof VIEWS;
type Query = { view: View; brand?: string; channel?: string; state?: string; edit?: string };

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined);
const href = (query: Query, change: Partial<Query>) => {
  const params = new URLSearchParams(Object.entries({ ...query, ...change }).filter((e): e is [string, string] => !!e[1] && e[1] !== 'inbox'));
  return params.size ? `/comments?${params}` : '/comments';
};
const warning = 'flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning';

async function Comments({ searchParams }: Pick<PageProps<'/comments'>, 'searchParams'>) {
  const [access, raw] = await Promise.all([studioAccess(), searchParams]);
  // Viewer comments, replies and banks never render without an unlocked session; nothing is read before this check.
  if (access !== 'open') return <>
    <Access />
    <Empty>Comments, replies and reply banks are private. Unlock the dashboard to see them.</Empty>
  </>;

  const view = (one(raw.view) ?? 'inbox') as View;
  const query: Query = {
    view: view in VIEWS ? view : 'inbox',
    brand: isId(one(raw.brand)) ? one(raw.brand) : undefined,
    channel: isId(one(raw.channel)) ? one(raw.channel) : undefined,
    state: one(raw.state),
    edit: one(raw.edit),
  };
  const [brandList, control] = await Promise.all([brands(), commentControl()]);
  return <>
    <Refresh active={false} />
    <Access />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Tabs value={query.view}>
        <TabsList aria-label="Comments">
          {Object.entries(VIEWS).map(([key, label]) => <TabsTrigger key={key} value={key} nativeButton={false}
            render={<Link href={href(query, { view: key as View, channel: undefined, state: undefined, edit: undefined })} />}>{label}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <Jump label="Filter by brand" value={query.brand ?? ''} options={[
        { value: '', label: 'All brands', href: href(query, { brand: undefined, channel: undefined, edit: undefined }) },
        ...brandList.map(b => ({ value: b.id, label: b.name, href: href(query, { brand: b.id, channel: undefined, edit: undefined }) })),
      ]} />
    </div>
    {(control.paused || control.comments) && <p className={warning}>
      <span>{control.comments ? 'Comment sending is paused.' : <>Automation is paused in <Link href="/automation" className="underline">Automation</Link>, which also stops comment sending.</>} Nothing is sent until it resumes.</span>
      {query.view !== 'accounts' && <Link href={href(query, { view: 'accounts', channel: undefined, state: undefined, edit: undefined })} className="underline">Accounts</Link>}
    </p>}
    {query.view === 'inbox' ? <Inbox query={query} live={!control.paused && !control.comments} />
      : query.view === 'banks' ? <Banks query={query} brandList={brandList} />
      : <Accounts query={query} control={control} />}
  </>;
}

/** Postiz account names by integration id; falls back to the platform name when Postiz is unavailable. */
async function accountNames() {
  const live = await settle(channels());
  const names = new Map(live?.data.map(c => [c.id, c.name]));
  return (a: Pick<Account, 'integration' | 'platform'>) => names.get(a.integration) ?? platform(a.platform).name;
}

const postUrl = (c: Comment) => c.platform === 'youtube'
  ? `https://www.youtube.com/watch?v=${encodeURIComponent(c.post_id)}${c.external_id ? `&lc=${encodeURIComponent(c.external_id)}` : ''}`
  : c.platform === 'facebook' ? `https://www.facebook.com/${encodeURIComponent(c.post_id)}` : null;

async function Inbox({ query, live }: { query: Query; live: boolean }) {
  const state = (STATES as readonly string[]).includes(query.state ?? '') ? query.state as State : query.state === 'all' ? undefined : 'review';
  const [data, list, name] = await Promise.all([
    inbox({ state, brand: query.brand, channel: query.channel }), accounts(), accountNames(),
  ]);
  const byChannel = new Map(list.map(a => [a.channel_id, a]));
  const scoped = list.filter(a => !query.brand || a.brand_id === query.brand);
  const total = [...data.counts.values()].reduce((a, b) => a + b, 0);
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Comment status" className="flex flex-wrap gap-1.5">
        {[...STATES, 'all' as const].map(s => {
          const count = s === 'all' ? total : data.counts.get(s) ?? 0;
          if (!count && s !== state && s !== 'review' && s !== 'all') return null;
          const current = s === (state ?? 'all');
          return <Button key={s} variant={current ? 'secondary' : 'outline'} size="sm" className="rounded-full" nativeButton={false}
            render={<Link href={href(query, { state: s === 'review' ? undefined : s })} aria-current={current ? 'page' : undefined} />}>
            {s === 'all' ? 'All' : STATE_LABEL[s][0]}<span className="tabular-nums text-muted-foreground">{count}</span>
          </Button>;
        })}
      </nav>
      {scoped.length > 1 && <Jump label="Filter by account" value={query.channel ?? ''} options={[
        { value: '', label: 'All accounts', href: href(query, { channel: undefined }) },
        ...scoped.map(a => ({ value: a.channel_id, label: `${name(a)} · ${platform(a.platform).name}`, href: href(query, { channel: a.channel_id }) })),
      ]} />}
    </div>
    <Panel title={state ? STATE_LABEL[state][0] : 'All comments'} action={data.rows.length === 100 ? 'Newest 100' : undefined}>
      {!data.rows.length ? <Empty>{state === 'review' ? 'Nothing needs review.' : 'No comments here.'}</Empty> : <ul>{data.rows.map(c => {
        const account = byChannel.get(c.channel_id);
        const [label, tone] = STATE_LABEL[c.state];
        const url = postUrl(c);
        return <li key={c.id} className="flex flex-col gap-2 border-b px-5 py-4 last:border-b-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
            <PlatformIcon identifier={c.platform} size={18} />
            <span className="font-[570] text-foreground">{account ? name(account) : platform(c.platform).name}</span>
            <span>· {c.brand} ·</span>
            <LocalTime value={c.occurred_at} />
            {c.video_id && <Link href={`/videos/${c.video_id}`} className="truncate text-primary">{c.title ?? 'Video'}</Link>}
            {url && <a href={url} target="_blank" rel="noreferrer noopener" className="text-primary">View post</a>}
            <span className="ml-auto"><Status tone={tone}>{label}</Status></span>
          </div>
          {/* Viewer text is untrusted: shown as plain text only, never as a link or markup. */}
          {c.external_id ? <p className="whitespace-pre-wrap wrap-anywhere">{c.body}</p> : <p className="font-medium">First comment on this post</p>}
          {c.intent && <p className="text-[13px] text-muted-foreground">Intent <span className="font-mono text-xs">{c.intent}</span></p>}
          {c.response && <p className="border-l-2 border-primary pl-3 whitespace-pre-wrap wrap-anywhere">
            <span className="block text-[13px] text-muted-foreground">{c.state === 'shadow' ? 'Would send (shadow, never replayed)' : c.manual ? 'Your reply' : 'Approved reply'}</span>
            {c.response}
          </p>}
          {c.error && <p className="text-[13px] text-destructive">{c.error}</p>}
          {c.state === 'unknown' && <p className="text-[13px] text-warning">The platform didn’t confirm this reply and it is never retried automatically. Check the post, then record what happened.</p>}
          <CommentActions id={c.id} state={c.state} account={account ? name(account) : platform(c.platform).name}
            live={live && account?.mode === 'live'} />
        </li>;
      })}</ul>}
    </Panel>
  </>;
}

const bankLabel = (bank: Pick<BankStatus, 'approved'> | undefined): [string, Tone] =>
  !bank ? ['No bank', 'neutral'] : bank.approved ? ['Approved', 'success'] : ['Draft · needs approval', 'warning'];
const row = 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b px-5 py-3.5 last:border-b-0 hover:bg-muted/50';

async function Banks({ query, brandList }: { query: Query; brandList: { id: string; name: string }[] }) {
  const target = query.edit === 'default' && query.brand ? { brand: query.brand } : isId(query.edit) ? { video: query.edit } : null;
  const [statuses, editing] = await Promise.all([bankStatuses(), target ? bankFor(target) : null]);
  const brand = query.brand ?? editing?.brandId;
  const [label, tone] = bankLabel(editing?.bank ? { approved: !!editing.bank.approved_at } : undefined);
  return <>
    {editing && <Panel title={editing.video ? `Reply bank · ${editing.video.title}` : `Brand default · ${editing.brand}`}
      action={<Status tone={tone}>{label}</Status>}>
      <div className="flex flex-col gap-1 border-b px-5 py-3.5 text-[13px] text-muted-foreground">
        {editing.video
          ? <p>Approved replies here override the brand default for the same intent on this video’s posts. <Link href={`/videos/${editing.video.id}`} className="text-primary">Open video</Link></p>
          : <p>Used for manual posts, and for any intent a video’s approved bank doesn’t cover.</p>}
        {!editing.bank && <p className="text-warning">{editing.video
          ? 'No bank yet. The comment worker drafts one from the narration; if generation failed or hasn’t run, write one here.'
          : 'No brand default yet. Write one to answer comments on manual posts.'}</p>}
        {editing.bank && <p>Last saved {ago(editing.bank.updated_at)}{editing.bank.approved_at && <> · approved <LocalTime value={editing.bank.approved_at} /></>}. Saving any change removes approval.</p>}
      </div>
      <BankEditor key={`${editing.video?.id ?? editing.brandId}:${editing.bank?.version ?? 'new'}`} bank={editing.bank && {
        id: editing.bank.id, version: editing.bank.version, approved: !!editing.bank.approved_at,
        first_comment: editing.bank.first_comment, replies: editing.bank.replies,
      }} brand={editing.brandId} video={editing.video?.id} />
    </Panel>}
    {target && !editing && <p className={warning}>That bank’s video or brand no longer exists.</p>}
    {brand ? <BrandBanks query={{ ...query, brand }} statuses={statuses} name={brandList.find(b => b.id === brand)?.name ?? 'Brand'} /> : <Panel title="Brands">
      {!brandList.length ? <Empty>No brands yet.</Empty> : <ul>{brandList.map(b => {
        const mine = statuses.filter(s => s.niche_id === b.id);
        const [label, tone] = bankLabel(mine.find(s => !s.video_id));
        const videos = mine.filter(s => s.video_id);
        const drafts = videos.filter(s => !s.approved).length;
        return <li key={b.id}><Link href={href(query, { brand: b.id })} className={row}>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-[570]">{b.name}</span>
            <span className="text-[13px] text-muted-foreground">{videos.length - drafts} approved video bank{videos.length - drafts === 1 ? '' : 's'}{drafts ? ` · ${drafts} awaiting approval` : ''}</span>
          </span>
          <Status tone={tone}>Default: {label}</Status>
        </Link></li>;
      })}</ul>}
    </Panel>}
  </>;
}

async function BrandBanks({ query, statuses, name }: { query: Query & { brand: string }; statuses: BankStatus[]; name: string }) {
  const videos = await brandVideos(query.brand);
  const byVideo = new Map(statuses.filter(s => s.video_id).map(s => [s.video_id!, s]));
  const [label, tone] = bankLabel(statuses.find(s => s.niche_id === query.brand && !s.video_id));
  return <>
    <Panel title={`${name} default`}>
      <Link href={href(query, { edit: 'default' })} className={row}>
        <span className="text-muted-foreground">Replies for manual posts and intents a video bank doesn’t cover.</span>
        <Status tone={tone}>{label}</Status>
      </Link>
    </Panel>
    <Panel title="Video banks" action="Newest 50">
      {!videos.length ? <Empty>No posted videos for this brand yet.</Empty> : <ul>{videos.map(v => {
        const [vLabel, vTone] = bankLabel(byVideo.get(v.id));
        return <li key={v.id}><Link href={href(query, { edit: v.id })} aria-current={query.edit === v.id ? 'true' : undefined}
          className={cn(row, query.edit === v.id && 'bg-primary/5')}>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-[570]">{v.title}</span>
            <span className="text-[13px] text-muted-foreground">{ago(v.created_at)} · {v.status}</span>
          </span>
          <Status tone={vTone}>{vLabel}</Status>
        </Link></li>;
      })}</ul>}
    </Panel>
  </>;
}

async function Accounts({ query, control }: { query: Query; control: { paused: boolean; comments: boolean } }) {
  const [list, name, statuses] = await Promise.all([accounts(), accountNames(), bankStatuses()]);
  const approved = new Set(statuses.filter(s => s.approved && !s.empty).map(s => s.niche_id));
  const shown = list.filter(a => !query.brand || a.brand_id === query.brand);
  return <>
    <Panel title="Comment sending" action={<PauseComments paused={control.comments} />}>
      <p className="px-5 py-3.5 text-muted-foreground">
        {control.comments ? 'Paused. No first comment or reply is sent on any account.' : control.paused
          ? 'Automation is paused, which also stops every comment send.' : 'Running. Each account below still needs its own mode.'}
        {' '}Shadow records what would be sent and never replays it later. Live sends only approved replies, up to the daily limit.
      </p>
    </Panel>
    <Panel title="Accounts">
      {!shown.length ? <Empty>No accounts registered yet. The comment worker adds each account from its configuration, switched off.</Empty>
        : <ul>{shown.map(a => <li key={a.channel_id} className="border-b last:border-b-0">
          <AccountSettings key={`${a.account_id}-${a.mode}-${a.first_enabled}-${a.replies_enabled}-${a.daily_limit}`}
            account={a} name={name(a)} approved={approved.has(a.brand_id)} />
        </li>)}</ul>}
    </Panel>
  </>;
}
