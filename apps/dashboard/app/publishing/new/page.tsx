import { ArrowLeft } from 'lucide-react';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../../components/access';
import { Panel, Unavailable } from '../../../components/bits';
import { Shell } from '../../../components/shell';
import { Logo } from '../../../components/nav';
import { localTimes } from '../../../lib/automation';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { read, videoDisplayStatus } from '../../../lib/data';
import { platform, today } from '../../../lib/format';
import { channels, posts, released, settle } from '../../../lib/postiz';
import { isDemo, studioNeedsLogin } from '../../../lib/session';
import { openSlots } from '../../../lib/slots';
import { studioAccess } from '../../../lib/studio';
import { Composer } from './composer';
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

const composerData = (wanted: string | null, released: string[]) => read(async tx => {
  const [brands, products, renders] = await Promise.all([
    tx<(Brand & { active: boolean; times: string[]; channels: { id: string; platform: string; automated: boolean }[] })[]>`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        n.status = 'active' as active, ${localTimes(tx)} as times, ${savedChannels(tx)} as channels from niches n order by 2`,
    tx<Product[]>`select p.id, p.niche_id as "brandId", p.name, p.category, coalesce(nullif(btrim(p.affiliate_url), ''), p.url) as link,
        nullif(btrim(p.affiliate_url), '') is not null as affiliate,
        coalesce(array_agg(tp.tip_id) filter (where tp.tip_id is not null), '{}') as "tipIds"
      from products p left join tip_products tp on tp.product_id = p.id group by p.id order by p.name`,
    // Keep the linked video in the recent library even when it's older than the latest 50.
    tx<Render[]>`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        coalesce(v.script->>'caption', v.narration->>'caption', '') as caption, t.mistake as tip, t.id as "tipId",
        t.niche_id as "brandId", ${videoDisplayStatus(tx, released)} as status, v.duration_seconds as duration, v.preview_url as preview,
        v.preview_url is not null and v.postiz_media_id is not null as ready,
        v.preview_requested_at is not null as requested, v.preview_error as "previewError",
        coalesce(d."postedTo", '{}') as "postedTo", coalesce(d.unsettled, false) as unsettled
      from ${publishableRenders(tx)}
      order by v.id = ${wanted} desc nulls last, v.rendered_at desc limit 50`,
  ]);
  return { brands: [...brands], products: [...products], renders: [...renders] };
});

async function New({ searchParams }: { searchParams: PageProps<'/publishing/new'>['searchParams'] }) {
  await io();
  if (await studioAccess() !== 'open') return <UnavailableComposer />;
  const { video, day } = await searchParams;
  const initialDate = z.iso.date().safeParse(day).data ?? '';
  const wanted = typeof video === 'string' && UUID.test(video) ? video : null;
  // ponytail: cached channel list (Postiz allows 30 requests/h); publish() rechecks channels live before posting.
  const [feed, live] = await Promise.all([settle(posts(today())), settle(channels())]);
  if (!live) return <UnavailableComposer><Panel title="Channels"><Unavailable /></Panel></UnavailableComposer>;
  const data = await composerData(wanted, feed?.data.filter(released).map(p => p.id) ?? []);

  const links = channelLinks(live.data, data.brands);
  const destinations: Destination[] = live.data.filter(c => SUPPORTED[platform(c.identifier).key]).map(c => ({
    id: c.id, name: c.name, profile: c.profile, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnectSuggested,
  }));
  if (!destinations.length) return <UnavailableComposer>
    <Panel title="No channels">
      <p className="px-5 py-10 text-center text-muted-foreground">
        Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-primary">Channels</Link> first.
      </p>
    </Panel>
  </UnavailableComposer>;

  const now = Date.now();
  // Without the calendar there is no telling which times are free.
  const slots = !feed ? {} : Object.fromEntries(data.brands.map(b => [b.id, openSlots({
    times: b.times, automated: b.active && b.channels.some(c => c.automated), now,
    taken: feed.data.filter(p => links.get(p.integration.id)?.brandId === b.id).map(p => Date.parse(p.publishDate)),
  })]));
  return <Composer {...data} slots={slots} destinations={destinations} preselect={wanted} initialDate={initialDate} logo={<Logo />} lockable={studioNeedsLogin() && !await isDemo()} />;
}
