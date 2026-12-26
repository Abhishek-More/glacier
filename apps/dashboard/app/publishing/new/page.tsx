import { ArrowLeft } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../../components/access';
import { Empty, Panel, Unavailable } from '../../../components/bits';
import { Shell } from '../../../components/shell';
import { Logo } from '../../../components/nav';
import { brandBestTimes } from '../../../lib/best-times';
import { lastMadeWithAi, localTimes } from '../../../lib/brands';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { read, videoDisplayStatus } from '../../../lib/data';
import { platform, today } from '../../../lib/format';
import { channels, posts, settle, timer } from '../../../lib/posts';
import { session, studioNeedsLogin } from '../../../lib/session';
import { openSlots } from '../../../lib/slots';
import { can, studioAccess } from '../../../lib/studio';
import { tags } from '../../../lib/tags';
import { zone } from '../../../lib/zone';
import { Composer } from './composer';
import { copyOf, postToCopy } from './copy';
import { publishableRenders, type Brand, type Destination, type Product, type Render } from './types';

export default function Page({ searchParams }: PageProps<'/publishing/new'>) {
  return <Suspense fallback={<p className="p-12 text-center text-muted-foreground">Loading composer…</p>}>
    <New searchParams={searchParams} />
  </Suspense>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// publish() rejects TikTok, so it is never offered.
const SUPPORTED: Record<string, true> = { youtube: true, instagram: true, facebook: true };

function UnavailableComposer({ children }: { children?: React.ReactNode }) {
  return <Shell title="New post" section="/publishing">
    <Link href="/publishing" className="flex w-fit items-center gap-1.5 font-medium text-muted-foreground hover:text-primary">
      <ArrowLeft size={15} aria-hidden /> Publishing
    </Link>
    <Access />
    {children}
  </Shell>;
}

const composerData = (wanted: string | null, zone: string) => read(async tx => {
  const [brands, products, renders] = await Promise.all([
    tx<(Brand & { times: string[]; channels: { id: string; platform: string }[] })[]>`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        ${lastMadeWithAi(tx)} as "madeWithAi", ${localTimes(tx, zone)} as times, ${savedChannels(tx)} as channels from niches n order by 2`,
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
  const initialDate = z.iso.date().safeParse(day).data ?? '';
  const preselect = typeof video === 'string' && UUID.test(video) ? video : null;
  const [feed, live, clock, local, who, canPublish, allTags, original] = await Promise.all([
    settle(posts(today())), settle(channels()), settle(timer()), zone(), session(), can('editor'), tags(),
    !preselect && typeof from === 'string' && /^[\w-]{1,64}$/.test(from) ? postToCopy(from) : null,
  ]);
  if (!live) return <UnavailableComposer><Panel title="Channels"><Unavailable /></Panel></UnavailableComposer>;
  const data = await composerData(preselect ?? original?.video ?? null, local);
  // Only a suggestion, so Compose works without it.
  const best = data.brands.every(b => b.times.length) ? null : await settle(brandBestTimes());

  const links = channelLinks(live, data.brands);
  const destinations: Destination[] = live.filter(c => SUPPORTED[platform(c.identifier).key]).map(c => ({
    id: c.id, name: c.name, profile: c.profile, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnect,
  }));
  if (!destinations.length) return <UnavailableComposer>
    <Panel title="No channels">
      <p className="px-5 py-10 text-center text-muted-foreground">
        Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-primary">Channels</Link> first.
      </p>
    </Panel>
  </UnavailableComposer>;

  const now = Date.now();
  const bestTimes = (brand: typeof data.brands[number]) => brand.times.length ? [] : best?.get(brand.id)?.map(b => b.time).sort() ?? [];
  // Without the calendar there is no telling which times are free.
  const slots = !feed ? {} : Object.fromEntries(data.brands.map(b => [b.id, openSlots({
    times: b.times.length ? b.times : bestTimes(b), now, zone: local,
    taken: feed.filter(p => links.get(p.integration.id)?.brandId === b.id).map(p => Date.parse(p.publishDate)),
  })]));
  return <Composer {...data} slots={slots} best={data.brands.filter(b => bestTimes(b).length).map(b => b.id)} destinations={destinations} tags={allTags} zone={local}
    preselect={preselect} copy={original && copyOf(original, data.renders, destinations, links.get(original.account)?.brandId)} initialDate={initialDate}
    // Per person, because they may share a browser. Visitors to the demo can't save anything, so there is nothing to finish.
    saveKey={who && `glacier-unfinished:${who.workspace}:${who.member ?? ''}`}
    canPublish={canPublish} canRewrite={!!process.env.OPENAI_API_KEY} logo={<Logo />} timerStopped={!!clock?.stopped} lockable={studioNeedsLogin() && !!who} />;
}
