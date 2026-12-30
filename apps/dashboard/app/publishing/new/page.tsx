import { ArrowLeft } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../../components/access';
import { Empty, Panel, Unavailable } from '../../../components/bits';
import { Loading } from '../../../components/loading';
import { Shell } from '../../../components/shell';
import { Logo } from '../../../components/nav';
import { lastMadeWithAi } from '../../../lib/brands';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { read, videoDisplayStatus } from '../../../lib/data';
import { platform } from '../../../lib/format';
import { postingTimes } from '../../../lib/posting-times';
import { channels, settle, timer } from '../../../lib/posts';
import { session, studioNeedsLogin } from '../../../lib/session';
import { instant, nextTimes, wall } from '../../../lib/slots';
import { can, studioAccess } from '../../../lib/studio';
import { tags } from '../../../lib/tags';
import { viewerZone, zone } from '../../../lib/zone';
import { ViewerZone } from '../../../components/zone';
import { Composer } from './composer';
import { copyOf, postToCopy } from './copy';
import { publishableRenders, type Brand, type Destination, type Product, type Render } from './types';

export default function Page({ searchParams }: PageProps<'/publishing/new'>) {
  return <Suspense fallback={<Loading />}>
    <New searchParams={searchParams} />
  </Suspense>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// publish() rejects TikTok, so it is never offered.
const SUPPORTED: Record<string, true> = { youtube: true, instagram: true, facebook: true };

function UnavailableComposer({ children }: { children?: React.ReactNode }) {
  return <Shell title="New post" section="/publishing">
    <Link href="/publishing" className="flex w-fit items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeft size={15} aria-hidden /> Publishing
    </Link>
    <Access />
    {children}
  </Shell>;
}

const composerData = (wanted: string | null) => read(async tx => {
  const [brands, products, renders] = await Promise.all([
    tx<(Brand & { channels: { id: string; platform: string }[] })[]>`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        ${lastMadeWithAi(tx)} as "madeWithAi", ${savedChannels(tx)} as channels from niches n order by 2`,
    tx<Product[]>`select p.id, p.niche_id as "brandId", p.name, p.category, coalesce(nullif(btrim(p.affiliate_url), ''), p.url) as link,
        nullif(btrim(p.affiliate_url), '') is not null as affiliate,
        coalesce(array_agg(tp.tip_id) filter (where tp.tip_id is not null), '{}') as "tipIds"
      from products p left join tip_products tp on tp.product_id = p.id group by p.id order by p.name`,
    // Keep the linked video in the recent library even when it's older than the latest 50.
    tx<Render[]>`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        coalesce(v.script->>'caption', v.narration->>'caption', '') as caption, t.mistake as tip, t.id as "tipId",
        t.niche_id as "brandId", ${videoDisplayStatus(tx)} as status, v.duration_seconds as duration, v.preview_url as preview,
        coalesce(d."postedTo", '{}') as "postedTo"
      from ${publishableRenders(tx)}
      order by v.id = ${wanted} desc nulls last, v.rendered_at desc limit 50`,
  ]);
  return { brands: [...brands], products: [...products], renders: [...renders] };
});

async function New({ searchParams }: { searchParams: PageProps<'/publishing/new'>['searchParams'] }) {
  await io();
  if (await studioAccess() !== 'open') return <UnavailableComposer />;
  if (!await can('contributor')) return <UnavailableComposer>
    <Panel title="New post"><Empty>Your role can see posts but not write them. Ask the owner of this workspace.</Empty></Panel>
  </UnavailableComposer>;
  const { video, day, from } = await searchParams;
  const preselect = typeof video === 'string' && UUID.test(video) ? video : null;
  const [usual, live, clock, home, local, who, canPublish, allTags, original] = await Promise.all([
    // Only a suggestion, so Compose works without it.
    settle(postingTimes()), settle(channels()), settle(timer()), zone(), viewerZone(), session(), can('editor'), tags(),
    !preselect && typeof from === 'string' && /^[\w-]{1,64}$/.test(from) ? postToCopy(from) : null,
  ]);
  if (!live) return <UnavailableComposer><Panel title="Channels"><Unavailable /></Panel></UnavailableComposer>;
  const data = await composerData(preselect ?? original?.video ?? null);

  const links = channelLinks(live, data.brands);
  const destinations: Destination[] = live.filter(c => SUPPORTED[platform(c.identifier).key]).map(c => ({
    id: c.id, name: c.name, profile: c.profile, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnect,
  }));
  if (!destinations.length) return <UnavailableComposer>
    <Panel title="No channels">
      <Empty>Create a brand and connect its channels on <Link href="/brands" className="text-primary">Brands</Link> first.</Empty>
    </Panel>
  </UnavailableComposer>;

  const now = Date.now();
  const asked = z.iso.date().safeParse(day).data ?? '';
  // Nothing can be scheduled on a day that is over.
  const initialDate = asked < wall(now, local).slice(0, 10) ? '' : asked;
  const next = Object.fromEntries(Object.entries(usual ?? {}).map(([brand, known]) => [brand, nextTimes({ ...known, now, zone: home, from: instant(initialDate, '00:00', local), count: 6 })]));
  return <ViewerZone zone={local}><Composer {...data} next={next} destinations={destinations} tags={allTags} zone={local} home={home}
    preselect={preselect} copy={original && copyOf(original, data.renders, destinations, links.get(original.account)?.brandId)} initialDate={initialDate}
    // Per person, because they may share a browser. Visitors to the demo can't save anything, so there is nothing to finish.
    saveKey={who && `glacier-unfinished:${who.workspace}:${who.member ?? ''}`}
    canPublish={canPublish} canRewrite={!!process.env.OPENAI_API_KEY} logo={<Logo className="text-sm [&_svg]:size-4" />} timerStopped={!!clock?.stopped} lockable={studioNeedsLogin() && !!who} /></ViewerZone>;
}
