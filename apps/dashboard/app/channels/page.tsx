import { cacheLife } from 'next/cache';
import Link from 'next/link';
import { cache, Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty, Status, Unavailable, type Tone } from '../../components/bits';
import { Avatar, Refresh } from '../../components/client';
import { FilterMenu } from '../../components/filter-menu';
import { PlatformIcon } from '../../components/platform-icon';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { brandSettings } from '../../lib/brands';
import { isStudio, read } from '../../lib/data';
import { ago, compact, platform, today } from '../../lib/format';
import { channels, posts, settle, type Channel, type Post } from '../../lib/posts';
import { can, studioAccess } from '../../lib/studio';
import { cn } from '../../lib/utils';
import { Brands } from './brands';
import { Connect, Forget, Manage } from './manage';

type Search = Pick<PageProps<'/channels'>, 'searchParams'>;
type Query = Awaited<Search['searchParams']>;
/** An account's place in a brand: `id` is the account's, `brand` and `name` are the brand's. */
type Saved = { id: string; brand: string; name: string; platform: string };

const STATES = {
  connected: ['Connected', 'neutral'],
  reconnect: ['Reconnect', 'warning'],
  disabled: ['Disabled', 'neutral'],
  disconnected: ['Disconnected', 'danger'],
} as const satisfies Record<string, readonly [string, Tone]>;

/** A line of the table. Without `channel`, a brand's saved account that is no longer connected. */
type Row = { id: string; name: string; identifier: string; state: keyof typeof STATES; brand?: Saved; channel?: Channel };

/** How a sign-in through /channels/connect ended. */
const CONNECTION = new Map<unknown, string>([
  ['saved', 'Account connected.'],
  ['cancelled', 'Sign-in was cancelled.'],
  ['expired', 'That sign-in expired. Try again.'],
  ['owner', 'Only the owner of this workspace can connect accounts.'],
  ['permissions', 'Glacier needs every permission it asks for. Try again and leave them all on.'],
  ['none', 'That account has no YouTube channel, Facebook Page or linked Instagram account to connect. Create one there first, or try another account.'],
  ['setup', 'Add the platform’s app keys and TOKEN_KEY to the dashboard first.'],
  ['failed', 'The platform couldn’t complete the sign-in. Try again.'],
]);

/** What the table can be narrowed by. `of` gives a row's value in the address and its label. */
const FILTERS: { key: string; label: string; of: (row: Row) => [value: string, label: string]; icon?: (value: string) => React.ReactNode }[] = [
  { key: 'platform', label: 'Platform', of: row => [platform(row.identifier).key, platform(row.identifier).name], icon: value => <PlatformIcon identifier={value} size={16} /> },
  { key: 'brand', label: 'Brand', of: row => row.brand ? [row.brand.brand, row.brand.name] : ['none', 'None'] },
  { key: 'status', label: 'Status', of: row => [row.state, STATES[row.state][0]] },
];

/** The rows the address asks for, and the filters with something to choose between. Values that no row has are ignored. */
function narrow(rows: Row[], query: Query) {
  const filters = FILTERS.map(filter => {
    const options = [...new Map(rows.map(row => filter.of(row)))].sort((a, b) => a[1].localeCompare(b[1]));
    return { ...filter, options, value: options.find(([value]) => value === query[filter.key])?.[0] ?? '' };
  }).filter(filter => filter.options.length > 1);
  const href = (key: string, value: string) => {
    const next = new URLSearchParams(filters.map(f => [f.key, f.key === key ? value : f.value]).filter(([, chosen]) => chosen));
    return next.size ? `/channels?${next}` : '/channels';
  };
  return {
    shown: rows.filter(row => filters.every(f => !f.value || f.of(row)[0] === f.value)),
    groups: filters.map(f => ({
      label: f.label, value: f.value,
      options: [{ value: '', label: 'All', href: href(f.key, '') }, ...f.options.map(([value, label]) => ({ value, label, href: href(f.key, value), icon: f.icon?.(value) }))],
    })),
  };
}

function health(channel: Channel): Row['state'] {
  if (channel.disabled) return 'disabled';
  if (channel.reconnect) return 'reconnect';
  return 'connected';
}

/** Once per request, for the header and the page. `rows` is null when the accounts can't be read. */
const load = cache(async (searchParams: Search['searchParams']) => {
  const [access, query] = await Promise.all([studioAccess(), searchParams]);
  const open = access === 'open';
  const [connected, saved, recent, brands, studio, owner, editor] = await Promise.all([
    settle(channels()),
    settle(read(tx => tx<Saved[]>`select c.integration_id as id, n.id as brand, c.platform, coalesce(nullif(n.brand_name, ''), n.name) as name
      from channels c join niches n on n.id = c.niche_id`)),
    settle(posts(today())), settle(brandSettings()), settle(isStudio()), open && can('owner'), open && can('editor'),
  ]);
  const page = { open, query, recent, brands: brands ?? [], studio, owner, editor };
  if (!connected) return { ...page, rows: null, shown: [], groups: [] };
  const ids = new Set(connected.map(c => c.id));
  const brandOf = new Map(saved?.map(c => [c.id, c]));
  const rows: Row[] = [
    ...connected.toSorted((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier))
      .map((c): Row => ({ id: c.id, name: c.name, identifier: c.identifier, state: health(c), brand: brandOf.get(c.id), channel: c })),
    ...(saved ?? []).filter(c => !ids.has(c.id)).map((c): Row => ({ id: c.id, name: c.name, identifier: c.platform, state: 'disconnected', brand: c })),
  ];
  return { ...page, rows, ...narrow(rows, query) };
});

export default function Page({ searchParams }: PageProps<'/channels'>) {
  return <><Suspense fallback={<ShellLoading section="/channels" flush />}><Loaded searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ searchParams }: Search) {
  'use cache: private';
  cacheLife('page');
  return <Shell section="/channels" flush count={<Count searchParams={searchParams} />} header={<Actions searchParams={searchParams} />}><Channels searchParams={searchParams} /></Shell>;
}

async function Count({ searchParams }: Search) {
  const { rows, shown } = await load(searchParams);
  return rows && shown.length;
}

async function Actions({ searchParams }: Search) {
  const { groups, owner, studio } = await load(searchParams);
  return <>
    {!!groups.length && <FilterMenu groups={groups} clear="/channels" />}
    {owner && <Connect guide={studio === false} />}
  </>;
}

async function Channels({ searchParams }: Search) {
  const page = await load(searchParams);
  const { open, query, brands, editor } = page;
  const saved = query.connection === 'saved';
  const note = open && CONNECTION.get(query.connection);
  return <>
    {!open && <div className="border-b px-4 py-3 md:px-5"><Access /></div>}
    <Refresh />
    {note && <p role={saved ? 'status' : 'alert'} className={cn('border-b px-4 py-3 md:px-5', saved ? 'text-muted-foreground' : 'text-destructive')}>{note}</p>}
    <Accounts {...page} />
    {!!brands.length && <section aria-labelledby="brands">
      <div className="flex flex-col gap-x-2 border-b px-4 py-6 md:flex-row md:items-baseline md:px-5">
        <h2 id="brands" className="text-sm font-medium">Brands</h2>
        <p className="text-muted-foreground">Captions, hashtags and posting times that Compose fills in for you.</p>
      </div>
      <Brands brands={brands} open={editor} />
    </section>}
  </>;
}

/** When each column fits. The brands below line up with the first three, so their widths are also in brands.tsx. */
const COLUMN = {
  platform: 'hidden @3xl/main:table-cell',
  brand: 'hidden @5xl/main:table-cell',
  followers: 'hidden text-right @xl/main:table-cell',
  posts: 'hidden text-right @4xl/main:table-cell',
  last: 'hidden text-right @xl/main:table-cell',
};

function Accounts({ rows, shown, recent, owner, editor, brands }: { rows: Row[] | null; shown: Row[]; recent: Post[] | null; owner: boolean; editor: boolean; brands: { id: string; name: string }[] }) {
  if (!rows) return <Unavailable />;
  if (!rows.length) return <Empty>No channels connected yet.</Empty>;
  if (!shown.length) return <Empty>No channels match. <Link href="/channels" className="text-primary">Clear</Link></Empty>;
  const history = Map.groupBy(recent ?? [], post => post.integration.id);
  const since = Date.now() - 30 * 86_400_000;
  // Without the actions, these end the row and need the page's margin.
  const status = cn(!editor && '@max-xl/main:pr-4'), last = cn(COLUMN.last, !editor && 'pr-4 md:pr-5');
  return <Table aria-label="Channels" className="@3xl/main:table-fixed">
    <TableHeader>
      <TableRow>
        <TableHead className="pl-4 md:pl-5 @3xl/main:w-[28%] @5xl/main:w-[23%]">Channel</TableHead>
        <TableHead className={cn(COLUMN.platform, 'w-[16%] @5xl/main:w-[14%]')}>Platform</TableHead>
        <TableHead className={cn(COLUMN.brand, 'w-[14%]')}>Brand</TableHead>
        <TableHead className={status}>Status</TableHead>
        <TableHead className={cn(COLUMN.followers, '@3xl/main:w-22')}>Followers</TableHead>
        <TableHead className={cn(COLUMN.posts, 'w-28')}>Posts, 30 days</TableHead>
        <TableHead className={cn(last, '@3xl/main:w-32')}>Last post</TableHead>
        {editor && <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>}
      </TableRow>
    </TableHeader>
    <TableBody className="[&_tr:last-child]:border-b">
      {shown.map(({ id, name, identifier, state, brand, channel }) => {
        const [label, tone] = STATES[state];
        const provider = platform(identifier).name;
        const handle = channel?.profile && `@${channel.profile.replace(/^@/, '')}`;
        const posts = history.get(id) ?? [];
        const dates = posts.filter(p => p.state === 'PUBLISHED').map(p => Date.parse(p.publishDate)).filter(t => t > since);
        return <TableRow key={id}>
          {/* Takes the space the other columns leave, so a long name is cut off instead of widening the table. */}
          <TableCell className="w-full max-w-0 py-2.5 pl-4 md:pl-5 @3xl/main:py-0">
            <div className="flex items-center gap-3">
              <div className="shrink-0 @3xl/main:hidden"><Avatar src={channel?.picture} name={name} /></div>
              <div className="min-w-0 @3xl/main:flex @3xl/main:items-baseline @3xl/main:gap-2">
                <p className="truncate font-medium" title={name}>{name}</p>
                <p className="truncate text-xs text-muted-foreground @3xl/main:text-sm"><span className="@3xl/main:hidden">{provider}{handle && ' · '}</span>{handle}</p>
              </div>
            </div>
          </TableCell>
          <TableCell className={COLUMN.platform}><span className="flex items-center gap-2"><PlatformIcon identifier={identifier} size={16} />{provider}</span></TableCell>
          <TableCell className={cn(COLUMN.brand, 'truncate')}>{brand?.name ?? <span className="text-muted-foreground">None</span>}</TableCell>
          <TableCell className={status}><Status tone={tone}>{label}</Status></TableCell>
          <TableCell className={cn(COLUMN.followers, 'tabular-nums')}>{channel && compact(channel.followers)}</TableCell>
          <TableCell className={cn(COLUMN.posts, 'tabular-nums')}>{channel && (recent ? dates.length : '–')}</TableCell>
          <TableCell className={cn(last, 'text-muted-foreground')}>{channel && (dates.length ? ago(Math.max(...dates)) : recent ? 'None in 30 days' : '–')}</TableCell>
          {editor && <TableCell className="pr-3 pl-0">
            <div className="flex justify-end">
              {channel ? <Manage owner={owner} id={id} name={name} identifier={identifier} queued={posts.filter(p => p.state === 'QUEUE').length} brand={brand?.brand} brands={brands} />
                : owner && <Forget id={id} />}
            </div>
          </TableCell>}
        </TableRow>;
      })}
    </TableBody>
  </Table>;
}
