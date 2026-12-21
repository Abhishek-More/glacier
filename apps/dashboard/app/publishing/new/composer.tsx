'use client';

import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, LoaderCircle, LockKeyhole, Pencil, Plus, Send, Tag, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { PlatformIcon } from '../../../components/platform-icon';
import { platform } from '../../../lib/format';
import { cn } from '../../../lib/utils';
import { lockStudio } from '../../pipelines/new/actions';
import { publish, type Result } from './actions';
import { account, ChannelPicker } from './channel-picker';
import type { Brand, Destination, Product, PublishInput, Render, Visibility } from './types';
import { Library, Media, type Source } from './video';

type Props = {
  brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[];
  preselect: string | null; logo: React.ReactNode; lockable: boolean;
};
type Fields = { title: string; body: string; hashtags: string; visibility: Visibility };
type Mode = PublishInput['type'];
type Post = { channel: Destination; key: string; fields: Fields; caption: string; text: string };
const NONE = 'none';
const SHARED = 'shared';
const VISIBILITY: Record<Visibility, string> = { public: 'Public', unlisted: 'Unlisted', private: 'Private' };
const MODES = [
  ['schedule', 'Schedule', CalendarDays], ['now', 'Publish now', Send], ['draft', 'Save as draft', Bookmark],
] as const;
const label = 'flex min-w-0 flex-col gap-2 font-[570]';
const hint = 'text-sm font-normal text-muted-foreground';
const primary = 'btn btn-primary min-h-11 px-[18px] text-[15px]';
const link = 'inline-flex cursor-pointer items-center gap-2 font-medium text-accent hover:underline';
const normalizeTags = (raw: string) => raw.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ');

export function Composer(props: Props) {
  const [round, setRound] = useState(0);
  const router = useRouter();
  return <Form key={round} {...props} preselect={round ? null : props.preselect} restart={() => {
    setRound(r => r + 1);
    router.refresh();
    window.scrollTo(0, 0);
  }} />;
}

function Form({ brands, destinations, products, renders, preselect, logo, lockable, restart }: Props & { restart: () => void }) {
  const initial = preselect ? renders.find(r => r.id === preselect) : renders.find(r => r.ready && !r.unsettled) ?? renders[0];
  const [source, setSource] = useState<Source | null>(initial ? { kind: 'video', id: initial.id } : null);
  const [uploading, setUploading] = useState(false);
  const [brandKey, setBrandKey] = useState(initial?.brandId ?? '');
  const [selected, setSelected] = useState<string[]>([]);
  const [productIds, setProductIds] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, Partial<Fields>>>({});
  const [tab, setTab] = useState(SHARED);
  const [step, setStep] = useState(0);
  const [mode, setMode] = useState<Mode>('schedule');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [utc, setUtc] = useState(false);
  const [timingError, setTimingError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [sending, startSending] = useTransition();
  const busy = useRef(false);
  const submitted = useRef<PublishInput | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const objectUrl = source?.kind === 'upload' ? source.url : '';
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);

  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  const title = source?.kind === 'upload' ? source.name : render?.title;
  const videoProblem = !source ? preselect ? 'That video is not available for manual publishing. Choose another video.' : 'Choose a video or upload an MP4.'
    : source.kind === 'video' && !render ? 'This video is no longer available.'
    : render?.unsettled ? 'This video has unconfirmed posts. Check Publishing first.'
    : render && !render.ready ? 'Upload the preview to continue.' : '';
  const brand = brands.find(b => b.id === brandKey);
  const channels = destinations.filter(d => (d.brandId ?? NONE) === brandKey);
  const chosen = channels.filter(d => selected.includes(d.id) && !d.disabled && !render?.postedTo.includes(d.id));
  const linked = products.filter(p => p.brandId === brandKey && productIds.includes(p.id));
  const links = [linked.some(p => p.affiliate) && brand?.disclosure.trim(), ...linked.map(p => `${p.name}: ${p.link}`)].filter(Boolean).join('\n');
  const shared: Fields = {
    title: render?.title ?? '',
    body: [render?.caption.trim(), brand?.defaultCaption.trim()].filter(Boolean).join('\n\n'),
    hashtags: brand?.hashtags.trim() ?? '', visibility: 'public', ...edits[SHARED],
  };
  const posts: Post[] = chosen.map(channel => {
    const key = platform(channel.identifier).key;
    // Instagram has no video title. Only a custom opening line belongs in its caption.
    const fields = { ...shared, title: key === 'instagram' ? '' : shared.title, ...edits[key] };
    const caption = [key === 'instagram' && fields.title.trim(), fields.body.trim(), links].filter(Boolean).join('\n\n');
    return { channel, key, fields, caption, text: [caption, normalizeTags(fields.hashtags)].filter(Boolean).join('\n\n') };
  });
  const platforms = [...new Map(posts.map(p => [p.key, p])).values()];
  const problems: string[] = [];
  if (!brandKey) problems.push('Choose a brand.');
  else if (!posts.length) problems.push('Choose at least one channel.');
  for (const { key, fields, caption, text } of platforms) {
    const name = platform(key).name;
    if (key === 'youtube' && !fields.title.trim()) problems.push('Add a YouTube title.');
    if (fields.title.trim().length > 100) problems.push(`Shorten the ${name} title to 100 characters.`);
    if (normalizeTags(fields.hashtags).length > 1000) problems.push(`Shorten ${name} hashtags to 1,000 characters.`);
    if (caption.length > 5000) problems.push(`Shorten the ${name} caption and links to 5,000 characters.`);
    else if (text.length > limit(key)) problems.push(`Shorten ${name} text by ${text.length - limit(key)} characters.`);
  }
  const scheduled = mode !== 'now' && date && time ? new Date(`${date}T${time}${utc ? 'Z' : ''}`) : null;
  const zone = step === 2 ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
  const n = posts.length;
  const plural = n === 1 ? '' : 's';
  const action = { schedule: `Schedule ${n} post${plural}`, now: `Publish to ${n} channel${plural}`, draft: `Save ${n} draft${plural}` }[mode];
  const done = result?.ok;
  const receipt = { schedule: `${n} post${plural} scheduled`, now: `Publishing ${n} post${plural}`, draft: `${n} draft${plural} saved` }[mode];
  const locked = sending || !!result;

  function go(next: number) {
    setStep(next);
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function changeBrand(id: string) {
    setBrandKey(id);
    setSelected([]);
    setProductIds([]);
    setTab(SHARED);
    setEdits({});
  }
  function pick(next: Source) {
    if (next.id === source?.id) return;
    setSource(next);
    changeBrand(next.kind === 'video' ? renders.find(r => r.id === next.id)!.brandId : brands.length === 1 ? brands[0].id : '');
  }
  function send() {
    if (busy.current || !source || problems.length || videoProblem) return;
    if (!submitted.current) {
      if (mode !== 'now' && (mode === 'schedule' || date || time)) {
        if (!scheduled) return setTimingError('Choose both a date and a time.');
        const lead = scheduled.getTime() - Date.now();
        if (!Number.isFinite(lead) || lead < 300_000 || lead > 365 * 86_400_000) return setTimingError('Pick a time between 5 minutes and 365 days from now.');
        if (!utc && scheduled.getHours() !== Number(time.slice(0, 2))) return setTimingError('That time does not exist in your time zone. Choose another time.');
      }
      // A retry must repeat the same request, even if the first response was lost.
      submitted.current = {
        requestId: crypto.randomUUID(), type: mode, date: (scheduled ?? new Date()).toISOString(),
        source: source.kind === 'video' ? { videoId: source.id } : { uploadId: source.id },
        brandId: brandKey === NONE ? null : brandKey,
        destinations: posts.map(({ channel, key, fields, caption }) => ({
          id: channel.id, title: fields.title.trim(), caption, hashtags: normalizeTags(fields.hashtags),
          visibility: key === 'youtube' ? fields.visibility : 'public',
        })),
      };
    }
    const input = submitted.current;
    busy.current = true;
    startSending(async () => {
      try {
        const outcome = await publish(input);
        setResult(outcome);
        if (outcome.ok) window.scrollTo(0, 0);
      } catch {
        setResult({ ok: false, message: "We couldn't confirm what happened. Check Publishing before sending again." });
      } finally {
        busy.current = false;
      }
    });
  }

  const active = platforms.find(p => p.key === tab);
  const current = active?.key ?? SHARED;
  const fields = active?.fields ?? shared;
  const issue = step === 0 ? videoProblem : videoProblem || problems.join(' ');
  return <div className="min-h-dvh text-[15px] leading-[21px] tracking-[-0.01em]">
    <header className="flex h-16 items-center justify-between gap-3 border-b bg-white px-4 lg:sticky lg:top-0 lg:z-40 lg:h-[76px] lg:px-[42px]">
      <Link className="hidden w-[200px] sm:block" href="/">{logo}</Link>
      <ol aria-label="New post" className="flex items-center gap-2 sm:gap-4">
        {['Video', 'Compose', 'Review'].map((text, i) => <li key={text} aria-current={!done && step === i ? 'step' : undefined} className="flex items-center gap-2">
          {i > 0 && <span className={cn('mr-2 hidden h-px w-12 bg-border lg:block', step >= i && 'bg-accent')} />}
          <span className={cn('grid size-[26px] place-items-center rounded-full bg-muted text-[13px] font-semibold text-muted-foreground', step >= i && 'bg-accent text-white')}>{step > i || done ? <Check size={16} /> : i + 1}</span>
          <span className={cn('text-sm font-medium text-muted-foreground sm:text-[15px]', step !== i && 'sr-only md:not-sr-only', step === i && 'font-semibold text-foreground')}>{text}</span>
        </li>)}
      </ol>
      <div className="flex items-center justify-end gap-4 text-sm font-medium text-muted-foreground sm:w-[200px]">
        {lockable && <form action={lockStudio}><button disabled={sending} className="flex cursor-pointer items-center gap-1.5 py-2 hover:text-foreground" aria-label="Lock dashboard"><LockKeyhole size={16} /><span className="hidden lg:inline">Lock</span></button></form>}
        <Link href="/publishing" className="flex items-center gap-2 py-2 hover:text-foreground" aria-label="Close"><span className="hidden sm:inline">Close</span><X size={19} /></Link>
      </div>
    </header>
    <main className="grid lg:grid-cols-[min(38.33%,552px)_minmax(0,1fr)]">
      <Media key={source?.id} source={source} render={render} />
      <div className="mx-auto flex min-w-0 w-full max-w-[744px] flex-col px-5 sm:px-8 lg:min-h-[calc(100dvh-76px)]">
        <div className={cn('flex flex-1 flex-col gap-[22px] py-6 lg:pt-[46px]', done && 'gap-8 lg:pt-[110px]')}>
          {done && <span className="grid size-[54px] place-items-center rounded-full bg-success-soft text-success"><Check size={30} /></span>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 tabIndex={-1} ref={heading} className="text-[27px] leading-10 font-[650] tracking-[-0.04em] outline-none sm:text-[32px]">{done ? receipt : ['Choose a video', 'Compose post', 'Review and schedule'][step]}</h1>
            {step === 1 && <select aria-label="Brand" className="field w-auto max-w-full font-medium" value={brandKey} onChange={e => changeBrand(e.target.value)}>
              <option value="" disabled>Choose a brand</option>
              {brands.filter(b => !render || b.id === render.brandId).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
              <option value={NONE}>No brand (unmatched)</option>
            </select>}
          </div>
          {step === 0 && <>
            <p className="-mt-4 text-base text-muted-foreground">Pick a render from your library or upload a finished MP4.</p>
            <Library brands={brands} renders={renders} source={source} onPick={pick} uploading={uploading} onUploading={setUploading} />
          </>}
          {step === 1 && <>
            {brandKey && <ChannelPicker channels={channels} selected={chosen} posted={render?.postedTo ?? []} onChange={setSelected} />}
            <div role="group" aria-label="Post text" className="flex flex-wrap gap-x-5 border-b sm:gap-x-7">
              {[SHARED, ...platforms.map(p => p.key)].map(key => <button key={key} aria-pressed={current === key} onClick={() => setTab(key)}
                className={cn('flex h-11 cursor-pointer items-center gap-1.5 border-b-2 border-transparent text-sm font-medium text-muted-foreground sm:text-[15px]', current === key && 'border-accent font-semibold text-accent')}>
                {key === SHARED ? 'Shared copy' : <><PlatformIcon identifier={key} size={18} />{platform(key).name}{edits[key] && <span className="size-1.5 rounded-full bg-accent" title="Customized" />}</>}
              </button>)}
            </div>
            <Editor fields={fields} active={active} platforms={platforms} customized={!!edits[current]}
              onChange={change => setEdits(all => ({ ...all, [current]: { ...all[current], ...change } }))}
              reset={() => setEdits(({ [current]: _, ...rest }) => rest)} />
            {brand && <Products key={brand.id} products={products.filter(p => p.brandId === brand.id)} tipId={render?.tipId} selected={productIds}
              onToggle={id => setProductIds(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])} />}
          </>}
          {step === 2 && !done && <>
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5" onChange={() => setTimingError('')}>
              <legend className="sr-only">When to post</legend>
              <div className="grid grid-cols-3 rounded-xl bg-muted p-1">
                {MODES.map(([id, text, Icon]) => <button key={id} aria-pressed={mode === id} onClick={() => { setMode(id); setTimingError(''); }}
                  className={cn('flex min-h-10 cursor-pointer items-center justify-center gap-2 rounded-lg text-[13px] font-medium text-muted-foreground sm:text-[15px]', mode === id && 'bg-white font-semibold text-accent shadow-sm')}>
                  <Icon size={18} className="hidden sm:block" />{text}
                </button>)}
              </div>
              {mode === 'now' ? <p className={hint}>Posts go out as soon as Postiz processes them.</p> : <>
                {mode === 'draft' && <p className={hint}>Planned time is optional. Drafts won’t publish until you approve them.</p>}
                <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-[1fr_0.8fr_1.2fr]">
                  <label className={label}>Date<input type="date" className="field h-11 min-w-0" value={date} onChange={e => setDate(e.target.value)} /></label>
                  <label className={label}>Time<input type="time" className="field h-11 min-w-0" value={time} onChange={e => setTime(e.target.value)} /></label>
                  <label className={cn(label, 'col-span-2 sm:col-span-1')}>Time zone<select className="field h-11" value={utc ? 'utc' : 'local'} onChange={e => setUtc(e.target.value === 'utc')}>
                    <option value="local">{zone.replaceAll('_', ' ')}</option>{zone !== 'UTC' && <option value="utc">UTC</option>}
                  </select></label>
                </div>
              </>}
            </fieldset>
            <div className="flex items-center justify-between gap-2 border-t pt-5">
              <h2 className="text-xl font-semibold tracking-tight">{n} post{plural} {brand && `for ${brand.name}`}</h2>
              {!locked && <button className={cn(link, 'shrink-0 text-sm')} onClick={() => go(1)}><Pencil size={16} />Edit posts</button>}
            </div>
          </>}
          {done && <>
            <p role="status" className="-mt-6 text-base text-muted-foreground">{result.message}</p>
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-5">
              <div className="min-w-0"><h2 className="truncate text-lg font-semibold">{title}</h2><p className={hint}>{brand?.name ?? 'No brand'}</p></div>
              {scheduled && <time className="font-medium" dateTime={scheduled.toISOString()}>{scheduled.toLocaleString('en-US', { timeZone: utc ? 'UTC' : zone, dateStyle: 'medium', timeStyle: 'short' })} · {utc ? 'UTC' : zone}</time>}
            </div>
          </>}
          {step === 2 && <ul className="-mt-5 divide-y">
            {posts.map(({ channel, key, fields, text }) => <li key={channel.id} className="flex flex-col gap-2.5 py-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <PlatformIcon identifier={key} size={26} /><span className="w-[90px] text-base font-semibold">{platform(key).name}</span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground" title={channel.name}>{account(channel)}</span>
                <span className={done ? 'font-medium text-success' : hint}>{done ? { schedule: 'Scheduled', draft: 'Draft', now: 'Publishing' }[mode] : VISIBILITY[fields.visibility]}</span>
              </div>
              {!done && <div className="space-y-2 leading-[23px] wrap-anywhere sm:pl-[38px]">
                {key !== 'instagram' && fields.title.trim() && <p className="font-semibold">{fields.title.trim()}</p>}
                <p className="whitespace-pre-wrap">{text}</p>
              </div>}
            </li>)}
          </ul>}
          {done && <div className="flex flex-wrap gap-3">
            <Link className={primary} href={scheduled ? `/publishing?month=${scheduled.toISOString().slice(0, 7)}` : '/publishing'}>View calendar <ArrowRight size={18} /></Link>
            <button className="btn" onClick={restart}>Create another post</button>
          </div>}
          {result && !done && <div role="alert" className="rounded-lg bg-danger-soft p-4 text-danger">
            <p className="whitespace-pre-line wrap-anywhere">{result.message}</p>
            <p className="mt-2 text-foreground">Retry keeps this request intact. Check <Link className="underline" href="/publishing">Publishing</Link> before creating another post.</p>
          </div>}
        </div>
        {!done && <footer className="sticky bottom-0 z-20 border-t bg-white py-4 sm:py-[26px]">
          {issue && <p role="status" className="mb-3 text-sm text-muted-foreground">{issue}</p>}
          {step === 2 && timingError && <p role="alert" className="mb-3 text-sm text-danger">{timingError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {step === 0 ? <Link href="/publishing" className="font-medium text-muted-foreground">Cancel</Link>
              : result ? <button className={link} disabled={sending} onClick={restart}>Create another post</button>
              : <button className="flex cursor-pointer items-center gap-2 font-medium text-muted-foreground" disabled={sending} onClick={() => go(step - 1)}><ArrowLeft size={18} />Back</button>}
            {step < 2 ? <button className={primary} disabled={!!issue || uploading} onClick={() => go(step + 1)}>{step === 0 ? 'Continue' : 'Review post'} <ArrowRight size={18} /></button>
              : <button className={primary} aria-busy={sending} disabled={!!issue || sending} onClick={send}>
                  {sending ? <><LoaderCircle size={17} className="animate-spin" />Sending…</> : <>{result ? `Retry: ${action.toLowerCase()}` : action}{mode === 'schedule' && <CalendarDays size={18} />}</>}
                </button>}
          </div>
        </footer>}
      </div>
    </main>
  </div>;
}

function limit(key: string) {
  return key === 'instagram' ? 2200 : key === 'facebook' ? 63_206 : 5000;
}

function Editor({ fields, active, platforms, customized, onChange, reset }: {
  fields: Fields; active?: Post; platforms: Post[]; customized: boolean; onChange: (change: Partial<Fields>) => void; reset: () => void;
}) {
  const targets = active ? [active] : platforms;
  const titled = targets.filter(p => p.key !== 'instagram').map(p => platform(p.key).name);
  const key = active?.key;
  const count = targets.reduce<Post | undefined>((worst, p) =>
    !worst || p.text.length / limit(p.key) > worst.text.length / limit(worst.key) ? p : worst, undefined);
  return <>
    {(active || titled.length > 0 || !targets.length) && <label className={label}>
      <span className="flex flex-wrap items-center justify-between gap-1">{key === 'instagram' ? 'Opening line (optional)' : 'Title'}
        <span className={hint}>{!active && titled.length > 0 && `${titled.join(' and ')} · `}{fields.title.trim().length} / 100</span>
      </span>
      <input className="field h-11 font-normal lg:text-base" value={fields.title} onChange={e => onChange({ title: e.target.value })} />
    </label>}
    <div className="flex flex-col gap-2">
      <label htmlFor="caption" className="flex flex-wrap justify-between gap-1 font-[570]">{key === 'youtube' ? 'Description' : 'Caption'}
        <span className={hint}>{targets.map(p => platform(p.key).name).join(', ')}</span>
      </label>
      <div className="flex flex-col rounded-[9px] border p-4 focus-within:border-accent focus-within:ring-2 focus-within:ring-accent-soft">
        <textarea id="caption" rows={4} className="resize-y text-base leading-6 outline-none focus-visible:outline-none" placeholder="Write a caption…" value={fields.body} onChange={e => onChange({ body: e.target.value })} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-1.5 text-accent"><Plus size={16} /><input aria-label="Hashtags" className="min-w-0 flex-1 py-1 text-base placeholder:text-accent focus-visible:outline-none" placeholder="Add hashtags" value={fields.hashtags} onChange={e => onChange({ hashtags: e.target.value })} /></label>
          {count && <span className={cn(hint, count.text.length > limit(count.key) && 'text-danger')}>{count.text.length.toLocaleString()} / {limit(count.key).toLocaleString()}</span>}
        </div>
      </div>
    </div>
    {(key === 'youtube' || customized) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {key === 'youtube' && <label className="flex items-center gap-2 font-medium">Visibility
        <select className="field w-auto" value={fields.visibility} onChange={e => onChange({ visibility: e.target.value as Visibility })}>
          {Object.entries(VISIBILITY).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>}
      {customized && <button className={link} onClick={reset}>{active ? 'Use shared copy' : 'Reset to defaults'}</button>}
    </div>}
  </>;
}

function Products({ products, tipId, selected, onToggle }: {
  products: Product[]; tipId?: string; selected: string[]; onToggle: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return <section className="border-t pt-5">
    <div className="flex items-center gap-3">
      <Tag size={21} className="hidden text-muted-foreground sm:block" />
      <div className="flex-1"><h2 className="font-[570]">Product links</h2><p className={hint}>Affiliate links include your brand disclosure.</p></div>
      {products.length ? <button className="btn" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Done' : selected.length ? `${selected.length} linked` : <>Add products <Plus size={16} /></>}</button>
        : <Link className="btn" href="/products" target="_blank">Add products <Plus size={16} /></Link>}
    </div>
    {open && <ul className="mt-3 max-h-60 divide-y overflow-y-auto">
      {products.map(p => <li key={p.id} className="flex items-center gap-3 py-3">
        <input id={p.id} type="checkbox" className="size-4 shrink-0 accent-accent" checked={selected.includes(p.id)} onChange={() => onToggle(p.id)} />
        <div className="min-w-0 flex-1"><label htmlFor={p.id} className="block cursor-pointer truncate font-medium">{p.name}</label>
          <a className="block truncate text-sm text-accent" href={p.link} target="_blank" rel="noreferrer">{p.link}</a></div>
        <span className={hint}>{tipId && p.tipIds.includes(tipId) ? 'In this video' : p.category}</span>
      </li>)}
    </ul>}
  </section>;
}
