import { ArrowLeft, CircleAlert, ListFilter } from 'lucide-react';
import Link from 'next/link';
import { Access } from '../../components/access';
import { Empty } from '../../components/bits';
import { Jump } from '../../components/client';
import { LinkMenu } from '../../components/filter-menu';
import { PlatformIcon } from '../../components/platform-icon';
import { accounts, bankFor, commentControl, isId, replyVideos } from '../../lib/comments';
import { platform } from '../../lib/format';
import { channels, settle } from '../../lib/posts';
import { can, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { BankEditor } from '../comments/bank-editor';
import { AccountSettings, PauseComments } from '../comments/controls';

const MODES = { off: 'Off', shadow: 'Preview', live: 'Live' };
type Query = { edit?: string; mode?: string; override?: string };
const href = (query: Query) => `/settings?${new URLSearchParams([['view', 'comments'], ...Object.entries(query).filter((e): e is [string, string] => !!e[1])])}`;

/** What Glacier may load and send on each account, and the replies it may use. `raw` is the page's query string. */
export async function CommentSettings({ raw }: { raw: Record<string, string | string[] | undefined> }) {
  if (await studioAccess() !== 'open') return <div className="px-4 pt-4 md:px-5"><Access /><Empty>Sign in to see comment settings.</Empty></div>;
  const [{ paused }, list, live, editor] = await Promise.all([commentControl(), accounts(), settle(channels()), can('editor')]);
  const query: Query = {
    edit: isId(raw.edit) ? raw.edit : undefined, mode: typeof raw.mode === 'string' && Object.hasOwn(MODES, raw.mode) ? raw.mode : undefined,
    override: raw.override === 'default' || isId(raw.override) ? raw.override : undefined,
  };
  const names = new Map(live?.map(c => [c.id, c.name]));
  const shown = list.filter(a => !query.mode || a.mode === query.mode).map(a => ({ ...a, name: names.get(a.integration) || a.brand }));
  const editing = isId(query.override) ? await bankFor({ video: query.override }) : null;
  const current = shown.find(a => a.channel_id === query.edit) ?? (editing ? shown.find(a => a.brand_id === editing.brandId) : shown[0]);
  const open = !!(query.override || (current && query.edit));
  const back = href({ ...query, edit: undefined, override: undefined });
  const select = (edit: string, override?: string) => href({ ...query, edit, override });
  const view = query.override === 'default' && current ? await bankFor({ brand: current.brand_id }) : editing;
  const videos = current && !query.override ? await replyVideos(current.brand_id) : [];
  return <div className="grid flex-1 @3xl/main:grid-cols-[clamp(300px,36%,420px)_minmax(0,1fr)]">
    <section aria-label="Accounts" className={cn('min-w-0 @3xl/main:border-r', open && '@max-3xl/main:hidden')}>
      <div className="border-b px-4 py-3">
        <div className="flex items-center justify-between gap-2"><h2 className="text-base font-semibold">Accounts</h2>
          <LinkMenu label="Filter by mode" icon={<ListFilter />} value={query.mode ?? ''} options={[
            { value: '', label: 'All modes', href: href({ ...query, mode: undefined, edit: undefined, override: undefined }) },
            ...Object.entries(MODES).map(([mode, label]) => ({ value: mode, label, href: href({ ...query, mode, edit: undefined, override: undefined }) })),
          ]} />
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 text-muted-foreground">{shown.length} connected {shown.length === 1 ? 'account' : 'accounts'}
          {editor && <PauseComments paused={paused} />}
        </div>
      </div>
      {shown.map(a => <Link key={a.channel_id} href={select(a.channel_id)} data-nav-row aria-current={current === a ? 'true' : undefined}
        className="flex min-h-13 min-w-0 items-center gap-3 border-b px-4 py-2 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @3xl/main:aria-current:bg-muted">
        <PlatformIcon identifier={a.platform} size={16} />
        <span className="flex min-w-0 flex-1 flex-col"><span className="truncate font-medium">{a.name}</span>
          <span className="truncate text-xs text-muted-foreground">{platform(a.platform).name}{a.brand !== a.name && ` · ${a.brand}`}</span></span>
        {a.error && <CircleAlert size={14} className="shrink-0 text-destructive" aria-label="Account error" />}
        <span className={cn('shrink-0', a.mode !== 'live' && 'text-muted-foreground')}>{MODES[a.mode]}</span>
      </Link>)}
      {!shown.length && <Empty>{query.mode ? 'No accounts in this mode.' : 'No accounts yet. A new channel shows up here within 15 minutes.'}</Empty>}
    </section>
    <section key={query.override ?? current?.channel_id} className={cn('min-w-0 px-4 pb-6 wrap-anywhere @3xl/main:px-6', !open && '@max-3xl/main:hidden')}>
      <Link href={query.override && current ? select(current.channel_id) : back} className={cn('flex h-11 items-center gap-2 border-b font-medium', !query.override && '@3xl/main:hidden')}>
        <ArrowLeft size={16} />{query.override && current ? current.name : 'Accounts'}
      </Link>
      {query.override ? view && (!query.edit || current?.brand_id === view.brandId)
        ? <BankEditor key={`${view.brandId}-${view.bank?.version ?? 'new'}`} {...view} editor={editor} /> : <Empty>Reply settings unavailable.</Empty>
        : current && <AccountSettings key={`${current.channel_id}-${current.account_id}-${current.mode}-${current.first_enabled}-${current.replies_enabled}-${current.daily_limit}`}
          account={current} name={current.name} modes={MODES} editor={editor} defaults={select(current.channel_id, 'default')}>
          {/* A native select, because a brand can have hundreds of videos. */}
          <Jump label="Choose video" value="" options={[{ value: '', label: videos.length ? 'Choose video' : 'No videos', href: select(current.channel_id) },
            ...videos.map(v => ({ value: v.id, label: v.title, href: select(current.channel_id, v.id) }))]} />
        </AccountSettings>}
    </section>
  </div>;
}
