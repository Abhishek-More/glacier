import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { Access } from '../../../components/access';
import { Panel, Unavailable } from '../../../components/bits';
import { Shell } from '../../../components/shell';
import { channelLinks, savedChannels } from '../../../lib/channel-mapping';
import { read } from '../../../lib/data';
import { platform } from '../../../lib/format';
import { channels, settle } from '../../../lib/postiz';
import { studioAccess } from '../../../lib/studio';
import { Composer } from './composer';
import { publishableRenders, type Brand, type Destination, type Product, type Render } from './types';

export default function Page({ searchParams }: PageProps<'/publishing/new'>) {
  return <Shell title="New post" section="/publishing"><New searchParams={searchParams} /></Shell>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// publish() rejects TikTok, so it is never offered.
const SUPPORTED: Record<string, true> = { youtube: true, instagram: true, facebook: true };

const back = (
  <Link href="/publishing" className="flex w-fit items-center gap-1.5 font-medium text-muted-foreground hover:text-accent">
    <ArrowLeft size={15} aria-hidden /> Publishing
  </Link>
);

// Private: brand defaults, products and unpublished renders only load for an unlocked session.
const composerData = (wanted: string | null) => read(async tx => {
  const [brands, products, renders] = await Promise.all([
    tx<(Brand & { channels: { id: string; platform: string }[] })[]>`
      select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, n.default_caption as "defaultCaption", n.hashtags, n.disclosure,
        ${savedChannels(tx)} as channels from niches n order by 2`,
    tx<Product[]>`select p.id, p.niche_id as "brandId", p.name, p.category, coalesce(nullif(btrim(p.affiliate_url), ''), p.url) as link,
        nullif(btrim(p.affiliate_url), '') is not null as affiliate,
        coalesce(array_agg(tp.tip_id) filter (where tp.tip_id is not null), '{}') as "tipIds"
      from products p left join tip_products tp on tp.product_id = p.id group by p.id order by p.name`,
    // ponytail: the 50 newest manual renders (plus ?video); paginate if the library outgrows a select.
    tx<Render[]>`select v.id, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
        coalesce(v.script->>'caption', v.narration->>'caption', '') as caption, t.mistake as tip, t.id as "tipId",
        t.niche_id as "brandId", v.status, v.preview_url as preview, v.preview_url is not null and v.postiz_media_id is not null as ready,
        v.preview_requested_at is not null as requested, v.preview_error as "previewError",
        coalesce(d."postedTo", '{}') as "postedTo", coalesce(d.unsettled, false) as unsettled
      from ${publishableRenders(tx)}
      order by v.id = ${wanted} desc nulls last, v.rendered_at desc limit 50`,
  ]);
  return { brands: [...brands], products: [...products], renders: [...renders] };
});

async function New({ searchParams }: { searchParams: PageProps<'/publishing/new'>['searchParams'] }) {
  if (await studioAccess() !== 'open') return <>{back}<Access /></>;
  const { video } = await searchParams;
  const wanted = typeof video === 'string' && UUID.test(video) ? video : null;
  // ponytail: cached channel list (Postiz allows 30 requests/h); publish() rechecks channels live before posting.
  const [data, live] = await Promise.all([composerData(wanted), settle(channels())]);
  if (!live) return <>{back}<Access /><Panel title="Channels"><Unavailable /></Panel></>;

  const links = channelLinks(live.data, data.brands);
  const destinations: Destination[] = live.data.filter(c => SUPPORTED[platform(c.identifier).key]).map(c => ({
    id: c.id, name: c.name, picture: c.picture, identifier: c.identifier, brandId: links.get(c.id)?.brandId ?? null,
    disabled: c.disabled, reconnect: !!c.reconnectSuggested,
  }));
  const preselect = wanted && data.renders.some(r => r.id === wanted) ? wanted : null;

  return (
    <>
      {back}
      <Access />
      {wanted && !preselect && (
        <p role="alert" className="rounded-lg bg-warning-soft px-4 py-3 text-warning">
          That video can't be published here. Only finished renders made outside the automated pipeline, and not posted outside the dashboard, can be posted by hand.
        </p>
      )}
      {destinations.length
        ? <Composer brands={data.brands} destinations={destinations} products={data.products} renders={data.renders} preselect={preselect} />
        : <Panel title="No channels">
            <p className="px-5 py-10 text-center text-muted-foreground">
              Connect a YouTube, Instagram or Facebook account on <Link href="/channels" className="text-accent">Channels</Link> first.
            </p>
          </Panel>}
    </>
  );
}
