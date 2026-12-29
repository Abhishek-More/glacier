import { cacheLife } from 'next/cache';
import { Suspense } from 'react';
import { Access } from '../../components/access';
import { Empty, Status, Unavailable, type Tone } from '../../components/bits';
import { Avatar, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Fresh, Shell, ShellLoading } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { brandSettings } from '../../lib/brands';
import { isStudio, read } from '../../lib/data';
import { ago, compact, platform, today } from '../../lib/format';
import { channels, posts, settle, type Channel } from '../../lib/posts';
import { can, studioAccess } from '../../lib/studio';
import { Brands } from './brands';
import { Connect, Forget, Manage } from './manage';

type Saved = { id: string; brand: string; name: string; platform: string };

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

export default function Page({ searchParams }: PageProps<'/channels'>) {
  return <><Suspense fallback={<ShellLoading section="/channels" />}><Loaded searchParams={searchParams} /></Suspense><Fresh /></>;
}

async function Loaded({ searchParams }: Pick<PageProps<'/channels'>, 'searchParams'>) {
  'use cache: private';
  cacheLife('page');
  return <Shell section="/channels"><Channels searchParams={searchParams} /></Shell>;
}

function health(channel: Channel): [string, Tone] {
  if (channel.disabled) return ['Disabled', 'neutral'];
  if (channel.reconnect) return ['Reconnect', 'warning'];
  return ['Connected', 'success'];
}

async function Channels({ searchParams }: Pick<PageProps<'/channels'>, 'searchParams'>) {
  const [access, query] = await Promise.all([studioAccess(), searchParams]);
  const open = access === 'open';
  const [brands, studio, owner, editor] = await Promise.all([
    settle(brandSettings()), settle(isStudio()), open && can('owner'), open && can('editor'),
  ]);
  const saved = query.connection === 'saved';
  const note = open && CONNECTION.get(query.connection);
  return <>
    {owner && <div className="flex justify-end"><Connect guide={studio === false} /></div>}
    <Access />
    <Refresh />
    {note && <p role={saved ? 'status' : 'alert'} className={saved ? 'text-muted-foreground' : 'text-destructive'}>{note}</p>}
    <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10 lg:mt-1">
      <Accounts owner={owner} editor={editor} brands={brands ?? []} />
    </div>
    {!!brands?.length && <section aria-labelledby="brands">
      <h2 id="brands" className="text-lg font-semibold tracking-tight">Brands</h2>
      <p className="mb-3 text-muted-foreground">Captions, hashtags and posting times that Compose fills in for you.</p>
      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10"><Brands brands={brands} open={editor} /></div>
    </section>}
  </>;
}

async function Accounts({ owner, editor, brands }: { owner: boolean; editor: boolean; brands: { id: string; name: string }[] }) {
  const [connected, recent, saved] = await Promise.all([
    settle(channels()), settle(posts(today())),
    settle(read(tx => tx<Saved[]>`select c.integration_id as id, n.id as brand, c.platform, coalesce(nullif(n.brand_name, ''), n.name) as name
      from channels c join niches n on n.id = c.niche_id`)),
  ]);
  if (!connected) return <Unavailable />;
  const list = connected.toSorted((a, b) => a.name.localeCompare(b.name) || a.identifier.localeCompare(b.identifier));
  const ids = new Set(list.map(c => c.id));
  const brandOf = new Map(saved?.map(c => [c.id, c]));
  const missing = saved?.filter(c => !ids.has(c.id)) ?? [];
  if (!list.length && !missing.length) return <Empty>No channels connected yet.</Empty>;
  const history = Map.groupBy(recent ?? [], post => post.integration.id);
  const since = Date.now() - 30 * 86_400_000;
  return <Table aria-label="Channels">
    <TableHeader>
      <TableRow className="bg-sidebar hover:bg-sidebar [&_th]:h-[42px] [&_th]:text-[13px] [&_th]:text-muted-foreground">
        <TableHead className="pl-4 md:pl-5">Channel</TableHead>
        <TableHead className="hidden sm:table-cell">Platform</TableHead>
        <TableHead className="hidden xl:table-cell">Brand</TableHead>
        <TableHead>Status</TableHead>
        <TableHead className="hidden text-right md:table-cell">Followers</TableHead>
        <TableHead className="hidden text-right lg:table-cell">Posts, 30 days</TableHead>
        <TableHead className="hidden pl-7 pr-5 md:table-cell">Last post</TableHead>
        {editor && <TableHead><span className="sr-only">Actions</span></TableHead>}
      </TableRow>
    </TableHeader>
    <TableBody>
      {list.map(c => {
        const [label, tone] = health(c);
        const provider = platform(c.identifier).name;
        const posts = history.get(c.id) ?? [];
        const dates = posts.filter(p => p.state === 'PUBLISHED').map(p => Date.parse(p.publishDate)).filter(t => t > since);
        return <TableRow key={c.id}>
          <TableCell className="max-w-[40vw] py-4 pl-4 sm:max-w-56 md:pl-5">
            <div className="flex items-center gap-3">
              <Avatar src={c.picture} name={c.name} />
              <div className="min-w-0">
                <p className="truncate text-[15px] font-[570] tracking-[-0.02em]" title={c.name}>{c.name}</p>
                <p className="text-xs text-muted-foreground sm:hidden">{provider}</p>
                {c.profile && <p className="hidden truncate text-[13px] text-muted-foreground sm:block">@{c.profile.replace(/^@/, '')}</p>}
              </div>
            </div>
          </TableCell>
          <TableCell className="hidden sm:table-cell"><span className="flex items-center gap-2"><PlatformIcon identifier={c.identifier} size={20} />{provider}</span></TableCell>
          <TableCell className="hidden max-w-40 truncate xl:table-cell">{brandOf.get(c.id)?.name ?? <span className="text-muted-foreground">None</span>}</TableCell>
          <TableCell><Status tone={tone}>{label}</Status></TableCell>
          <TableCell className="hidden text-right tabular-nums md:table-cell">{compact(c.followers)}</TableCell>
          <TableCell className="hidden text-right tabular-nums lg:table-cell">{recent ? dates.length : '–'}</TableCell>
          <TableCell className="hidden pl-7 pr-5 text-muted-foreground md:table-cell">{dates.length ? ago(Math.max(...dates)) : recent ? 'None in 30 days' : '–'}</TableCell>
          {editor && <TableCell className="w-12 pr-3 md:pr-5">
            <Manage owner={owner} id={c.id} name={c.name} identifier={c.identifier} queued={posts.filter(p => p.state === 'QUEUE').length} brand={brandOf.get(c.id)?.brand} brands={brands} />
          </TableCell>}
        </TableRow>;
      })}
      {missing.map(c => <TableRow key={c.id}>
        <TableCell className="py-4 pl-4 md:pl-5">{c.name}<span className="block text-xs sm:hidden">{platform(c.platform).name}</span></TableCell>
        <TableCell className="hidden sm:table-cell">{platform(c.platform).name}</TableCell>
        <TableCell className="hidden xl:table-cell" />
        <TableCell><Status tone="danger">Disconnected</Status></TableCell>
        <TableCell className="hidden md:table-cell" colSpan={3} />
        {editor && <TableCell className="pr-3 md:pr-5">{owner && <Forget id={c.id} />}</TableCell>}
      </TableRow>)}
    </TableBody>
  </Table>;
}
