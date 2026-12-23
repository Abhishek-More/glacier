import { Clock } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { BrandFilter, Refresh } from '../../components/client';
import { Shell } from '../../components/shell';
import { automation } from '../../lib/automation';
import { channelLinks } from '../../lib/channel-mapping';
import { platform, today } from '../../lib/format';
import { channels, posts, settle } from '../../lib/postiz';
import { studioAccess } from '../../lib/studio';
import { AutomationList, HoldButton } from './controls';

export default function Page({ searchParams }: PageProps<'/automation'>) {
  return <Suspense fallback={<Shell title="Automation" section="/automation">Loading…</Shell>}>
    <Automation searchParams={searchParams} />
  </Suspense>;
}

const warning = 'flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning/10 px-4 py-3 text-warning';

async function Automation({ searchParams }: Pick<PageProps<'/automation'>, 'searchParams'>) {
  await io();
  const [data, access, connected, query] = await Promise.all([automation(), studioAccess(), settle(channels()), searchParams]);
  const open = access === 'open';
  const scope = data.brands.find(b => b.id === query.brand);
  const links = channelLinks(connected?.data ?? [], data.brands);
  const accounts = new Map(connected?.data.map(c => [c.id, c]));
  const rows = data.brands.flatMap(brand => brand.channels.map(mapping => {
    const account = accounts.get(mapping.id);
    accounts.delete(mapping.id);
    return {
      id: mapping.id, identifier: account?.identifier ?? mapping.platform, name: account?.name ?? mapping.id,
      profile: account?.profile, brandId: brand.id, automated: mapping.automated,
      issue: !account ? (connected ? 'Disconnected' : 'Unavailable') : account.disabled ? 'Disabled'
        : platform(account.identifier).key !== mapping.platform ? 'Check mapping' : '',
    };
  }));
  for (const account of accounts.values()) {
    rows.push({ id: account.id, identifier: account.identifier, name: account.name, profile: account.profile,
      brandId: links.get(account.id)?.brandId ?? '', automated: false, issue: account.disabled ? 'Disabled' : '' });
  }

  // A queue read is only needed when there may be posts to hold.
  const checkQueue = data.pipeline.size && (data.paused || data.brands.some(b => b.approval_required));
  const scheduled = checkQueue ? await settle(posts(today())) : null;
  const queued = new Set(scheduled?.data.filter(p => p.state === 'QUEUE').map(p => data.pipeline.get(p.id)).filter(Boolean));
  const drifting = data.brands.filter(b => b.times.length && !b.local && (!scope || scope.id === b.id)).map(b => b.name);
  const header = <>
    <BrandFilter brands={data.brands.map(({ id, name }) => ({ id, name }))} selected={scope?.id ?? ''} />
    {access === 'disabled' && <span className="text-muted-foreground">Read-only</span>}
  </>;
  return (
    <Shell section="/automation" header={header}>
      <Refresh active={false} />
      <AutomationList rows={rows} brands={data.brands} scope={scope?.id} access={access} paused={data.paused} />
      <p className="flex items-start gap-2 text-muted-foreground"><Clock size={16} className="mt-0.5 shrink-0" aria-hidden />
        {drifting.length
          ? `Times are New York time. ${new Intl.ListFormat('en').format(drifting)} will shift an hour when the clocks change. Open a channel and save it once to fix that.`
          : 'New York time. Posts keep these times when the clocks change.'}
      </p>
      {access !== 'disabled' && <p className="text-muted-foreground">
        First comments and replies are set per account in <Link href={scope ? `/comments?view=accounts&brand=${scope.id}` : '/comments?view=accounts'} className="font-medium text-primary">Comments</Link>.
      </p>}
      {!connected && <p className={warning}>Postiz is unavailable. Only saved channels are shown.</p>}
      {checkQueue && !scheduled ? <p className={warning}>Could not check queued posts in Postiz.</p> : null}
      {data.paused && <div className={warning}>
        <span>Automation is paused. Held drafts stay in <Link className="underline" href="/publishing">Publishing</Link> until approved.</span>
        {open && <HoldButton />}
      </div>}
      {data.unconfirmed > 0 && <p className={warning}>{data.unconfirmed} hold(s) not yet confirmed by Postiz. Check Publishing before resuming.</p>}
      {data.brands.map(brand => {
        if (scope && scope.id !== brand.id) return null;
        const missing = brand.status === 'active' && brand.times.length > 0 && !rows.some(r => r.brandId === brand.id && r.automated && !r.issue);
        const canHold = !data.paused && brand.approval_required && (queued.has(brand.id) || data.unconfirmed || (checkQueue && !scheduled));
        if (!missing && !canHold) return null;
        return <div key={brand.id} className={warning}>
          {missing && <span>{brand.name} has a schedule but no available automated channel.</span>}
          {!!canHold && <span>Moving {brand.name}’s queued posts to drafts includes posts you approved.</span>}
          {!!canHold && open && <HoldButton niche={brand.id} />}
        </div>;
      })}
    </Shell>
  );
}
