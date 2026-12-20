'use server';

import { revalidatePath } from 'next/cache';
import postgres from 'postgres';
import { z } from 'zod';
import { requireWrite, writeDb } from '../../lib/studio';

export type Result = { ok: boolean; message: string };

const fail = (message: string): Result => ({ ok: false, message });

// Public https links only: no credentials, no bare hosts like https://localhost.
function isHttps(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.includes('.') && !url.username && !url.password;
  } catch {
    return false;
  }
}

const Link = z.string().max(2048, 'Links can be up to 2048 characters.').refine(isHttps, 'Use a full https:// link.');
const Product = z.object({
  id: z.union([z.literal(''), z.uuid()]),
  nicheId: z.uuid('Choose a brand.'),
  name: z.string().min(1, 'Add a product name.').max(200, 'Keep the name to 200 characters.'),
  asin: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, 'The ASIN or SKU can use letters, numbers, dots, dashes and underscores.'),
  category: z.string().min(1, 'Add a category.').max(80, 'Keep the category to 80 characters.'),
  url: Link,
  affiliateUrl: z.union([z.literal(''), Link]),
  tipIds: z.array(z.uuid()).max(500),
});

const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

function dbError(error: unknown, fallback: string) {
  if (error instanceof postgres.PostgresError) {
    if (error.code === '23505') return 'This brand already has a product with that ASIN or SKU.';
    if (error.code === '23503') return 'That brand or tip no longer exists. Reload and try again.';
  }
  return fallback;
}

export async function saveProduct(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite(); } catch (error) { return fail(error instanceof Error ? error.message : 'Unlock the dashboard to make changes.'); }
  const parsed = Product.safeParse({
    ...Object.fromEntries(['id', 'nicheId', 'name', 'asin', 'category', 'url', 'affiliateUrl'].map(name => [name, text(form, name)])),
    tipIds: form.getAll('tipIds'),
  });
  if (!parsed.success) return fail(parsed.error.issues[0].message);
  const p = parsed.data;
  let outcome: { saved: boolean; skipped: number };
  try {
    outcome = await writeDb().begin(async sql => {
      const [row] = p.id
        ? await sql<{ id: string }[]>`update products set niche_id = ${p.nicheId}, name = ${p.name}, asin = ${p.asin},
            category = ${p.category}, url = ${p.url}, affiliate_url = ${p.affiliateUrl} where id = ${p.id} returning id`
        : await sql<{ id: string }[]>`insert into products (niche_id, name, asin, category, url, affiliate_url)
            values (${p.nicheId}, ${p.name}, ${p.asin}, ${p.category}, ${p.url}, ${p.affiliateUrl}) returning id`;
      if (!row) return { saved: false, skipped: 0 };
      // Replace the assignments; only tips in the product's brand count, so automation never mixes brands.
      await sql`delete from tip_products where product_id = ${row.id}`;
      const ids = [...new Set(p.tipIds)];
      const { count } = ids.length
        ? await sql`insert into tip_products (tip_id, product_id)
            select id, ${row.id} from tips where niche_id = ${p.nicheId} and id = any(${ids}::uuid[])`
        : { count: 0 };
      return { saved: true, skipped: ids.length - count };
    });
  } catch (error) {
    return fail(dbError(error, 'Could not save the product. Check the dashboard database permissions and migrations.'));
  }
  revalidatePath('/products');
  if (!outcome.saved) return fail('This product was deleted. Reload to see the current list.');
  const done = p.id ? 'Product saved.' : 'Product added.';
  return { ok: true, message: outcome.skipped ? `${done} ${outcome.skipped} tip${outcome.skipped === 1 ? '' : 's'} from another brand or deleted were skipped.` : done };
}

export async function deleteProduct(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite(); } catch (error) { return fail(error instanceof Error ? error.message : 'Unlock the dashboard to make changes.'); }
  const id = text(form, 'id');
  if (!z.uuid().safeParse(id).success) return fail('Choose a valid product.');
  let count: number;
  try {
    // tip_products cascades; nothing else references products.
    ({ count } = await writeDb()`delete from products where id = ${id}`);
  } catch (error) {
    return fail(dbError(error, 'Could not delete the product. Check the dashboard database permissions.'));
  }
  revalidatePath('/products');
  return count ? { ok: true, message: 'Product deleted.' } : fail('This product was already deleted.');
}
