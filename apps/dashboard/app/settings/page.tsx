import { CalendarDays, ChartLine, Database, MessageSquare, RadioTower, Wallet, type LucideIcon } from 'lucide-react';
import { cacheLife } from 'next/cache';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { ThemeToggle } from '../../components/theme';
import { buttonVariants } from '../../components/ui/button';
import { accounts, commentControl } from '../../lib/comments';
import { costs } from '../../lib/costs';
import { alertSettings, health, isStudio, owner } from '../../lib/data';
import { ago, platform, today, zoneLabel } from '../../lib/format';
import { nativeSyncs } from '../../lib/native-analytics';
import { managesPeople, people, team } from '../../lib/people';
import { channels, posts, settle, timer } from '../../lib/posts';
import { isDemo } from '../../lib/session';
import { can, publicOrigin, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { zone, ZONES } from '../../lib/zone';
import { Alerts } from './alerts';
import { Checked } from './client';
import { CommentSettings } from './comments';
import { People } from './people';
import { Team } from './team';
import { TimeZone } from './time-zone';

type Tone = 'success' | 'warning' | 'danger' | 'neutral';
type Issue = { id: string; name: string; reason: string; platform?: string; action?: React.ReactNode };
type Check = { now: string; last?: Date | number | null; status: string; tone: Tone; issues?: Issue[] };
type Result<T extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<T>> | null;

const HOUR = 3_600_000;
const DOTS: Record<Tone, string> = { success: 'bg-success', warning: 'bg-warning', danger: 'bg-destructive', neutral: 'bg-muted-foreground' };
const GRID = 'flex items-center gap-3 @4xl/main:grid @4xl/main:grid-cols-[minmax(0,1.6fr)_minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.05fr)]';

const working = (now: string, last?: Check['last']): Check => ({ now, last, status: 'Working', tone: 'success' });
const unknown = (now: string): Check => ({ now, status: 'Unknown', tone: 'neutral' });
const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const attention = (issues: Issue[]) => `${issues.length} need${issues.length === 1 ? 's' : ''} attention`;
const names = new Intl.ListFormat('en-GB');
const latest = (dates: (Date | null | undefined)[]) => Math.max(0, ...dates.map(d => d ? +d : 0)) || null;
const NO_DATABASE = "Unknown while the database can't be reached";

export default function Page({ searchParams }: PageProps<'/settings'>) {
  return <>
    <Suspense fallback={<ShellLoading section="/settings" />}><Settings searchParams={searchParams} /></Suspense>
    <Suspense><Update searchParams={searchParams} /></Suspense>
  </>;
}

/** The other views are forms, which shouldn't change under someone who just opened them. */
async function Update({ searchParams }: Pick<PageProps<'/settings'>, 'searchParams'>) {
  return (await searchParams).view === 'health' && <Fresh />;
}

async function Views({ view }: { view: 'general' | 'team' | 'comments' | 'health' | 'people' }) {
  const [demo, operator] = await Promise.all([settle(isDemo()), settle(managesPeople())]);
  const all = [['general', 'General', '/settings'], ['team', 'Team', '/settings?view=team'], ['comments', 'Comments', '/settings?view=comments'],
    ['health', 'System health', '/settings?view=health'], ['people', 'People', '/settings?view=people']] as const;
  // The demo has no team, and only the operator has customers.
  const shown = all.filter(([key]) => key === 'team' ? !demo : key !== 'people' || operator);
  return <nav aria-label="Settings" className="-mt-2 flex gap-6 border-b">
    {shown.map(([key, label, href]) =>
      <Link key={key} href={href} aria-current={view === key ? 'page' : undefined}
        className="-mb-px border-b-2 border-transparent py-2.5 font-medium text-muted-foreground hover:text-foreground aria-[current=page]:border-primary aria-[current=page]:text-primary">{label}</Link>)}
  </nav>;
}

async function Settings({ searchParams }: Pick<PageProps<'/settings'>, 'searchParams'>) {
  'use cache: private';
  cacheLife('page');
  const raw = await searchParams;
  const { view } = raw;
  if (view === 'health') return <Health />;
  if (view === 'comments') return <Shell section="/settings"><Views view="comments" /><CommentSettings raw={raw} /></Shell>;
  const list = view === 'people' && await settle(people());
  if (list) return <Shell section="/settings"><Views view="people" /><People list={list} address={publicOrigin(await headers())} /></Shell>;
  const members = view === 'team' && await settle(team());
  if (members) return <Shell section="/settings"><Views view="team" /><Team list={members} owner={await can('owner')} address={publicOrigin(await headers())} /></Shell>;
  // Signed-out visitors never see a real address.
  const [alerts, email, studio, local, manages] = await Promise.all([
    settle(alertSettings()), await isDemo() ? null : settle(owner()), settle(isStudio()), zone(), can('owner'),
  ]);
  return <Shell section="/settings">
    <Views view="general" />
    <section className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-2xl border bg-card px-5 py-4 @xl/main:px-6">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Appearance</h2>
        <p className="text-muted-foreground">Saved in this browser.</p>
      </div>
      <ThemeToggle />
    </section>
    <section className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3 rounded-2xl border bg-card px-5 py-4 @xl/main:px-6">
      <div className="min-w-0 flex-1 basis-72">
        <h2 className="text-lg font-semibold tracking-tight">Time zone</h2>
        <p className="text-muted-foreground">Everyone here sees and picks times in {zoneLabel(local)}.{manages
          ? ' If you change it, posts already scheduled still go out at the same moment, and brands keep their usual posting times.' : ' Only the owner can change it.'}</p>
      </div>
      {manages && <TimeZone zone={local} zones={ZONES} />}
    </section>
    {/* The emails go to the owner. */}
    {manages && <Alerts settings={alerts} email={email ?? ''} studio={studio !== false} />}
  </Shell>;
}

async function Health() {
  const [db, connected, feed, clock, replies, control, synced, bills, access, studio, manages] = await Promise.all([
    settle(health()), settle(channels()), settle(posts(today())), settle(timer()), settle(accounts()), settle(commentControl()),
    settle(nativeSyncs()), settle(costs()), studioAccess(), settle(isStudio()), settle(can('owner')),
  ]);
  const services: [string, LucideIcon, string | null, Check][] = [
    ['Publishing', CalendarDays, '/publishing', publishing(clock, feed)],
    ['Channels', RadioTower, '/channels', social(connected, access === 'open' && !!manages)],
    ['Comments', MessageSquare, '/comments', comments(replies, control)],
    ['Analytics', ChartLine, '/analytics', analytics(synced, connected)],
    ['Costs', Wallet, '/costs', billing(bills)],
    ['Database', Database, null, db ? working(`Answered in ${db.latency} ms`, Date.now())
      : { now: 'Queries are failing', status: 'Unreachable', tone: 'danger' }],
  ];
  // Customers only see what their own posts depend on.
  const shown = studio !== false ? services : services.filter(([name]) => name !== 'Costs' && name !== 'Database');
  return <Shell section="/settings" header={<Checked at={Date.now()} />}>
    <Refresh />
    <Views view="health" />
    <div>
      <div aria-hidden className={cn(GRID, 'hidden border-b pb-2.5 font-medium text-muted-foreground')}>
        <span>Service</span><span>Right now</span><span>Last update</span><span>Status</span>
      </div>
      <ul>
        {shown.map(([name, Icon, href, check]) => <li key={name} className="border-b">
          <div className={cn(GRID, 'min-h-17.5 py-3')}>
            <div className="flex min-w-0 flex-1 items-center gap-3.5">
              <span aria-hidden className="grid size-9.5 shrink-0 place-items-center rounded-lg border bg-card"><Icon className="size-4.5" /></span>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold">{href ? <Link href={href} className="hover:text-primary">{name}</Link> : name}</p>
                <p className="text-[13px] text-muted-foreground @4xl/main:hidden">{check.now}</p>
              </div>
            </div>
            <p className="hidden pr-4 @4xl/main:block">{check.now}</p>
            <p className="hidden text-muted-foreground @4xl/main:block">{check.last ? ago(check.last) : '–'}</p>
            <p className={cn('flex shrink-0 items-center gap-2', check.tone === 'warning' && 'font-semibold text-warning', check.tone === 'danger' && 'font-semibold text-destructive')}>
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', DOTS[check.tone])} />
              <span className={cn(check.tone === 'success' && 'sr-only @4xl/main:not-sr-only')}>{check.status}</span>
            </p>
          </div>
          {!!check.issues?.length && <ul className="pb-3.5">
            {check.issues.map(issue => <li key={issue.id} className={cn(GRID, 'min-h-11.5 py-1.5')}>
              <div className="min-w-0 flex-1 pl-13">
                <p className="flex items-center gap-2.5 font-medium">
                  {issue.platform && <PlatformIcon identifier={issue.platform} size={20} />}
                  <span className="truncate">{issue.name}</span>
                  {issue.platform && <span className="sr-only">on {platform(issue.platform).name}</span>}
                </p>
                <p className="text-[13px] text-muted-foreground @4xl/main:hidden">{issue.reason}</p>
              </div>
              <p className="hidden pr-4 @4xl/main:col-span-2 @4xl/main:block">{issue.reason}</p>
              {issue.action && <div className="shrink-0">{issue.action}</div>}
            </li>)}
          </ul>}
        </li>)}
      </ul>
    </div>
  </Shell>;
}

function publishing(clock: Result<typeof timer>, feed: Result<typeof posts>): Check {
  if (!clock || !feed) return unknown(NO_DATABASE);
  const queued = feed.filter(p => p.state === 'QUEUE').length;
  if (clock.stopped) return { now: `The timer isn’t running, so ${queued ? `${plural(queued, 'scheduled post')} won’t` : 'scheduled posts won’t'} go out`, last: clock.last, status: 'Stopped', tone: 'danger' };
  return working(`${plural(queued, 'post')} scheduled in the next 30 days`, clock.last);
}

function social(connected: Result<typeof channels>, open: boolean): Check {
  if (!connected) return unknown(NO_DATABASE);
  const issues = connected.filter(c => c.disabled || c.reconnect).map((c): Issue => ({
    id: c.id, name: c.name, platform: c.identifier, reason: c.disabled ? 'Turned off' : 'The sign-in ended, so nothing can be posted',
    // Signing in again also turns a channel back on.
    action: open && <a href={`/channels/connect/${c.identifier}`} aria-label={`Reconnect ${c.name}`} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }))}>Reconnect</a>,
  }));
  if (issues.length) return { now: `Posts to ${issues.length} of ${plural(connected.length, 'account')} will not go out`, status: attention(issues), tone: 'warning', issues };
  return working(`${plural(connected.length, 'account')} connected`);
}

function comments(all: Result<typeof accounts>, control: Result<typeof commentControl>): Check {
  if (!all || !control) return unknown(NO_DATABASE);
  const on = all.filter(a => a.mode !== 'off');
  const last = latest(on.map(a => a.last_poll_at));
  if (!on.length) return { now: 'Replies are turned off for every account', status: 'Off', tone: 'neutral' };
  if (control.paused) return { now: 'No comments are checked or answered', last, status: 'Paused', tone: 'neutral' };
  const issues = on.filter(a => a.error).map((a): Issue => ({ id: a.channel_id, name: a.brand, platform: a.platform, reason: a.error! }));
  if (issues.length) return { now: `Problems on ${issues.length} of ${plural(on.length, 'account')}`, last, status: attention(issues), tone: 'warning', issues };
  // The worker checks every 15 minutes.
  if (Date.now() - (last ?? 0) > HOUR) return { now: 'New comments are not being checked', last, status: 'Behind', tone: 'warning' };
  return working(`Checking ${plural(on.length, 'account')} for new comments`, last);
}

function analytics(synced: Result<typeof nativeSyncs>, connected: Result<typeof channels>): Check {
  if (!synced) return unknown(NO_DATABASE);
  if (!synced.accounts.length) return { now: 'No views collected yet', status: 'No data', tone: 'neutral' };
  const last = latest([synced.checked, ...synced.accounts.map(a => a.synced)]);
  // Channel totals refresh once a day.
  const issues = synced.accounts.filter(a => Date.now() - +a.synced > 26 * HOUR).map((a): Issue => ({
    id: a.id, platform: a.platform, name: connected?.find(c => c.id === a.id)?.name ?? platform(a.platform).name,
    reason: `Views last updated ${ago(a.synced)}`,
  }));
  if (issues.length) return { now: `Views are out of date for ${issues.length} of ${plural(synced.accounts.length, 'account')}`, last, status: attention(issues), tone: 'warning', issues };
  return working(`Views from ${names.format(new Set(synced.accounts.map(a => platform(a.platform).name)))}`, last);
}

function billing(bills: Result<typeof costs>): Check {
  if (!bills) return unknown(NO_DATABASE);
  const { rows } = bills.period;
  const reporting = rows.filter(r => r.synced);
  const last = latest(reporting.map(r => r.synced));
  const issues = rows.filter(r => r.failed || r.stale).map((r): Issue => ({
    id: r.provider, name: r.label,
    reason: `${r.failed ? 'Sync failed' : 'No new reading'}${r.synced ? `, last updated ${ago(r.synced)}` : ''}`,
  }));
  if (bills.receiptsFailed) issues.push({ id: 'receipts', name: 'Receipts', reason: 'Sync failed. Earlier receipts are kept.' });
  if (issues.length) return { now: `${plural(issues.length, 'source')} not updating`, last, status: attention(issues), tone: 'warning', issues };
  if (!reporting.length) return { now: 'No costs collected this month yet', status: 'No data', tone: 'neutral' };
  return working(`Costs from ${names.format(reporting.map(r => r.label))}`, last);
}
