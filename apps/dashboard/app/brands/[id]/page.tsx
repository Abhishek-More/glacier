import { cacheLife, io } from 'next/cache';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { BrandMark, Message, Status } from '../../../components/bits';
import { PlatformIcon } from '../../../components/platform-icon';
import { Column, Group, Row } from '../../../components/settings';
import { Fresh, Shell, ShellLoading } from '../../../components/shell';
import { Button } from '../../../components/ui/button';
import { brandSettings, upcoming, type Brand } from '../../../lib/brands';
import { accounts, bankFor, seenSettings, sharedSettings, type Account } from '../../../lib/comments';
import { choices } from '../../../lib/connections';
import { isStudio, UUID } from '../../../lib/data';
import { compact, count, platform, postsOnly, zoneLabel } from '../../../lib/format';
import { plan } from '../../../lib/plan';
import { channels, settle, type Channel } from '../../../lib/posts';
import { can } from '../../../lib/studio';
import { zone } from '../../../lib/zone';
import { connectHref, OUTCOMES, PLATFORMS } from '../connection';
import { ChannelMenu, ConnectMenu, DeleteBrand, Forget, Move, Pick, Rename, type Place } from '../dialogs';
import { Comments, NewPosts } from '../forms';

type Props = PageProps<'/brands/[id]'>;
const FRAME = { section: '/brands', flush: true } as const;
const list = new Intl.ListFormat('en-US');

export default function Page({ params, searchParams }: Props) {
  return <>
    <Suspense fallback={<ShellLoading {...FRAME} />}><Loaded params={params} searchParams={searchParams} /></Suspense>
    <Suspense><Choosing params={params} searchParams={searchParams} /></Suspense>
    <Fresh />
  </>;
}

/** Asks Meta what the sign-in covers, so this part is never kept. */
async function Choosing({ params, searchParams }: Props) {
  await io();
  const [{ id }, { pick }] = await Promise.all([params, searchParams]);
  if (typeof pick !== 'string' || !UUID.test(id)) return null;
  const [found, brand] = await Promise.all([choices(pick, id), brandSettings().then(all => all.find(b => b.id === id))]);
  if (!brand) return null;
  if (!found?.length) redirect(`/brands/${id}?connection=expired`);
  return <Pick brand={brand} platform={pick} choices={found} />;
}

async function Loaded({ params, searchParams }: Props) {
  'use cache: private';
  cacheLife('page');
  const [{ id }, { connection }] = await Promise.all([params, searchParams]);
  const brands = await brandSettings();
  const brand = brands.find(b => b.id === id);
  if (!brand) notFound();
  return <Shell {...FRAME} title={brand.name} back={{ href: '/brands', label: 'Brands' }}><Column>
    <Message ok={connection === 'saved'}>{OUTCOMES.get(connection)}</Message>
    <Detail brand={brand} brands={brands} />
  </Column></Shell>;
}

const SETTINGS: [string, (row: Account) => string][] = [
  ['Sending', r => ({ off: 'off', shadow: 'preview', live: 'live' })[r.mode]], ['First comment', r => r.first_enabled ? 'on' : 'off'],
  ['Automatic replies', r => r.replies_enabled ? 'on' : 'off'], ['Daily limit', r => String(r.daily_limit)],
];
/** What a brand's channels don't agree on, such as "Sending: Facebook preview, YouTube live". Null when they all do. */
const differences = (rows: Account[]) => SETTINGS.filter(([, of]) => new Set(rows.map(of)).size > 1)
  .map(([name, of]) => `${name}: ${rows.map(r => `${platform(r.platform).name} ${of(r)}`).join(', ')}`).join('. ') || null;

async function Detail({ brand, brands }: { brand: Brand; brands: Brand[] }) {
  const [connected, scheduled, settings, bank, studio, owner, editor, timeZone, { sorts }] = await Promise.all([
    settle(channels()), settle(upcoming()), accounts(brand.id), bankFor({ brand: brand.id }), isStudio(), can('owner'), can('editor'), zone(), plan(),
  ]);
  const times = brand.channels.flatMap(c => scheduled?.get(c.id)?.next.getTime() ?? []);
  const when = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const live = new Map(connected?.map(c => [c.id, c]));
  const crowded = PLATFORMS.filter(key => brand.channels.filter(c => c.platform === key).length > 1);
  const missing = PLATFORMS.filter(key => !brand.channels.some(c => c.platform === key));
  // Channels Glacier only posts to have no comment settings.
  const talking = brand.channels.filter(c => !postsOnly(c.platform)).length;
  const shared = sharedSettings(settings), seen = seenSettings(settings);
  const names = (rows: { platform: string }[]) => list.format(rows.map(r => platform(r.platform).name));
  return <>
    <div className="flex items-center gap-3">
      <BrandMark brand={brand} className="size-9 rounded-md text-base" />
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-xl font-semibold tracking-tight">{brand.name}</h2>
        <p className="text-muted-foreground">{times.length ? `Next post ${when.format(Math.min(...times))}` : brand.channels.length ? 'Nothing scheduled' : 'Connect a channel to start posting'}</p>
      </div>
      {editor && <Rename brand={brand} />}
    </div>

    <Group title="Channels" detail="Up to one on each platform." action={owner && <ConnectMenu brand={brand} platforms={missing} look="button" />}>
      {crowded.length > 0 && <div className="px-3.5 py-3"><Status tone="warning" wrap>{brand.name} has more than one channel on {list.format(crowded.map(key => platform(key).name))}</Status>
        <p className="mt-0.5 text-muted-foreground">Move one to another brand. Its scheduled posts go with it.</p></div>}
      {PLATFORMS.flatMap(key => {
        const own = brand.channels.filter(c => c.platform === key);
        const places = brands.filter(b => b.id !== brand.id).map((b): Place => ({ id: b.id, name: b.name, full: b.channels.some(c => c.platform === key) }));
        return own.map(({ id }) => <ChannelRow key={id} id={id} platform={key} channel={live.get(id)} known={!!connected} places={places} crowded={own.length > 1}
          queued={scheduled?.get(id)?.queued ?? 0} error={settings.find(s => s.integration === id && s.mode !== 'off')?.error} owner={owner} editor={editor} />);
      })}
      {!brand.channels.length && <p className="px-3.5 py-3 text-muted-foreground">No channels yet.</p>}
      {!studio && owner && missing.some(key => key === 'facebook' || key === 'instagram') && <p className="px-3.5 py-3 text-muted-foreground">Facebook and Instagram need a one-time setup with Meta. <Link href={`/brands/meta?brand=${brand.id}`} className="text-primary underline underline-offset-2">Open the guide</Link></p>}
    </Group>

    <Group title="New posts" detail="Filled in for you. You can change them on each post.">
      <NewPosts key={brand.version} brand={brand} zone={zoneLabel(timeZone)} editor={editor} />
    </Group>

    <Group id="comments" title="Comments" detail={`The same for all of ${brand.name}’s channels${talking < brand.channels.length ? ', except TikTok' : ''}.`}>
      {shared ? <Comments key={seen} brand={brand} settings={shared} seen={seen} where={names(settings)} sorts={sorts} editor={editor}
        differ={differences(settings)} />
        : <p className="px-3.5 py-3 text-muted-foreground">{talking ? 'Comments turn on within 15 minutes, once Glacier has checked the new channel.'
          : brand.channels.length ? 'Glacier doesn’t read or write comments on TikTok. Connect another channel to use this.' : 'Connect a channel first.'}</p>}
      <Row title="First comment and replies" detail={bank?.bank ? bank.bank.approved_at ? 'Approved' : 'Draft. Nothing is sent until it’s approved.' : 'Nothing written yet.'}>
        <Button variant="outline" nativeButton={false} render={<Link href={`/brands/${brand.id}/replies`} aria-label="First comment and replies" />}>{editor ? 'Edit' : 'See'}</Button>
      </Row>
    </Group>

    {editor && <div className="flex items-center justify-between gap-5 px-3.5">
      <div><h2 className="font-medium">Delete brand</h2>
        <p className="mt-0.5 text-muted-foreground">{brand.channels.length ? 'Disconnect its channels first.' : 'Also deletes its settings and saved replies.'}</p></div>
      <DeleteBrand brand={brand} disabled={!!brand.channels.length} />
    </div>}
  </>;
}

function ChannelRow({ id, platform: key, channel, known, places, crowded, queued, error, owner, editor }: {
  id: string; platform: string; channel?: Channel; /** The list of channels could be read. */ known: boolean; places: Place[]; crowded: boolean; queued: number; error?: string | null; owner: boolean; editor: boolean;
}) {
  const icon = <PlatformIcon identifier={key} size={18} />, name = platform(key).name;
  if (!channel) return <Row icon={icon} title={name} detail={known ? 'The account is gone' : 'This can’t be loaded right now'}>
    {known && <Status tone="danger">Disconnected</Status>}{known && owner && <Forget id={id} />}
  </Row>;
  const handle = channel.profile ? `@${channel.profile.replace(/^@/, '')}` : channel.name;
  const down = channel.reconnect || channel.disabled;
  return <Row icon={icon} title={handle} detail={<>{channel.followers == null ? name : `${compact(channel.followers)} ${channel.followers === 1 ? 'follower' : 'followers'}`}
    {down && queued > 0 && `, ${count(queued, 'scheduled post')} can’t go out`}
    {!down && error && <span className="block text-warning">Comments: {error}</span>}</>}>
    <div className="flex items-center gap-2.5">
      {down ? <>
        <Status tone="warning">{channel.disabled ? 'Turned off' : 'Signed out'}</Status>
        {owner && <Button variant="outline" nativeButton={false} render={<a href={connectHref(key, { channel: id })} aria-label={`Reconnect ${name}`} />}>Reconnect</Button>}
      </> : !crowded && <Status>Connected</Status>}
      {editor && crowded && <Move channel={{ id, label: `${handle} on ${name}`, platform: key }} places={places} />}
      {editor && <ChannelMenu channel={{ id, label: `${handle} on ${name}`, platform: key }} places={places} queued={queued} owner={owner} />}
    </div>
  </Row>;
}
