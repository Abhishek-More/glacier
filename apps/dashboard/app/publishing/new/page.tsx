import { sql } from '@glacier/database';
import { io } from 'next/cache';
import Link from 'next/link';
import { Suspense } from 'react';
import { z } from 'zod';
import { Access } from '../../../components/access';
import { Empty, Unavailable } from '../../../components/bits';
import { Shell, ShellLoading } from '../../../components/shell';
import { ViewerZone } from '../../../components/zone';
import { lastMadeWithAi } from '../../../lib/brands';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { isRelease, read } from '../../../lib/data';
import { platform } from '../../../lib/format';
import { postingTimes } from '../../../lib/posting-times';
import { channels, settle, timer } from '../../../lib/posts';
import { publishableRenders } from '../../../lib/publish';
import { session } from '../../../lib/session';
import { can, studioAccess } from '../../../lib/studio';
import { tags } from '../../../lib/tags';
import { viewerZone, zone } from '../../../lib/zone';
import { Compose } from './compose';
import { copyOf, postToCopy } from './copy';
import { defaults } from './plan';
import { blank, type Brand, type Destination, type Product, type Render } from './types';

const FRAME = { title: 'New post', section: '/publishing', back: { href: '/publishing', label: 'Publishing' } } as const;

/** Where every new post starts, whether it is one video or many. */
export default function Page({ searchParams }: PageProps<'/publishing/new'>) {
  return <Suspense fallback={<ShellLoading {...FRAME} />}>
    <New searchParams={searchParams} />
  </Suspense>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// publishPosts() refuses the rest.
const SUPPORTED = ['youtube', 'instagram', 'facebook', 'tiktok'];

const Closed = ({ children }: { children?: React.ReactNode }) => <Shell {...FRAME}><Access />{children}</Shell>;

const composerData = (wanted: string | null) => read(async tx => {
  const [brands, products, renders] = await Promise.all([
    tx.execute<Brand & { channels: { id: string; platform: string }[] }>(sql`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        ${lastMadeWithAi} as "madeWithAi", ${savedChannels} as channels from niches n order by 2`),
    tx.execute<Product>(sql`select p.id, p.niche_id as "brandId", p.name, p.category, coalesce(nullif(btrim(p.affiliate_url), ''), p.url) as link,
        nullif(btrim(p.affiliate_url), '') is not null as affiliate,
        coalesce(array_agg(tp.tip_id) filter (where tp.tip_id is not null), '{}') as "tipIds"
      from products p left join tip_products tp on tp.product_id = p.id group by p.id order by p.name`),
    // Keep the linked video in the recent library even when it's older than the latest 50.
    tx.execute<Render>(sql`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        coalesce(v.script->>'caption', v.narration->>'caption', '') as caption, t.mistake as tip, t.id as "tipId",
        t.niche_id as "brandId", case when exists (select 1 from posts where id = any(v.post_ids) and ${isRelease}) then 'published' else v.status end as status,
        v.duration_seconds as duration, v.preview_url as preview,
        coalesce(d."postedTo", '{}') as "postedTo"
      from ${publishableRenders}
      order by v.id = ${wanted} desc nulls last, v.rendered_at desc limit 50`),
  ]);
  return { brands: [...brands], products: [...products], renders: [...renders] };
});

async function New({ searchParams }: { searchParams: PageProps<'/publishing/new'>['searchParams'] }) {
  await io();
  if (await studioAccess() !== 'open') return <Closed />;
  if (!await can('contributor')) return <Closed><Empty>Your role can see posts but not write them. Ask the owner of this workspace.</Empty></Closed>;
  const { video, day, from, brand } = await searchParams;
  const preselect = typeof video === 'string' && UUID.test(video) ? video : null;
  const [times, live, clock, home, local, who, canPublish, allTags, original] = await Promise.all([
    // Only suggestions, so Compose works without them.
    settle(postingTimes()), settle(channels()), settle(timer()), zone(), viewerZone(), session(), can('editor'), tags(),
    !preselect && typeof from === 'string' && /^[\w-]{1,64}$/.test(from) ? postToCopy(from) : null,
  ]);
  if (!live) return <Closed><Unavailable /></Closed>;
  const data = await composerData(preselect ?? original?.video ?? null);

  const links = channelLinks(live, data.brands);
  const destinations: Destination[] = live.filter(c => SUPPORTED.includes(platform(c.identifier).key)).map(c => ({
    id: c.id, name: c.name, profile: c.profile, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnect,
  })).sort((a, b) => SUPPORTED.indexOf(platform(a.identifier).key) - SUPPORTED.indexOf(platform(b.identifier).key));
  if (!destinations.length) return <Closed><Empty>Create a brand and connect its channels on <Link href="/brands" className="text-primary">Brands</Link> first.</Empty></Closed>;

  const render = data.renders.find(r => r.id === preselect);
  const copy = original ? copyOf(original, data.renders, destinations, links.get(original.account)?.brandId)
    : render ? { ...blank, source: { kind: 'video' as const, id: render.id }, brandKey: render.brandId, selected: defaults(destinations, render.brandId) } : null;
  return <ViewerZone zone={local}><Compose
    // A link to another post starts over.
    key={`${preselect} ${from} ${day} ${brand}`}
    {...data} destinations={destinations} tags={allTags} times={times} zone={local} home={home} copy={copy} missing={!!preselect && !render}
    day={z.iso.date().safeParse(day).data ?? null} brandId={data.brands.find(b => b.id === brand)?.id ?? null}
    // Per person, because they may share a browser. Visitors to the demo can't save anything, so there is nothing to finish.
    saveKey={who && `glacier-unfinished:${who.workspace}:${who.member ?? ''}`}
    canPublish={canPublish} canRewrite={!!process.env.OPENAI_API_KEY} timerStopped={!!clock?.stopped} opened={Date.now()} /></ViewerZone>;
}
