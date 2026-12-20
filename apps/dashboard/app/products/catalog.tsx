'use client';

import { Check, Copy, ExternalLink, LoaderCircle, Pencil, Plus, Trash2 } from 'lucide-react';
import { startTransition, useActionState, useState } from 'react';
import { Empty, Panel, Status } from '../../components/bits';
import { cn } from '../../lib/utils';
import { deleteProduct, saveProduct, type Result } from './actions';

export type Brand = { id: string; brand: string; status: string };
export type TipOption = { id: string; niche_id: string; mistake: string; status: string };
export type Product = {
  id: string; niche_id: string; name: string; asin: string; url: string; affiliate_url: string; category: string;
  /** Empty for guests: only the count is public. */
  tip_ids: string[]; tip_count: number;
};

const IDLE: Result = { ok: false, message: '' };
const label = 'flex flex-col gap-1.5 font-medium';
const hint = 'text-xs font-normal text-muted-foreground';
const ALL = '';

/** Submits without React's automatic form reset, so a rejected save keeps what was typed. */
function submit(run: (form: FormData) => void, confirmText?: string) {
  return (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (confirmText && !window.confirm(confirmText)) return;
    const form = new FormData(event.currentTarget);
    startTransition(() => run(form));
  };
}

export function Catalog({ brands, products, tips }: { brands: Brand[]; products: Product[]; tips: TipOption[] | null }) {
  const [brand, setBrand] = useState(ALL);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null); // product id, 'new', or null
  const [notice, setNotice] = useState('');
  const editable = tips !== null;
  const name = new Map(brands.map(b => [b.id, b.brand]));
  const q = query.trim().toLowerCase();
  const shown = products.filter(p => (brand === ALL || p.niche_id === brand)
    && (!q || [p.name, p.asin, p.category, name.get(p.niche_id) ?? ''].some(s => s.toLowerCase().includes(q))));
  const done = (message: string) => { setEditing(null); setNotice(message); };

  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className={cn(label, 'min-w-44 flex-1 sm:max-w-60')}>
          Brand
          <select className="field" value={brand} onChange={e => setBrand(e.target.value)}>
            <option value={ALL}>All brands</option>
            {brands.map(b => <option key={b.id} value={b.id}>{b.brand}{b.status === 'paused' ? ' (paused)' : ''}</option>)}
          </select>
        </label>
        <label className={cn(label, 'min-w-44 flex-1 sm:max-w-72')}>
          Search
          <input type="search" className="field" value={query} onChange={e => setQuery(e.target.value)} placeholder="Name, ASIN or category" />
        </label>
        {editable && brands.length > 0 && (
          <button type="button" className="btn btn-primary ml-auto" onClick={() => { setNotice(''); setEditing('new'); }} disabled={editing === 'new'}>
            <Plus size={15} aria-hidden /> Add product
          </button>
        )}
      </div>
      <p role="status" className="text-[13px] text-success empty:hidden">{notice}</p>
      {editing === 'new' && tips && (
        <Panel title="Add product">
          <ProductForm brands={brands} tips={tips} nicheId={brand || brands[0].id} onCancel={() => setEditing(null)} onDone={done} />
        </Panel>
      )}
      <Panel title="Catalog" action={`${shown.length} of ${products.length}`}>
        {!brands.length ? <Empty>No brands yet. Products belong to a brand, so add a niche first.</Empty>
          : !products.length ? <Empty>{editable ? 'No products yet. Add one, then assign it to tips so automation links it.' : 'No products yet.'}</Empty>
          : !shown.length ? <Empty>No products match these filters.</Empty>
          : (
            <ul aria-label="Products">
              {shown.map(p => (
                <li key={p.id} className="border-b last:border-b-0">
                  {editing === p.id && tips
                    ? <div className="bg-muted/40">
                        <ProductForm product={p} brands={brands} tips={tips} nicheId={p.niche_id} onCancel={() => setEditing(null)} onDone={done} />
                      </div>
                    : <Row product={p} brand={name.get(p.niche_id) ?? 'Unknown brand'} tips={tips}
                        onEdit={() => { setNotice(''); setEditing(p.id); }} onDeleted={setNotice} />}
                </li>
              ))}
            </ul>
          )}
      </Panel>
    </>
  );
}

function Row({ product: p, brand, tips, onEdit, onDeleted }: {
  product: Product; brand: string; tips: TipOption[] | null; onEdit: () => void; onDeleted: (message: string) => void;
}) {
  // The link captions use: the affiliate link, else the product page. Rows saved outside the dashboard may hold anything.
  const link = [p.affiliate_url, p.url].find(url => url.startsWith('https://'));
  const assigned = tips?.filter(t => p.tip_ids.includes(t.id)) ?? [];
  return (
    <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex min-w-0 flex-col gap-1.5">
        <p className="font-[570] wrap-anywhere">{p.name}</p>
        <p className="text-[13px] text-muted-foreground wrap-anywhere">{brand} · {p.category} · <span className="font-mono">{p.asin}</span></p>
        <div className="flex flex-wrap gap-1.5">
          {p.affiliate_url ? <Status tone="success">Affiliate link</Status> : <Status tone="warning">Product page only</Status>}
          <Status tone={p.tip_count ? 'accent' : 'neutral'}>{p.tip_count ? `On ${p.tip_count} tip${p.tip_count === 1 ? '' : 's'}` : 'Not on any tip'}</Status>
        </div>
        {assigned.length > 0 && <p className="text-[13px] text-muted-foreground">Tips: {assigned.map(t => t.mistake).join(' · ')}</p>}
        {link
          ? <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="w-fit font-mono text-xs text-accent break-all hover:underline">{link}</a>
          : <p className="text-xs text-danger">No valid https link saved.</p>}
      </div>
      <div className="flex shrink-0 flex-wrap items-start gap-2">
        {link && <CopyLink text={link} />}
        {link && (
          <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="btn" aria-label={`Preview ${p.name} link`}>
            <ExternalLink size={15} aria-hidden /> Preview
          </a>
        )}
        {tips && <>
          <button type="button" className="btn" onClick={onEdit} aria-label={`Edit ${p.name}`}><Pencil size={15} aria-hidden /> Edit</button>
          <Delete product={p} onDeleted={onDeleted} />
        </>}
      </div>
    </div>
  );
}

function CopyLink({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const copy = () => navigator.clipboard.writeText(text).then(() => 'copied' as const, () => 'failed' as const).then(next => {
    setState(next);
    setTimeout(() => setState('idle'), 2000);
  });
  return (
    <button type="button" className="btn" onClick={copy} aria-live="polite">
      {state === 'copied' ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
      {state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : 'Copy link'}
    </button>
  );
}

function Delete({ product: p, onDeleted }: { product: Product; onDeleted: (message: string) => void }) {
  const [state, run, pending] = useActionState(async (previous: Result, form: FormData) => {
    const result = await deleteProduct(previous, form);
    if (result.ok) onDeleted(result.message);
    return result;
  }, IDLE);
  const used = p.tip_count ? ` It is linked from ${p.tip_count} tip${p.tip_count === 1 ? '' : 's'}; future videos for them will no longer mention it.` : '';
  return (
    <form onSubmit={submit(run, `Delete "${p.name}"?${used} Published posts keep their links. This can't be undone.`)} className="flex flex-col gap-1.5">
      <input type="hidden" name="id" value={p.id} />
      <button disabled={pending} aria-busy={pending} className="btn text-danger" aria-label={`Delete ${p.name}`}>
        {pending ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : <Trash2 size={15} aria-hidden />} Delete
      </button>
      {state.message && !state.ok && <p role="alert" className="max-w-56 text-[13px] text-danger">{state.message}</p>}
    </form>
  );
}

function ProductForm({ product: p, brands, tips, nicheId: initial, onCancel, onDone }: {
  product?: Product; brands: Brand[]; tips: TipOption[]; nicheId: string; onCancel: () => void; onDone: (message: string) => void;
}) {
  const [nicheId, setNicheId] = useState(initial);
  const [state, run, pending] = useActionState(async (previous: Result, form: FormData) => {
    const result = await saveProduct(previous, form);
    if (result.ok) onDone(result.message);
    return result;
  }, IDLE);
  const options = tips.filter(t => t.niche_id === nicheId);
  const changedBrand = p && nicheId !== p.niche_id && p.tip_ids.length > 0;
  return (
    <form onSubmit={submit(run)} className="grid gap-4 px-5 py-5 sm:grid-cols-2">
      <input type="hidden" name="id" value={p?.id ?? ''} />
      <label className={label}>
        Brand
        <select name="nicheId" required className="field" value={nicheId} onChange={e => setNicheId(e.target.value)}>
          {brands.map(b => <option key={b.id} value={b.id}>{b.brand}</option>)}
        </select>
        {changedBrand && <span className="text-xs font-normal text-warning">Moving brands removes its current tip assignments.</span>}
      </label>
      <label className={label}>
        Category
        <input name="category" required maxLength={80} defaultValue={p?.category} className="field" placeholder="e.g. Chalk bags" />
      </label>
      <label className={label}>
        Product name
        <input name="name" required maxLength={200} defaultValue={p?.name} className="field" />
        <span className={hint}>Scripts may mention this name.</span>
      </label>
      <label className={label}>
        ASIN or SKU
        <input name="asin" required maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" defaultValue={p?.asin} className="field font-mono" />
      </label>
      <label className={label}>
        Product page
        <input name="url" type="url" required maxLength={2048} pattern="https://.*" defaultValue={p?.url} className="field" placeholder="https://www.amazon.com/dp/…" />
        <span className={hint}>Canonical https link, used when there's no affiliate link.</span>
      </label>
      <label className={label}>
        <span>Affiliate link <span className="font-normal text-muted-foreground">(optional)</span></span>
        <input name="affiliateUrl" type="url" maxLength={2048} pattern="https://.*" defaultValue={p?.affiliate_url} className="field" placeholder="https://amzn.to/…" />
        <span className={hint}>Captions and the composer use this when set.</span>
      </label>
      <fieldset key={nicheId} className="flex flex-col gap-1.5 sm:col-span-2">
        <legend className="mb-1.5 font-medium">Use in tips <span className="font-normal text-muted-foreground">(same brand only)</span></legend>
        {options.length ? (
          <div className="grid max-h-56 gap-1 overflow-y-auto rounded-lg border p-2 sm:grid-cols-2">
            {options.map(t => (
              <label key={t.id} className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                <input type="checkbox" name="tipIds" value={t.id} defaultChecked={p?.tip_ids.includes(t.id)} className="mt-0.5 accent-accent" />
                <span className="min-w-0 wrap-anywhere">
                  {t.mistake}
                  {t.status !== 'approved' && <span className="text-muted-foreground"> · {t.status}</span>}
                </span>
              </label>
            ))}
          </div>
        ) : <p className={hint}>This brand has no tips yet.</p>}
      </fieldset>
      {state.message && !state.ok && <p role="alert" className="text-[13px] text-danger sm:col-span-2">{state.message}</p>}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button disabled={pending} aria-busy={pending} className="btn btn-primary">
          {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />} {p ? 'Save product' : 'Add product'}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={pending}>Cancel</button>
      </div>
    </form>
  );
}
