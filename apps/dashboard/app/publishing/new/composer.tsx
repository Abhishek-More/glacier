'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { ChannelCell, Panel, Progress, Status } from '../../../components/bits';
import { Refresh } from '../../../components/client';
import { platform } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { publish, requestPreview } from './actions';
import type { Brand, Destination, Product, PublishInput, Render, Visibility } from './types';
import { MAX_UPLOAD_BYTES, uploadVideo } from './upload';

type Props = { brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[]; preselect: string | null };
type Source = { kind: 'video'; id: string } | { kind: 'upload'; id: string; name: string; url: string };
type Fields = { title: string; body: string; hashtags: string; visibility: Visibility };
type Result = { ok: boolean; message: string };
type Post = { channel: Destination; key: string; fields: Fields; caption: string; text: string };

// Server fallback when no brand is chosen; shown here so the review matches what goes out.
const STANDARD = 'I earn commissions from qualifying purchases. AI-generated voice.';
const NONE = 'none';
// Caption limits count the whole post: disclosure, caption, links and hashtags.
// Titles: YouTube requires one; Facebook uses it as the optional video title; Instagram has none, so it opens the caption.
const RULES: Record<string, { caption: number; title?: number; required?: boolean; titleHint: string; shown: string; visibility: string }> = {
  youtube: { title: 100, required: true, caption: 5000, titleHint: '', shown: '', visibility: '' },
  instagram: { caption: 2200, titleHint: 'Becomes the first line of the caption.', shown: 'Public', visibility: 'Public. Instagram has no visibility setting for posts.' },
  facebook: { title: 100, caption: 63_206, titleHint: 'Optional video title shown above the post.', shown: 'Public', visibility: 'Public. Facebook Page posts are visible to everyone.' },
};
const MIN_LEAD = 5 * 60_000;
const MAX_LEAD = 365 * 86_400_000;
const VISIBILITY: Record<Visibility, string> = { public: 'Public', unlisted: 'Unlisted', private: 'Private' };
const PAST: Record<string, string> = { drafted: ' (drafted)', scheduled: ' (scheduled)', published: ' (published)' };
const UNKNOWN = "We couldn't confirm what happened. Check Publishing before sending again.";

const label = 'flex flex-col gap-1.5 font-medium';
const hint = 'text-xs font-normal text-muted-foreground';
const note = 'px-5 py-5 text-muted-foreground';

// Same normalization publish() applies before appending hashtags, so previews and counts match the post.
const normalizeTags = (raw: string) => raw.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ');
const tipProducts = (products: Product[], render?: Render) => render ? products.filter(p => p.tipIds.includes(render.tipId)).map(p => p.id) : [];

/** Manual post composer. A successful send starts a fresh form (and request id) only when asked. */
export function Composer(props: Props) {
  const [round, setRound] = useState(0);
  return <Form key={round} {...props} restart={() => setRound(r => r + 1)} />;
}

function Form({ brands, destinations, products, renders, preselect, restart }: Props & { restart: () => void }) {
  const initial = renders.find(r => r.id === preselect);
  const [source, setSource] = useState<Source | null>(initial ? { kind: 'video', id: initial.id } : null);
  const [brandKey, setBrandKey] = useState(initial?.brandId ?? (brands.length === 1 ? brands[0].id : ''));
  const [selected, setSelected] = useState<string[]>([]);
  const [productIds, setProductIds] = useState(() => tipProducts(products, initial));
  const [edits, setEdits] = useState<Record<string, Partial<Fields>>>({});
  const [type, setType] = useState<PublishInput['type']>('schedule');
  const [when, setWhen] = useState('');
  const [late, setLate] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  // Stable for this form, so a repeated send never posts twice to the same channel.
  const [requestId] = useState(() => crypto.randomUUID());
  const [result, setResult] = useState<Result | null>(null);
  const [sending, startSending] = useTransition();
  const busy = useRef(false);

  const objectUrl = source?.kind === 'upload' ? source.url : '';
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);

  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  const brand = brands.find(b => b.id === brandKey);
  // publish() rejects mixed brands: a video posts under its own brand or none, and a brand only reaches its own channels.
  const brandChoices = render ? brands.filter(b => b.id === render.brandId) : brands;
  const disclosure = brand?.disclosure.trim() || STANDARD;
  const links = products.filter(p => productIds.includes(p.id)).map(p => `${p.name}: ${p.link}`).join('\n');
  const base: Fields = {
    title: render?.title ?? '',
    body: [render?.caption.trim(), brand?.defaultCaption.trim()].filter(Boolean).join('\n\n'),
    hashtags: brand?.hashtags.trim() ?? '',
    visibility: 'public',
  };
  const posts: Post[] = destinations.filter(d => selected.includes(d.id)).map(channel => {
    const key = platform(channel.identifier).key;
    const fields = { ...base, ...edits[key] };
    const caption = [key === 'instagram' && fields.title.trim(), fields.body.trim(), links].filter(Boolean).join('\n\n');
    return { channel, key, fields, caption, text: [disclosure, caption, normalizeTags(fields.hashtags)].filter(Boolean).join('\n\n') };
  });
  const platforms = posts.filter((post, i) => posts.findIndex(p => p.key === post.key) === i);

  const problems = [
    !source && 'Choose a video or upload an MP4.',
    render && !render.ready && 'Upload the video preview first.',
    render?.unsettled && 'This video has unconfirmed posts. Reconcile them in Publishing first.',
    !brandKey && 'Choose a brand.',
    !posts.length && 'Choose at least one channel.',
    ...platforms.flatMap(({ key, fields, text }) => {
      const rule = RULES[key];
      const name = platform(key).name;
      return [
        rule.required && !fields.title.trim() && `Add a ${name} title.`,
        rule.title && fields.title.trim().length > rule.title && `Shorten the ${name} title to ${rule.title} characters.`,
        text.length > rule.caption && `${name} text is ${(text.length - rule.caption).toLocaleString()} characters too long.`,
      ];
    }),
    type === 'schedule' && !when && 'Pick a date and time.',
  ].filter((problem): problem is string => !!problem);

  function chooseBrand(key: string) {
    setBrandKey(key);
    setSelected(ids => ids.filter(id => (destinations.find(d => d.id === id)?.brandId ?? NONE) === key));
    setProductIds(ids => ids.filter(id => products.find(p => p.id === id)?.brandId === key));
  }
  function chooseVideo(id: string) {
    const next = renders.find(r => r.id === id);
    setSource(next ? { kind: 'video', id } : null);
    if (!next) return;
    chooseBrand(next.brandId);
    setProductIds(tipProducts(products, next));
  }
  const toggle = (list: string[], id: string) => list.includes(id) ? list.filter(x => x !== id) : [...list, id];
  const edit = (key: string, change: Partial<Fields>) => setEdits(all => ({ ...all, [key]: { ...all[key], ...change } }));

  function review() {
    // publish() accepts schedules 5 minutes to 365 days ahead; drafts with a planned time follow the same window.
    const lead = when && type !== 'now' ? new Date(when).getTime() - Date.now() : MIN_LEAD;
    const bad = lead < MIN_LEAD || lead > MAX_LEAD;
    setLate(bad);
    if (bad) return;
    setReviewing(true);
    window.scrollTo({ top: 0 });
  }

  function send() {
    if (busy.current || !source) return;
    busy.current = true;
    const input: PublishInput = {
      requestId, type, date: (type === 'now' || !when ? new Date() : new Date(when)).toISOString(),
      source: source.kind === 'video' ? { videoId: source.id } : { uploadId: source.id },
      brandId: brandKey === NONE ? null : brandKey,
      destinations: posts.map(({ channel, key, fields, caption }) => ({
        id: channel.id, title: fields.title.trim(), caption, hashtags: normalizeTags(fields.hashtags),
        visibility: key === 'youtube' ? fields.visibility : 'public',
      })),
    };
    startSending(async () => {
      try {
        setResult(await publish(input));
      } catch {
        setResult({ ok: false, message: UNKNOWN });
      }
      busy.current = false;
    });
  }

  if (reviewing) return (
    <Review posts={posts} brands={brands} brandKey={brandKey} title={render?.title ?? (source?.kind === 'upload' ? source.name : '')}
      media={source?.kind === 'upload' ? source.url : render?.preview ?? null}
      disclosure={disclosure} type={type} when={when} result={result} sending={sending}
      onSend={send} onBack={() => setReviewing(false)} onRestart={restart} />
  );

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_280px] xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-5">
        <Panel title="1. Video">
          <SourcePicker renders={renders} brands={brands} source={source} onVideo={chooseVideo} onUpload={setSource} onClear={() => setSource(null)} />
          <Media key={render?.id ?? objectUrl} source={source} render={render} />
        </Panel>

        <Panel title="2. Brand and channels" action={posts.length ? `${posts.length} selected` : undefined}>
          <div className="flex flex-col gap-3 px-5 pt-5 pb-4">
            <label className={label}>
              Brand
              <select className="field" value={brandKey} onChange={e => chooseBrand(e.target.value)}>
                <option value="" disabled>Choose a brand</option>
                {brandChoices.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                <option value={NONE}>No brand (unassigned channels, standard disclosure)</option>
              </select>
              <span className={hint}>
                Sets the disclosure, default text, hashtags, products and channels.
                {render && ' A generated video posts under its own brand, or with no brand to unassigned channels.'}
              </span>
            </label>
          </div>
          <Channels destinations={destinations} brandKey={brandKey} selected={selected} posted={render?.postedTo ?? []}
            onToggle={id => setSelected(s => toggle(s, id))} onSelect={ids => setSelected(s => [...s, ...ids.filter(id => !s.includes(id))])} />
        </Panel>

        <Panel title="3. Affiliate products" action={productIds.length ? `${productIds.length} linked` : undefined}>
          <Products products={products.filter(p => p.brandId === brandKey)} brandKey={brandKey} tipId={render?.tipId}
            selected={productIds} onToggle={id => setProductIds(s => toggle(s, id))} />
        </Panel>

        <Panel title="4. Post text">
          {platforms.length ? <>
            <p className="border-b px-5 py-3 text-muted-foreground">
              Every post opens with the disclosure “{disclosure}”. Edits apply to one platform; product links follow the caption.
            </p>
            {platforms.map(post => (
              <Editor key={post.key} post={post} count={posts.filter(p => p.key === post.key).length} edited={!!edits[post.key]}
                onChange={change => edit(post.key, change)} onReset={() => setEdits(({ [post.key]: _, ...rest }) => rest)} />
            ))}
          </> : <p className={note}>Choose channels to write their text.</p>}
        </Panel>

        <Panel title="5. When">
          <When type={type} when={when} late={late} onType={setType} onWhen={value => { setWhen(value); setLate(false); }} />
        </Panel>
      </div>

      <aside aria-label="Checklist" className="flex flex-col gap-3 rounded-[13px] border px-5 py-4 lg:sticky lg:top-6">
        <h2 className="text-[17px] leading-6 font-[610] tracking-[-0.026em]">Ready to review?</h2>
        {problems.length
          ? <ul className="flex list-disc flex-col gap-1 pl-5 text-muted-foreground">{problems.map(p => <li key={p}>{p}</li>)}</ul>
          : <p className="text-muted-foreground">All set. You'll see every destination before anything is sent.</p>}
        <button type="button" className="btn btn-primary" disabled={!!problems.length} onClick={review}>Review post</button>
      </aside>
    </div>
  );
}

function SourcePicker({ renders, brands, source, onVideo, onUpload, onClear }: {
  renders: Render[]; brands: Brand[]; source: Source | null;
  onVideo: (id: string) => void; onUpload: (source: Source) => void; onClear: () => void;
}) {
  const [tab, setTab] = useState<Source['kind']>(source?.kind ?? (renders.length ? 'video' : 'upload'));
  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  return (
    <div className="flex flex-col gap-4 px-5 pt-5">
      <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
        {(['video', 'upload'] as const).map(kind => (
          <button key={kind} type="button" aria-pressed={tab === kind}
            onClick={() => { setTab(kind); if (source && source.kind !== kind) onClear(); }}
            className={cn('h-8 rounded-md font-medium text-muted-foreground', tab === kind && 'bg-white text-foreground shadow-sm')}>
            {kind === 'video' ? 'Rendered video' : 'Upload MP4'}
          </button>
        ))}
      </div>
      {tab === 'upload' ? <Uploader source={source} onUpload={onUpload} />
        : renders.length ? (
          <label className={label}>
            Render
            <select className="field" value={render?.id ?? ''} onChange={e => onVideo(e.target.value)}>
              <option value="" disabled>Choose a render</option>
              {brands.filter(b => renders.some(r => r.brandId === b.id)).map(b => (
                <optgroup key={b.id} label={b.name}>
                  {renders.filter(r => r.brandId === b.id).map(r => (
                    <option key={r.id} value={r.id}>
                      {r.title}{PAST[r.status] ?? ''}{r.postedTo.length ? ` · on ${r.postedTo.length} channel${r.postedTo.length === 1 ? '' : 's'}` : ''}{r.ready ? '' : ' · needs preview'}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {render && <span className={hint}>{render.tip}</span>}
          </label>
        ) : (
          <p className="text-muted-foreground">
            No finished renders yet. Make one in <Link href="/pipelines/new" className="text-accent">New pipeline</Link> or upload an MP4.
          </p>
        )}
    </div>
  );
}

function Uploader({ source, onUpload }: { source: Source | null; onUpload: (source: Source) => void }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState('');
  async function pick(file: File) {
    setError('');
    setProgress(0);
    try {
      const { id } = await uploadVideo(file, setProgress);
      onUpload({ kind: 'upload', id, name: file.name, url: URL.createObjectURL(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed. Try again.');
    } finally {
      setProgress(null);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <label className={label}>
        MP4 video
        <input type="file" accept="video/mp4,.mp4" disabled={progress !== null} className="field"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void pick(file); }} />
        <span className={hint}>Up to {MAX_UPLOAD_BYTES / 1024 / 1024} MB. Uploaded once and shared by every channel.</span>
      </label>
      {progress !== null && (
        <div className="flex items-center gap-3" aria-live="polite">
          <Progress value={Math.round(progress * 100)} />
          <span className="w-10 shrink-0 text-right font-mono text-xs">{Math.round(progress * 100)}%</span>
        </div>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {source?.kind === 'upload' && progress === null && <p className="text-success">Uploaded {source.name}</p>}
    </div>
  );
}

function Media({ source, render }: { source: Source | null; render?: Render }) {
  const router = useRouter();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const src = source?.kind === 'upload' ? source.url : render?.ready ? render.preview : null;
  const awaiting = !!render && !render.ready && !render.previewError && render.requested;

  function request(id: string) {
    start(async () => {
      const message = await requestPreview(id).catch(() => 'Could not request the preview. Try again.');
      setError(message);
      if (!message) start(() => router.refresh());
    });
  }

  return (
    <div className="flex flex-col items-center gap-3 px-5 py-5">
      {awaiting && <Refresh active />}
      <div className="aspect-[9/16] w-full max-w-[240px] overflow-hidden rounded-[13px] bg-[#0E1013]">
        {src ? <video key={src} src={src} controls playsInline preload="metadata" className="size-full object-contain" />
          : <p aria-live="polite" className="flex size-full flex-col items-center justify-center gap-3 p-5 text-center text-white/70">
              {!source ? 'Choose a video to preview it here.'
                : render?.previewError ? 'The preview upload failed.'
                : awaiting ? <><LoaderCircle size={18} className="animate-spin" aria-hidden />The Mac mini is uploading the preview. This updates on its own.</>
                : 'This render is only on the Mac mini. Upload a preview to watch and post it.'}
            </p>}
      </div>
      {render?.previewError && <p role="alert" className="w-full rounded-lg bg-danger-soft px-3 py-2.5 text-danger">{render.previewError}</p>}
      {render && !render.ready && !awaiting && (
        <button type="button" className="btn" disabled={pending} aria-busy={pending} onClick={() => request(render.id)}>
          {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
          {render.previewError ? 'Try the upload again' : 'Upload preview'}
        </button>
      )}
      {error && <p role="alert" className="text-danger">{error}</p>}
    </div>
  );
}

function Channels({ destinations, brandKey, selected, posted, onToggle, onSelect }: {
  destinations: Destination[]; brandKey: string; selected: string[]; posted: string[];
  onToggle: (id: string) => void; onSelect: (ids: string[]) => void;
}) {
  if (!brandKey) return <p className="border-t px-5 py-5 text-muted-foreground">Choose a brand to see its channels.</p>;
  const shown = destinations.filter(d => (d.brandId ?? NONE) === brandKey);
  // A video goes to each account once; publish() refuses repeats of live deliveries.
  const usable = shown.filter(d => !d.disabled && !posted.includes(d.id)).map(d => d.id);
  const loose = brandKey === NONE ? 0 : destinations.filter(d => !d.brandId).length;
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3 border-t bg-muted/40 px-5 py-2">
        <h3 className="text-xs font-semibold text-muted-foreground uppercase">{brandKey === NONE ? 'Unassigned channels' : 'Brand channels'}</h3>
        {usable.some(id => !selected.includes(id)) && <button type="button" className="text-xs font-medium text-accent" onClick={() => onSelect(usable)}>Select all</button>}
      </div>
      {shown.length ? (
        <ul>
          {shown.map(d => (
            <li key={d.id}>
              <label className={cn('flex cursor-pointer items-center gap-3 border-t px-5 py-2.5 hover:bg-muted/50', !usable.includes(d.id) && 'cursor-not-allowed opacity-60')}>
                <input type="checkbox" checked={selected.includes(d.id)} disabled={!usable.includes(d.id)} onChange={() => onToggle(d.id)} className="size-4 shrink-0 accent-accent" />
                <span className="min-w-0 flex-1"><ChannelCell name={d.name} picture={d.picture} identifier={d.identifier} /></span>
                {posted.includes(d.id) ? <Status tone="success">Already posted</Status>
                  : d.disabled ? <Status tone="neutral">Disabled</Status> : d.reconnect && <Status tone="warning">Reconnect</Status>}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-t px-5 py-3 text-muted-foreground">
          {brandKey === NONE ? 'Every connected channel belongs to a brand.' : 'No channels linked to this brand.'} Manage links on <Link href="/channels" className="text-accent">Channels</Link>.
        </p>
      )}
      {loose > 0 && (
        <p className="border-t px-5 py-3 text-xs text-muted-foreground">
          {loose} unassigned channel{loose === 1 ? ' is' : 's are'} hidden. Choose “No brand” to post there, or link {loose === 1 ? 'it' : 'them'} to this brand on Channels.
        </p>
      )}
    </div>
  );
}

function Products({ products, brandKey, tipId, selected, onToggle }: {
  products: Product[]; brandKey: string; tipId?: string; selected: string[]; onToggle: (id: string) => void;
}) {
  if (!brandKey || brandKey === NONE) return <p className={note}>Products belong to a brand. Choose one to add affiliate links.</p>;
  if (!products.length) return <p className={note}>No products for this brand yet. Add them on <Link href="/products" className="text-accent">Products</Link>.</p>;
  return (
    <ul>
      {products.map(p => (
        <li key={p.id}>
          <label className="flex cursor-pointer items-center gap-3 border-b px-5 py-2.5 last:border-b-0 hover:bg-muted/50">
            <input type="checkbox" checked={selected.includes(p.id)} onChange={() => onToggle(p.id)} className="size-4 shrink-0 accent-accent" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{p.name}</span>
              <a href={p.link} target="_blank" rel="noreferrer" className="block truncate text-xs text-accent">{p.link}</a>
            </span>
            <span className="hidden text-xs text-muted-foreground sm:block">{tipId && p.tipIds.includes(tipId) ? 'In this video' : p.category}</span>
          </label>
        </li>
      ))}
    </ul>
  );
}

function Editor({ post: { key, fields, text }, count, edited, onChange, onReset }: {
  post: Post; count: number; edited: boolean; onChange: (change: Partial<Fields>) => void; onReset: () => void;
}) {
  const rule = RULES[key];
  const over = text.length > rule.caption;
  return (
    <section aria-label={platform(key).name} className="flex flex-col gap-4 border-b px-5 py-5 last:border-b-0">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{platform(key).name} <span className="font-normal text-muted-foreground">· {count} channel{count === 1 ? '' : 's'}</span></h3>
        {edited && <button type="button" className="font-medium text-accent" onClick={onReset}>Reset to defaults</button>}
      </header>
      {(rule.title || key === 'instagram') && (
        <label className={label}>
          Title
          <input className="field" value={fields.title} onChange={e => onChange({ title: e.target.value })} />
          <span className={cn(hint, rule.title && fields.title.trim().length > rule.title && 'text-danger')}>
            {[rule.titleHint, rule.title && `${fields.title.trim().length} / ${rule.title} characters`].filter(Boolean).join(' ')}
          </span>
        </label>
      )}
      <label className={label}>
        {key === 'youtube' ? 'Description' : 'Caption'}
        <textarea rows={5} className="field resize-y" value={fields.body} onChange={e => onChange({ body: e.target.value })} />
        <span className={hint}>Selected product links are added after this text.</span>
      </label>
      <label className={label}>
        Hashtags
        <input className="field" value={fields.hashtags} placeholder="#golf #golftips" onChange={e => onChange({ hashtags: e.target.value })} />
      </label>
      {key === 'youtube' ? (
        <label className={label}>
          Visibility
          <select className="field" value={fields.visibility} onChange={e => onChange({ visibility: e.target.value as Visibility })}>
            {Object.entries(VISIBILITY).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
          </select>
        </label>
      ) : <p><span className="font-medium">Visibility: </span><span className="text-muted-foreground">{rule.visibility}</span></p>}
      <details>
        <summary className="cursor-pointer font-medium text-accent">Preview final text</summary>
        <pre className="mt-2 rounded-lg bg-muted px-3 py-2.5 font-sans whitespace-pre-wrap wrap-anywhere">{text}</pre>
      </details>
      <p className={cn(hint, over && 'text-danger')}>
        {text.length.toLocaleString()} / {rule.caption.toLocaleString()} characters, including the disclosure, links and hashtags
      </p>
    </section>
  );
}

function Zone() {
  return <span suppressHydrationWarning>{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>;
}

const TYPES = [
  ['schedule', 'Schedule', 'Posts at the time you pick.'],
  ['now', 'Publish now', 'Posts as soon as Postiz processes it.'],
  ['draft', 'Save as draft', 'Saved in Postiz without posting. Schedule it later from Publishing.'],
] as const;

function When({ type, when, late, onType, onWhen }: {
  type: PublishInput['type']; when: string; late: boolean; onType: (type: PublishInput['type']) => void; onWhen: (value: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2 px-5 py-5">
      <legend className="sr-only">When to post</legend>
      {TYPES.map(([value, title, text]) => (
        <label key={value} className="flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 has-checked:border-accent has-checked:bg-accent-soft/50">
          <input type="radio" name="type" value={value} checked={type === value} onChange={() => onType(value)} className="mt-0.5 accent-accent" />
          <span><span className="block font-medium">{title}</span><span className="block text-muted-foreground">{text}</span></span>
        </label>
      ))}
      {type !== 'now' && (
        <label className={cn(label, 'mt-2')}>
          {type === 'draft' ? 'Planned time (optional)' : 'Date and time'}
          <input type="datetime-local" className="field" value={when} required={type === 'schedule'} onChange={e => onWhen(e.target.value)} />
          <span className={hint}>Your time zone: <Zone /></span>
        </label>
      )}
      {late && <p role="alert" className="text-danger">Pick a time between 5 minutes and 365 days from now.</p>}
    </fieldset>
  );
}

function Review({ posts, brands, brandKey, title, media, disclosure, type, when, result, sending, onSend, onBack, onRestart }: {
  posts: Post[]; brands: Brand[]; brandKey: string; title: string; media: string | null; disclosure: string; type: PublishInput['type']; when: string;
  result: Result | null; sending: boolean; onSend: () => void; onBack: () => void; onRestart: () => void;
}) {
  const at = when ? new Date(when).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  const n = posts.length;
  const plural = n === 1 ? '' : 's';
  const action = { now: `Publish to ${n} channel${plural}`, schedule: `Schedule ${n} post${plural}`, draft: `Save ${n} draft${plural}` }[type];
  const done = result?.ok;
  return (
    <Panel title="Review before sending" action={`${n} destination${plural}`}>
      {media && (
        <div className="flex justify-center border-b bg-muted/40 px-5 py-4">
          <video src={media} controls playsInline preload="metadata" aria-label={`Video: ${title}`}
            className="aspect-[9/16] w-full max-w-[200px] rounded-[13px] bg-[#0E1013] object-contain" />
        </div>
      )}
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2.5 border-b px-5 py-4">
        <dt className="text-muted-foreground">Video</dt><dd className="truncate">{title}</dd>
        <dt className="text-muted-foreground">Brand</dt><dd>{brands.find(b => b.id === brandKey)?.name ?? 'No brand'}</dd>
        <dt className="text-muted-foreground">When</dt>
        <dd>
          {type === 'now' ? 'Immediately' : type === 'draft' ? (at ? `Draft planned for ${at}` : 'Draft, no planned time') : at}
          {type !== 'now' && at && <span className="text-muted-foreground"> (<Zone />)</span>}
        </dd>
        <dt className="text-muted-foreground">Disclosure</dt><dd>{disclosure}</dd>
      </dl>
      <ul>
        {posts.map(({ channel, key, fields, text }) => (
          <li key={channel.id} className="flex flex-col gap-2 border-b px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ChannelCell name={channel.name} picture={channel.picture} identifier={channel.identifier} />
              <span className="flex flex-wrap gap-1.5">
                {!channel.brandId && <Status tone="neutral">Unassigned</Status>}
                <Status tone={key === 'youtube' && fields.visibility !== 'public' ? 'neutral' : 'accent'}>
                  {key === 'youtube' ? VISIBILITY[fields.visibility] : RULES[key].shown}
                </Status>
              </span>
            </div>
            {RULES[key].title && fields.title.trim() && <p><span className="text-muted-foreground">Title: </span>{fields.title.trim()}</p>}
            <pre className="max-h-56 overflow-y-auto rounded-lg bg-muted px-3 py-2.5 font-sans whitespace-pre-wrap wrap-anywhere">{text}</pre>
          </li>
        ))}
      </ul>
      <footer className="flex flex-col gap-3 px-5 py-4">
        {result && (
          <div role={result.ok ? 'status' : 'alert'} className={cn('rounded-lg px-3 py-2.5', result.ok ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger')}>
            <p className="font-medium">{result.ok ? 'Sent to Postiz' : 'Not everything went through'}</p>
            <p className="whitespace-pre-line">{result.message}</p>
            {!result.ok && <p className="mt-1 text-foreground/80">Trying again re-sends only what Postiz rejected; nothing posts twice. To change the post or add channels, create another post.</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {done ? <>
            <Link href="/publishing" className="btn btn-primary">Open Publishing</Link>
            <button type="button" className="btn" onClick={onRestart}>Create another post</button>
          </> : <>
            <button type="button" className="btn btn-primary" disabled={sending} aria-busy={sending} onClick={onSend}>
              {sending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
              {sending ? 'Sending…' : result ? `Try again: ${action.toLowerCase()}` : action}
            </button>
            {/* After an attempt the request is fixed: edits would be ignored by the replay. */}
            {result ? <button type="button" className="btn" disabled={sending} onClick={onRestart}>Create another post</button>
              : <button type="button" className="btn" disabled={sending} onClick={onBack}>Back to editing</button>}
          </>}
        </div>
      </footer>
    </Panel>
  );
}
