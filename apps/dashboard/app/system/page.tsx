import { Kpis, Panel, Status, type Tone } from '../../components/bits';
import { Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { health, isOnline } from '../../lib/data';
import { ago } from '../../lib/format';
import { channels, settle } from '../../lib/postiz';

export default function Page() {
  return <Shell title="System health" section="/system"><System /></Shell>;
}

async function System() {
  const [db, connected] = await Promise.all([settle(health()), settle(channels())]);
  const attention = connected?.data.filter(c => c.disabled || c.reconnectSuggested).length ?? 0;
  const services: { name: string; detail: string; status: [string, Tone] }[] = [
    {
      name: 'Generator · Mac mini',
      detail: !db ? 'Unknown while the database is unreachable'
        : db.lastSeen ? `Last heartbeat ${ago(db.lastSeen)}` : 'No heartbeat yet. Schedule pnpm heartbeat with launchd.',
      status: !db ? ['Unknown', 'neutral'] : isOnline(db.lastSeen) ? ['Online', 'success'] : ['Offline', 'danger'],
    },
    {
      name: 'Neon Postgres',
      detail: db ? `Answered in ${db.latency} ms` : 'Queries are failing',
      status: db ? ['Healthy', 'success'] : ['Unreachable', 'danger'],
    },
    {
      name: 'Postiz API',
      detail: connected ? `Last synced ${ago(connected.at)}` : 'Requests are failing',
      status: connected ? ['Healthy', 'success'] : ['Unreachable', 'danger'],
    },
    {
      name: 'Social channels',
      detail: connected ? `${connected.data.length} connected in Postiz` : 'Unknown while Postiz is unreachable',
      status: !connected ? ['Unknown', 'neutral'] : attention ? [`${attention} need attention`, 'warning'] : ['Healthy', 'success'],
    },
  ];
  return (
    <>
      <Refresh active={!!db?.running} />
      {db && <Kpis items={[
        { label: 'Running', value: String(db.running) },
        { label: 'Stalled', value: String(db.stalled), tone: db.stalled ? 'warning' : undefined, note: 'No update for 10 minutes' },
        { label: 'Failed', value: String(db.failed), tone: db.failed ? 'danger' : undefined, note: 'Last 24 hours' },
        { label: 'Rendered', value: String(db.rendered), note: 'Last 24 hours' },
      ]} />}
      <Panel title="Services">
        {services.map(service => (
          <div key={service.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 border-b px-5 py-3.5 last:border-b-0">
            <div className="min-w-0">
              <p className="font-[570]">{service.name}</p>
              <p className="text-muted-foreground">{service.detail}</p>
            </div>
            <Status tone={service.status[1]}>{service.status[0]}</Status>
          </div>
        ))}
      </Panel>
    </>
  );
}
