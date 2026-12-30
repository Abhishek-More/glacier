import { ArrowLeft } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../../components/access';
import { Empty, Panel, Unavailable } from '../../../components/bits';
import { Loading } from '../../../components/loading';
import { Shell } from '../../../components/shell';
import { lastMadeWithAi } from '../../../lib/brands';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { read } from '../../../lib/data';
import { platform } from '../../../lib/format';
import { postingTimes } from '../../../lib/posting-times';
import { channels, settle } from '../../../lib/posts';
import { can, studioAccess } from '../../../lib/studio';
import { tags } from '../../../lib/tags';
import { viewerZone, zone } from '../../../lib/zone';
import { ViewerZone } from '../../../components/zone';
import type { Brand, Destination } from '../new/types';
import { AddVideos } from './add';

export default function Page({ searchParams }: PageProps<'/publishing/add'>) {
  return <Suspense fallback={<Loading />}>
    <Add searchParams={searchParams} />
  </Suspense>;
}

function Closed({ children }: { children?: React.ReactNode }) {
  return <Shell title="Add videos" section="/publishing">
    <Link href="/publishing" className="flex w-fit items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft size={15} aria-hidden /> Publishing
    </Link>
    <Access />
    {children}
  </Shell>;
}

// Uploads go out on these. publishPosts() refuses the rest.
const SUPPORTED = ['youtube', 'facebook', 'instagram'];

async function Add({ searchParams }: { searchParams: PageProps<'/publishing/add'>['searchParams'] }) {
  await io();
  if (await studioAccess() !== 'open') return <Closed />;
  if (!await can('contributor')) return <Closed>
    <Panel title="Add videos"><Empty>Your role can see posts but not write them. Ask the owner of this workspace.</Empty></Panel>
  </Closed>;
  const { day, brand } = await searchParams;
  const [live, times, home, local, canPublish, allTags, brands] = await Promise.all([
    settle(channels()), settle(postingTimes()), zone(), viewerZone(), can('editor'), tags(),
    read(async tx => [...await tx<(Brand & { channels: { id: string; platform: string }[] })[]>`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        ${lastMadeWithAi(tx)} as "madeWithAi", ${savedChannels(tx)} as channels from niches n order by 2`]),
  ]);
  // Without the calendar there is no telling which times are free.
  if (!live || !times) return <Closed><Panel title="Channels"><Unavailable /></Panel></Closed>;

  const links = channelLinks(live, brands);
  const destinations: Destination[] = live.filter(c => SUPPORTED.includes(platform(c.identifier).key)).map(c => ({
    id: c.id, name: c.name, profile: c.profile, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnect,
  }));
  if (!destinations.length) return <Closed>
    <Panel title="No channels">
      <Empty>Create a brand and connect its channels on <Link href="/brands" className="text-primary">Brands</Link> first.</Empty>
    </Panel>
  </Closed>;

  return <ViewerZone zone={local}><AddVideos brands={brands} destinations={destinations} tags={allTags} times={times} zone={local} home={home} canPublish={canPublish}
    canWrite={!!process.env.OPENAI_API_KEY} opened={Date.now()} day={z.iso.date().safeParse(day).data ?? null}
    brandId={brands.find(b => b.id === brand)?.id ?? null} /></ViewerZone>;
}
