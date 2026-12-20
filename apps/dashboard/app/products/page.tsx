import { Access } from '../../components/access';
import { Kpis } from '../../components/bits';
import { Shell } from '../../components/shell';
import { read } from '../../lib/data';
import { studioAccess } from '../../lib/studio';
import { Catalog, type Brand, type Product, type TipOption } from './catalog';

export default function Page() {
  return <Shell title="Products" section="/products"><Products /></Shell>;
}

async function Products() {
  const open = await studioAccess() === 'open';
  const { brands, products, tips } = await read(async tx => {
    const [brands, products, tips] = await Promise.all([
      tx<Brand[]>`select id, coalesce(nullif(brand_name, ''), name) as brand, status from niches order by 2`,
      tx<(Omit<Product, 'tip_count'>)[]>`select p.id, p.niche_id, p.name, p.asin, p.url, p.affiliate_url, p.category,
          array(select tp.tip_id::text from tip_products tp where tp.product_id = p.id) as tip_ids
        from products p order by p.category, p.name`,
      // Tips include drafts, so only Studio sessions receive them.
      open ? tx<TipOption[]>`select id, niche_id, mistake, status from tips order by status = 'retired', mistake` : [],
    ]);
    return { brands: [...brands], products: [...products], tips: [...tips] };
  });
  const list: Product[] = products.map(p => ({ ...p, tip_count: p.tip_ids.length, tip_ids: open ? p.tip_ids : [] }));
  const missing = list.filter(p => !p.affiliate_url).length;
  const unused = list.filter(p => !p.tip_count).length;
  return (
    <>
      <Access />
      <Kpis items={[
        { label: 'Products', value: String(list.length), note: `${brands.length} brand${brands.length === 1 ? '' : 's'}` },
        { label: 'Affiliate links', value: String(list.length - missing) },
        { label: 'Missing affiliate link', value: String(missing), tone: missing ? 'warning' : undefined, note: missing ? 'Falls back to the product page' : undefined },
        { label: 'Not on any tip', value: String(unused), note: 'Automation only uses assigned products' },
      ]} />
      <Catalog brands={brands} products={list} tips={open ? tips : null} />
    </>
  );
}
