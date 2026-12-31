import { CalendarDays, ChartLine, Database, Layers, MessageSquare, Wallet, type LucideIcon } from 'lucide-react';
import { cacheLife } from 'next/cache';
import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { Status, type Tone } from '../../components/bits';
import { Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Column, Group, Row } from '../../components/settings';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { ThemeToggle } from '../../components/theme';
import { buttonVariants } from '../../components/ui/button';
import { Views } from '../../components/views';
import { billingOn, forSale } from '../../lib/billing';
import { accounts, commentControl } from '../../lib/comments';
import { costs } from '../../lib/costs';
import { alertSettings, health, isStudio, owner } from '../../lib/data';
import { count, ago, platform, today, zoneLabel } from '../../lib/format';
import { nativeSyncs } from '../../lib/native-analytics';
import { budgets, maintenanceHealth, managesPeople, people, storageSummary, team } from '../../lib/people';
import { planUsage } from '../../lib/plan';
import { channels, posts, queueHealth, settle, timer } from '../../lib/posts';
import { isDemo } from '../../lib/session';
import { can, publicOrigin, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { zone, ZONES } from '../../lib/zone';
import { MAX_DAYS } from '../analytics/range';
import { connectHref } from '../brands/connection';
import { manageBilling, subscribe } from './actions';
import { Alerts } from './alerts';
import { ToStripe } from './billing';
import { Checked } from './client';
import { People } from './people';
import { StorageLimits } from './storage';
import { Team } from './team';
import { TimeZone } from './time-zone';

type View = 'general' | 'team' | 'health' | 'people';
type Issue = { id: string; name: string; reason: string; platform?: string; action?: React.ReactNode };
type Check = { now: string; last?: Date | number | null; status: string; tone: Tone; issues?: Issue[] };
type Result<T extends (...args: never[]) => Promise<unknown>> = Awaited<ReturnType<T>> | null;

const HOUR = 3_600_000;
const GRID = 'flex items-center gap-3 px-4 md:px-5 @4xl/main:grid @4xl/main:grid-cols-[minmax(0,1.6fr)_minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.05fr)]';

const working = (now: string, last?: Check['last']): Check => ({ now, last, status: 'Working', tone: 'neutral' });
const unknown = (now: string): Check => ({ now, status: 'Unknown', tone: 'neutral' });
const attention = (issues: Issue[]) => `${issues.length} need${issues.length === 1 ? 's' : ''} attention`;
const names = new Intl.ListFormat('en-GB');
const latest = (dates: (Date | null | undefined)[]) => Math.max(0, ...dates.map(d => d ? +d : 0)) || null;
const NO_DATABASE = "Unknown while the database can't be reached";

export default function Page({ searchParams }: PageProps<'/settings'>) {
  return <>
    <Suspense fallback={<ShellLoading section="/settings" tabs={<></>} flush />}><Settings searchParams={searchParams} /></Suspense>
    <Suspense><Update searchParams={searchParams} /></Suspense>
  </>;
}

/** The other views are forms, which shouldn't change under someone who just opened them. */
async function Update({ searchParams }: Pick<PageProps<'/settings'>, 'searchParams'>) {
  return (await searchParams).view === 'health' && <Fresh />;
}

async function Tabs({ view }: { view: View }) {
  const [demo, operator] = await Promise.all([settle(isDemo()), settle(managesPeople())]);
  const all = [
    { key: 'general', label: 'General', href: '/settings' },
    { key: 'team', label: 'Team', href: '/settings?view=team' },
    { key: 'health', label: 'System health', href: '/settings?view=health' },
    { key: 'people', label: 'People', href: '/settings?view=people' },
  ];
  // The demo has no team, and only the operator has customers.
  return <Views label="Settings" value={view} items={all.filter(({ key }) => key === 'team' ? !demo : key !== 'people' || operator)} />;
}

const Frame = ({ view, header, children }: { view: View; header?: React.ReactNode; children: React.ReactNode }) =>
  <Shell section="/settings" tabs={<Tabs view={view} />} header={header} flush>{children}</Shell>;

async function Settings({ searchParams }: Pick<PageProps<'/settings'>, 'searchParams'>) {
  'use cache: private';
  cacheLife('page');
  const { view } = await searchParams;
  if (view === 'health') return <Health />;
  const list = view === 'people' && await settle(people());
  if (list) return <Frame view="people"><Column wide><People list={list} address={publicOrigin(await headers())} /><StorageLimits rows={await budgets()} /></Column></Frame>;
  const members = view === 'team' && await settle(team());
  if (members) return <Frame view="team"><Column wide><Team list={members} owner={await can('owner')} address={publicOrigin(await headers())} /></Column></Frame>;
  // Signed-out visitors never see a real address.
  const [alerts, email, studio, local, manages] = await Promise.all([
    settle(alertSettings()), isDemo().then(demo => demo ? null : settle(owner())), settle(isStudio()), zone(), can('owner'),
  ]);
  const [storage, plan] = await Promise.all([settle(storageSummary()), settle(planUsage())]);
  const mb = (bytes: number) => (bytes / 1e6).toLocaleString('en-US', { maximumFractionDigits: 2 });
  return <Frame view="general"><Column>
    <section>
      <h2 className="text-base font-semibold">Preferences</h2>
      <div className="mt-3 divide-y rounded-lg border bg-card">
        <Row title="Appearance" detail="Saved in this browser."><ThemeToggle /></Row>
        <Row title="Time zone" detail={<>Glacier uses {zoneLabel(local)}, except in Publishing, where everyone sees and picks times in their own.{manages
          ? ' If you change it, posts already scheduled still go out at the same moment, and brands keep their usual posting times.' : ' Only the owner can change it.'}</>}>
          {manages && <TimeZone zone={local} zones={ZONES} />}
        </Row>
      </div>
    </section>
    {plan && <Plan plan={plan} owner={manages} />}
    {storage && <section>
      <h2 className="text-base font-semibold">Storage</h2>
      <div className="mt-3 divide-y rounded-lg border bg-card">
        <Row title="Your uploads" detail="Includes reserved space and files awaiting deletion."><span className="tabular-nums">{mb(storage.used)} of {mb(storage.cap)} MB</span></Row>
        <Row title="Workspace" detail="Shared by everyone on your team."><span className="tabular-nums">{mb(storage.workspace_used)} of {mb(storage.workspace_cap)} MB</span></Row>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">Keep your own copies. Unused uploads expire after 24 hours and published files 48 hours after the last destination. Drafts keep files for 14 days after an edit and failed posts for 7 days.</p>
    </section>}
    {/* The emails go to the owner. */}
    {manages && <Alerts settings={alerts} email={email ?? ''} studio={studio !== false} />}
  </Column></Frame>;
}

function Plan({ plan, owner }: { plan: NonNullable<Result<typeof planUsage>>; owner: boolean }) {
  const of = ({ used, limit }: { used: number; limit: number | null }) => limit === null ? `${used}, no limit` : `${used} of ${limit}`;
  const { used, limit } = plan.ai_usd_this_month;
  const rows = [
    ['Brands', of(plan.brands)], ['Scheduled videos', of(plan.scheduled_videos)], ['People', of(plan.people)], ['AI this month', `$${used.toFixed(2)} of $${limit.toFixed(2)}`],
    ['Analytics', plan.analytics_days === MAX_DAYS ? 'Last 2 years' : `Last ${plan.analytics_days} days`], ['Automatic replies', plan.ai_picks_automatic_replies ? 'Keywords and AI' : 'Exact keywords'],
  ];
  const offers = owner && plan.name === 'Free' ? forSale() : [];
  return <>
    <Group title={`${plan.name} plan${plan.usd_a_month ? `, $${plan.usd_a_month} a month` : ''}`}
      detail={plan.name === 'Beta' ? 'Free while Glacier is in beta.' : 'If you go over a limit, you keep what you have but can’t add more.'}
      action={owner && plan.stripe_customer && billingOn() && <ToStripe action={manageBilling}>Manage billing</ToStripe>}>
      {rows.map(([title, value]) => <Row key={title} title={title}><span className="tabular-nums">{value}</span></Row>)}
    </Group>
    {offers.length > 0 && <Group title="Upgrade" detail="You pay on Stripe’s page, and can cancel at any time.">
      {offers.map((offer, i) => <Row key={offer.plan} title={`${offer.name}, $${offer.usd_a_month} a month`} detail={`${offer.includes[0].toUpperCase()}${offer.includes.slice(1)}.`}>
        <ToStripe action={subscribe.bind(null, offer.plan)} main={!i}>Upgrade to {offer.name}</ToStripe>
      </Row>)}
    </Group>}
  </>;
}

async function Health() {
  const [db, connected, feed, clock, replies, control, synced, bills, access, studio, manages, queue, maintenance] = await Promise.all([
    settle(health()), settle(channels()), settle(posts(today())), settle(timer()), settle(accounts()), settle(commentControl()),
    settle(nativeSyncs()), settle(costs()), studioAccess(), settle(isStudio()), settle(can('owner')), settle(queueHealth()), settle(maintenanceHealth()),
  ]);
  const services: [string, LucideIcon, string | null, Check][] = [
    ['Publishing', CalendarDays, '/publishing', publishing(clock, feed)],
    ['Channels', Layers, '/brands', social(connected, access === 'open' && !!manages)],
    ['Comments', MessageSquare, '/comments', comments(replies, control)],
    ['Analytics', ChartLine, '/analytics', analytics(synced, connected)],
    ['Costs', Wallet, '/costs', billing(bills)],
    ['Database', Database, null, db ? working(`Answered in ${db.latency} ms`, Date.now())
      : { now: 'Queries are failing', status: 'Unreachable', tone: 'danger' }],
  ];
  if (queue) {
    const age = queue.oldest_seconds ?? 0;
    const detail = [`${queue.due} due`, `${queue.retrying} retrying`, age >= 60 && `oldest due ${Math.floor(age / 60)} min ago`].filter(Boolean).join(' · ');
    services.splice(1, 0,
      ['Post queue', CalendarDays, '/publishing', age >= 300 ? { now: detail, status: 'Delayed', tone: 'danger' } : working(detail)],
      ['Last 24 hours', ChartLine, '/publishing', { now: `${queue.live} published · ${queue.failed} failed`, status: queue.failed ? 'Check posts' : 'No failures', tone: queue.failed ? 'danger' : 'neutral' }],
      ['Channel sync', Layers, '/brands', { now: `${queue.limited} rate limited · ${queue.sync_errors} with errors`,
        status: queue.limited || queue.sync_errors ? 'Waiting to retry' : 'No errors', tone: 'neutral' }]);
  }
  if (maintenance) {
    const last = maintenance.checked_at;
    const check: Check = maintenance.overdue
      ? { last, now: 'Check the hourly costs job', status: 'Overdue', tone: 'danger' }
      : maintenance.ok === false
        ? { last, now: 'Check the worker logs for cleanup or storage errors', status: 'Failed', tone: 'danger' }
        : last ? working('Hourly cleanup completed', last)
          : { now: 'Waiting for the first hourly run', status: 'Pending', tone: 'neutral' };
    services.push(['Maintenance', Database, '/settings?view=people', check]);
  }
  // Customers only see what their own posts depend on.
  const shown = studio !== false ? services : services.filter(([name]) => name !== 'Costs' && name !== 'Database');
  return <Frame view="health" header={<Checked at={Date.now()} />}>
    <Refresh />
    <div aria-hidden className={cn(GRID, 'hidden h-9 border-b text-xs text-muted-foreground')}>
      <span>Service</span><span>Right now</span><span>Last update</span><span>Status</span>
    </div>
    <ul>
      {shown.map(([name, Icon, href, check]) => <li key={name} className="border-b">
        <div className={cn(GRID, 'min-h-11 py-2')}>
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <p className="font-medium">{href ? <Link href={href} className="hover:underline">{name}</Link> : name}</p>
              <p className="text-muted-foreground @4xl/main:hidden">{check.now}</p>
            </div>
          </div>
          <p className="hidden pr-4 @4xl/main:block">{check.now}</p>
          <p className="hidden text-muted-foreground @4xl/main:block">{check.last ? ago(check.last) : '–'}</p>
          <div className="shrink-0"><Status tone={check.tone}>{check.status}</Status></div>
        </div>
        {!!check.issues?.length && <ul className="pb-2">
          {check.issues.map(issue => <li key={issue.id} className={cn(GRID, 'min-h-9 py-1')}>
            <div className="min-w-0 flex-1 pl-7">
              <p className="flex items-center gap-2 font-medium">
                {issue.platform && <PlatformIcon identifier={issue.platform} size={16} />}
                <span className="truncate">{issue.name}</span>
                {issue.platform && <span className="sr-only">on {platform(issue.platform).name}</span>}
              </p>
              <p className="text-muted-foreground @4xl/main:hidden">{issue.reason}</p>
            </div>
            <p className="hidden pr-4 text-muted-foreground @4xl/main:col-span-2 @4xl/main:block">{issue.reason}</p>
            {issue.action && <div className="shrink-0">{issue.action}</div>}
          </li>)}
        </ul>}
      </li>)}
    </ul>
  </Frame>;
}

function publishing(clock: Result<typeof timer>, feed: Result<typeof posts>): Check {
  if (!clock || !feed) return unknown(NO_DATABASE);
  const queued = feed.filter(p => p.state === 'QUEUE').length;
  if (clock.stopped) return { now: `The timer isn’t running, so ${queued ? `${count(queued, 'scheduled post')} won’t` : 'scheduled posts won’t'} go out`, last: clock.last, status: 'Stopped', tone: 'danger' };
  return working(`${count(queued, 'post')} scheduled in the next 30 days`, clock.last);
}

function social(connected: Result<typeof channels>, open: boolean): Check {
  if (!connected) return unknown(NO_DATABASE);
  const issues = connected.filter(c => c.disabled || c.reconnect).map((c): Issue => ({
    id: c.id, name: c.name, platform: c.identifier, reason: c.disabled ? 'Turned off' : 'The sign-in ended, so nothing can be posted',
    // Signing in again also turns a channel back on.
    action: open && <a href={connectHref(platform(c.identifier).key, { channel: c.id })} aria-label={`Reconnect ${c.name}`} className={cn(buttonVariants({ variant: 'outline' }))}>Reconnect</a>,
  }));
  if (issues.length) return { now: `Posts to ${issues.length} of ${count(connected.length, 'channel')} will not go out`, status: attention(issues), tone: 'warning', issues };
  return working(`${count(connected.length, 'channel')} connected`);
}

function comments(all: Result<typeof accounts>, control: Result<typeof commentControl>): Check {
  if (!all || !control) return unknown(NO_DATABASE);
  const on = all.filter(a => a.mode !== 'off');
  const last = latest(on.map(a => a.last_poll_at));
  if (!on.length) return { now: 'Comments are turned off for every brand', status: 'Off', tone: 'neutral' };
  if (control.paused) return { now: 'No comments are checked or answered', last, status: 'Paused', tone: 'neutral' };
  const issues = on.filter(a => a.error).map((a): Issue => ({ id: a.channel_id, name: a.brand, platform: a.platform, reason: a.error! }));
  if (issues.length) return { now: `Problems on ${issues.length} of ${count(on.length, 'channel')}`, last, status: attention(issues), tone: 'warning', issues };
  // The worker checks every 15 minutes.
  if (Date.now() - (last ?? 0) > HOUR) return { now: 'New comments are not being checked', last, status: 'Behind', tone: 'warning' };
  return working(`Checking ${count(on.length, 'channel')} for new comments`, last);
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
  if (issues.length) return { now: `Views are out of date for ${issues.length} of ${count(synced.accounts.length, 'channel')}`, last, status: attention(issues), tone: 'warning', issues };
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
  if (issues.length) return { now: `${count(issues.length, 'source')} not updating`, last, status: attention(issues), tone: 'warning', issues };
  if (!reporting.length) return { now: 'No costs collected this month yet', status: 'No data', tone: 'neutral' };
  return working(`Costs from ${names.format(reporting.map(r => r.label))}`, last);
}
