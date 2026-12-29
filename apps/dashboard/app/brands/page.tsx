import { Plus } from 'lucide-react';
import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { cache, Suspense } from 'react';
import { Access } from '../../components/access';
import { BrandMark, Empty, Message, Status, Unavailable } from '../../components/bits';
import { Refresh } from '../../components/client';
import { FilterMenu } from '../../components/filter-menu';
import { PlatformIcon } from '../../components/platform-icon';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { brandSettings, upcoming, type Brand } from '../../lib/brands';
import { platform } from '../../lib/format';
import { channels, settle, type Channel } from '../../lib/posts';
import { can, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { zone } from '../../lib/zone';
import { connectHref, OUTCOMES, PLATFORMS } from './connection';
import { Move, NewBrand } from './dialogs';

type Search = Pick<PageProps<'/brands'>, 'searchParams'>;

/** A brand's place on one platform. `problem` is what a person has to fix there. */
type Spot = { platform: string; channel?: Channel; problem?: string; /** Signing in again fixes it. */ expired?: boolean };
type Row = Brand & { spots: Spot[]; next: Date | null };

function spotOf(brand: Brand, key: string, live: Map<string, Channel>): Spot {
  const own = brand.channels.filter(c => c.platform === key);
  if (!own.length) return { platform: key };
  if (own.length > 1) return { platform: key, problem: `${own.length} channels` };
  const channel = live.get(own[0].id);
  if (!channel) return { platform: key, problem: 'Disconnected' };
  if (channel.disabled) return { platform: key, channel, problem: 'Turned off', expired: true };
  return { platform: key, channel, ...(channel.reconnect && { problem: 'Reconnect', expired: true }) };
}
const needy = (row: Row) => row.spots.some(s => s.problem);
const handle = (c: Channel) => c.profile ? `@${c.profile.replace(/^@/, '')}` : c.name;

const STATUSES: Record<string, { label: string; has: (row: Row) => boolean }> = {
  attention: { label: 'Needs attention', has: needy }, empty: { label: 'Nothing scheduled', has: row => !row.next },
};

/** Once per request, for the header and the page. `rows` is null when they can't be read. */
const load = cache(async (searchParams: Search['searchParams']) => {
  const [access, query] = await Promise.all([studioAccess(), searchParams]);
  const open = access === 'open';
  const [connected, brands, scheduled, owner, editor] = await Promise.all([settle(channels()), settle(brandSettings()), settle(upcoming()), open && can('owner'), open && can('editor')]);
  if (!connected || !brands) return { open, query, owner, editor, rows: null, shown: [], loose: [], groups: [] };
  const live = new Map(connected.map(c => [c.id, c]));
  const rows = brands.map((brand): Row => {
    const times = brand.channels.flatMap(c => scheduled?.get(c.id)?.next.getTime() ?? []);
    return { ...brand, spots: PLATFORMS.map(key => spotOf(brand, key, live)), next: times.length ? new Date(Math.min(...times)) : null };
  });
  const network = PLATFORMS.find(key => key === query.platform);
  const status = typeof query.status === 'string' && Object.hasOwn(STATUSES, query.status) ? query.status : '';
  const href = (change: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries({ platform: network ?? '', status, ...change }).filter(([, value]) => value));
    return next.size ? `/brands?${next}` : '/brands';
  };
  const placed = new Set(brands.flatMap(b => b.channels.map(c => c.id)));
  return {
    open, query, owner, editor, rows, loose: connected.filter(c => !placed.has(c.id)),
    // Brands with something to fix come first.
    shown: rows.filter(row => (!network || row.spots.some(s => s.platform === network && (s.channel || s.problem))) && (!status || STATUSES[status].has(row)))
      .sort((a, b) => Number(needy(b)) - Number(needy(a))),
    groups: [
      { label: 'Platform', value: network ?? '', options: [{ value: '', label: 'All', href: href({ platform: '' }) },
        ...PLATFORMS.map(key => ({ value: key, label: platform(key).name, href: href({ platform: key }), icon: <PlatformIcon identifier={key} size={16} /> }))] },
      { label: 'Status', value: status, options: [{ value: '', label: 'All', href: href({ status: '' }) },
        ...Object.entries(STATUSES).map(([value, { label }]) => ({ value, label, href: href({ status: value }) }))] },
    ],
  };
});

export default function Page({ searchParams }: PageProps<'/brands'>) {
  return <><Suspense fallback={<ShellLoading section="/brands" flush />}><Loaded searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ searchParams }: Search) {
  'use cache: private';
  cacheLife('page');
  return <Shell section="/brands" flush count={<Count searchParams={searchParams} />} header={<Actions searchParams={searchParams} />}><Brands searchParams={searchParams} /></Shell>;
}

async function Count({ searchParams }: Search) {
  const { rows, shown } = await load(searchParams);
  return rows && shown.length;
}

async function Actions({ searchParams }: Search) {
  const { rows, groups, editor } = await load(searchParams);
  return <>
    {!!rows?.length && <FilterMenu groups={groups} clear="/brands" />}
    {editor && <NewBrand />}
  </>;
}

const COLUMN = 'hidden @3xl/main:table-cell';

async function Brands({ searchParams }: Search) {
  const [{ open, query, owner, editor, rows, shown, loose }, timeZone] = await Promise.all([load(searchParams), zone()]);
  const when = new Intl.DateTimeFormat('en-US', { timeZone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return <>
    {!open && <div className="border-b px-4 py-3 md:px-5"><Access /></div>}
    <Refresh />
    <Message ok={query.connection === 'saved'} className="border-b px-4 py-3 md:px-5">{open && OUTCOMES.get(query.connection)}</Message>
    {!!rows && loose.map(c => <div key={c.id} className="flex items-center gap-3 border-b px-4 py-2 md:px-5">
      <PlatformIcon identifier={c.identifier} size={16} />
      <p className="flex min-w-0 flex-1 items-center gap-2.5"><span className="truncate font-medium">{handle(c)}</span> <Status tone="warning">Not in a brand</Status></p>
      {editor && <Move channel={{ id: c.id, label: `${handle(c)} on ${platform(c.identifier).name}`, platform: platform(c.identifier).key }}
        places={rows.map(b => ({ id: b.id, name: b.name, full: b.channels.some(o => o.platform === platform(c.identifier).key) }))} />}
    </div>)}
    {!rows ? <Unavailable /> : !rows.length ? <Empty>No brands yet. Make one, then connect its YouTube, Instagram and Facebook.</Empty>
      : !shown.length ? <Empty>No brands match. <Link href="/brands" className="text-primary">Clear</Link></Empty>
      : <Table aria-label="Brands" className="@3xl/main:table-fixed">
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4 md:pl-5">Brand</TableHead>
            {PLATFORMS.map(key => <TableHead key={key} className={cn(COLUMN, 'w-[17%]')}><span className="flex items-center gap-2"><PlatformIcon identifier={key} size={14} />{platform(key).name}</span></TableHead>)}
            <TableHead className="pr-4 text-right md:pr-5 @3xl/main:w-[19%]">Next post</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="[&_tr:last-child]:border-b">
          {shown.map(row => <TableRow key={row.id} className="relative">
            {/* Takes the space the other columns leave, so a long name is cut off instead of widening the table. */}
            <TableCell className="w-full max-w-0 py-2.5 pl-4 md:pl-5 @3xl/main:w-auto @3xl/main:py-0">
              <div className="flex items-center gap-2.5">
                <BrandMark brand={row} />
                <div className="min-w-0">
                  <Link href={`/brands/${row.id}`} data-nav-row title={row.name} className="block truncate rounded-sm font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset">{row.name}</Link>
                  <Compact spots={row.spots} />
                </div>
              </div>
            </TableCell>
            {row.spots.map(spot => <TableCell key={spot.platform} className={COLUMN}><div className="flex items-center"><Cell spot={spot} brand={row} owner={owner} /></div></TableCell>)}
            <TableCell className="pr-4 text-right md:pr-5">{row.next ? <time dateTime={row.next.toISOString()}>{when.format(row.next)}</time> : <span className="text-muted-foreground">Nothing scheduled</span>}</TableCell>
          </TableRow>)}
        </TableBody>
      </Table>}
  </>;
}

/** The platforms under a brand's name, where there is no room for their columns. */
function Compact({ spots }: { spots: Spot[] }) {
  const own = spots.filter(s => s.channel || s.problem), problem = own.find(s => s.problem);
  return <p className="mt-0.5 flex items-center gap-2 text-muted-foreground @3xl/main:hidden">
    {own.map(s => <PlatformIcon key={s.platform} identifier={s.platform} size={14} />)}
    {problem ? <Status tone="warning">{problem.problem}</Status> : !own.length && 'No channels'}
    <span className="sr-only">{own.map(s => platform(s.platform).name).join(', ')}</span>
  </p>;
}

/** The links sit above the one that covers the row. */
function Cell({ spot: { platform: key, channel, problem, expired }, brand, owner }: { spot: Spot; brand: Brand; owner: boolean }) {
  const name = platform(key).name;
  if (problem) {
    const status = <Status tone="warning">{problem}</Status>;
    return expired && channel && owner ? <a href={connectHref(key, { channel: channel.id })} aria-label={`Reconnect ${brand.name} on ${name}`} className="relative z-10 rounded-sm hover:underline focus-ring">{status}</a> : status;
  }
  if (channel) return <span title={channel.name} className="truncate">{handle(channel)}</span>;
  if (!owner) return <span className="text-muted-foreground">–</span>;
  return <a href={connectHref(key, { brand: brand.id })} aria-label={`Connect ${name} to ${brand.name}`}
    className="relative z-10 inline-flex items-center gap-1.5 rounded-sm text-muted-foreground hover:text-foreground focus-ring"><Plus className="size-3.5" aria-hidden />Connect</a>;
}
