import { Access } from '../../components/access';
import { ChannelCell, Empty, Kpis, Panel, Status, Unavailable, type Tone } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table';
import { read } from '../../lib/data';
import { ago, compact, platform, today } from '../../lib/format';
import { channelAnalytics, channels, find, FOLLOWERS, posts, settle, value, type Channel } from '../../lib/postiz';
import { studioAccess } from '../../lib/studio';
import { Connect, Manage, RemoveMapping } from './manage';

type Brand = { id: string; name: string; scheduled: boolean };
type Mapping = { id: string; niche_id: string; platform: string; automated: boolean };

export default function Page({ searchParams }: PageProps<'/channels'>) {
  return <Shell title="Channels" section="/channels"><Channels searchParams={searchParams} /></Shell>;
}

// Postiz only reports disabled and reconnect-suggested; an enabled account isn't proof its token still works.
function health(channel: Channel): [string, Tone] {
  if (channel.disabled) return ['Disabled', 'neutral'];
  if (channel.reconnectSuggested) return ['Reconnect suggested', 'warning'];
  return ['Enabled', 'neutral'];
}

const head = 'hover:bg-transparent [&_th]:text-muted-foreground [&_th:first-child]:pl-5 [&_th:last-child]:pr-5';
const row = '[&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5';

async function Channels({ searchParams }: { searchParams: PageProps<'/channels'>['searchParams'] }) {
  const [connected, scheduled, db, access, query] = await Promise.all([
    settle(channels()),
    settle(posts(today())),
    settle(read(async tx => {
      const [brands, mappings] = await Promise.all([
        tx<Brand[]>`select id, coalesce(nullif(brand_name, ''), name) as name, cardinality(publish_times) > 0 as scheduled
          from niches order by 2`,
        tx<Mapping[]>`select postiz_integration_id as id, niche_id, platform, automated from channels order by created_at`,
      ]);
      return { brands: [...brands], mappings: [...mappings] };
    })),
    studioAccess(),
    searchParams,
  ]);
  const open = access === 'open';
  const manage = (
    <>
      <Access />
      {open && <Panel title="Connect accounts"><Connect returned={query.connected != null} /></Panel>}
    </>
  );
  if (!connected) return <>{manage}<Unavailable /></>;

  const list = connected.data;
  const liveIds = new Set(list.map(c => c.id));
  const mapped = new Map(db?.mappings.map(m => [m.id, m]));
  const missing = db?.mappings.filter(m => !liveIds.has(m.id)) ?? [];
  const metrics = new Map(await Promise.all(list.map(async c => [c.id, c.disabled ? null : await settle(channelAnalytics(c.id))] as const)));
  const since = Date.now() - 30 * 86_400_000;
  const mine = (id: string, state: string) => (scheduled?.data ?? []).filter(p => p.integration.id === id && p.state === state);
  const published = (id: string) => mine(id, 'PUBLISHED').map(p => Date.parse(p.publishDate)).filter(t => t > since);
  const mismatch = (c: Channel) => { const m = mapped.get(c.id); return !!m && m.platform !== platform(c.identifier).key; };
  const unassigned = list.filter(c => !mapped.has(c.id));
  const attention = list.filter(c => health(c)[1] === 'warning' || mismatch(c)).length + missing.length;
  const brandOptions = db?.brands.map(({ id, name }) => ({ id, name })) ?? null;

  const accounts = (items: Channel[], gone: Mapping[] = []) => items.length || gone.length ? (
    <Table>
      <TableHeader>
        <TableRow className={head}>
          <TableHead>Account</TableHead><TableHead>Platform</TableHead><TableHead>Status</TableHead><TableHead>Automated</TableHead>
          <TableHead className="text-right">Followers</TableHead><TableHead className="text-right">Published, 30 days</TableHead><TableHead>Last post</TableHead>
          {open && <TableHead><span className="sr-only">Actions</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map(channel => {
          const [label, tone] = health(channel);
          const mapping = mapped.get(channel.id);
          const dates = published(channel.id);
          return (
            <TableRow key={channel.id} className={row}>
              <TableCell className="max-w-64">
                <ChannelCell name={channel.name} picture={channel.picture} identifier={channel.identifier} detail={channel.profile ? `@${channel.profile.replace(/^@/, '')}` : undefined} />
              </TableCell>
              <TableCell>{platform(channel.identifier).name}</TableCell>
              <TableCell>
                <div className="flex flex-col gap-1">
                  <Status tone={tone}>{label}</Status>
                  {mismatch(channel) && <Status tone="warning">Mapped as {mapping!.platform}</Status>}
                </div>
              </TableCell>
              <TableCell>{mapping ? (mapping.automated ? 'Yes' : 'No') : '–'}</TableCell>
              <TableCell className="text-right font-mono">{compact(value(find(metrics.get(channel.id), FOLLOWERS)))}</TableCell>
              <TableCell className="text-right font-mono">{dates.length}</TableCell>
              <TableCell className="text-muted-foreground">{dates.length ? ago(new Date(Math.max(...dates))) : 'None yet'}</TableCell>
              {open && (
                <TableCell className="text-right">
                  <Manage key={`${channel.id}:${mapping?.niche_id}:${mapping?.automated}`} id={channel.id} name={channel.name}
                    identifier={channel.identifier} brands={brandOptions} current={mapping?.niche_id ?? null}
                    automated={mapping?.automated ?? false} queued={mine(channel.id, 'QUEUE').length} />
                </TableCell>
              )}
            </TableRow>
          );
        })}
        {gone.map(m => (
          <TableRow key={m.id} className={row}>
            <TableCell className="max-w-64">
              <p className="truncate font-mono text-xs" title={m.id}>{m.id}</p>
              <p className="text-xs text-muted-foreground">Mapped account</p>
            </TableCell>
            <TableCell>{platform(m.platform).name}</TableCell>
            <TableCell><Status tone="danger">Not in Postiz</Status></TableCell>
            <TableCell>{m.automated ? 'Yes' : 'No'}</TableCell>
            <TableCell /><TableCell /><TableCell />
            {open && <TableCell><RemoveMapping id={m.id} current={m.niche_id} /></TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  ) : null;

  return (
    <>
      <Refresh active={false} />
      <Kpis items={[
        { label: 'Channels', value: String(list.length) },
        { label: 'Enabled', value: String(list.filter(c => !c.disabled).length) },
        { label: 'Need attention', value: String(attention), tone: attention ? 'warning' : undefined },
        { label: 'Unassigned', value: db ? String(unassigned.length) : '–' },
      ]} />
      {manage}
      {db ? (
        <>
          {db.brands.map(brand => {
            const items = list.filter(c => mapped.get(c.id)?.niche_id === brand.id);
            const gone = missing.filter(m => m.niche_id === brand.id);
            const destinations = items.filter(c => mapped.get(c.id)!.automated && !c.disabled).length;
            return (
              <Panel key={brand.id} title={brand.name} action={brand.scheduled && !destinations
                ? <Status tone="warning">Scheduled, no automated destination</Status>
                : `${destinations} automated`}>
                {accounts(items, gone) ?? <Empty>No accounts assigned.</Empty>}
              </Panel>
            );
          })}
          <Panel title="Unassigned" action={`Synced ${ago(connected.at)}`}>
            {accounts(unassigned) ?? <Empty>{list.length ? 'Every account belongs to a brand.' : 'No accounts connected in Postiz.'}</Empty>}
          </Panel>
        </>
      ) : (
        <Panel title="Accounts" action="Brand mappings unavailable">
          {accounts(list) ?? <Empty>No accounts connected in Postiz.</Empty>}
        </Panel>
      )}
    </>
  );
}
