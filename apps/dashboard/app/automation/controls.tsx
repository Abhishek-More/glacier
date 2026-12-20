'use client';

import { Check, ChevronDown, ChevronRight, Layers, Pause, Play, Plus, RadioTower, SlidersHorizontal, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useRef, useState, useTransition } from 'react';
import type { Brand } from '../../lib/automation';
import { platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { Unlock } from '../pipelines/new/studio';
import { holdAgain, saveAutomation, setPaused, type Result } from './actions';

type Account = {
  id: string; identifier: string; name: string; profile?: string; brandId: string; automated: boolean; issue: string;
};
type Selection = { account?: Account; brand?: Brand };

export function BrandFilter({ brands, selected }: { brands: Pick<Brand, 'id' | 'name'>[]; selected: string }) {
  const router = useRouter();
  return <label className="flex min-w-0 items-center gap-2 font-[540] tracking-[-0.01em]">
    <Layers size={17} className="shrink-0 text-muted-foreground" aria-hidden />
    <select aria-label="Filter by brand" className="min-w-0 cursor-pointer appearance-none py-2 [field-sizing:content]" value={selected}
      onChange={e => router.push(e.target.value ? `/automation?brand=${e.target.value}` : '/automation')}>
      <option value="">All brands</option>
      {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
    </select>
    <ChevronDown size={15} aria-hidden />
  </label>;
}

export function HoldButton({ niche }: { niche?: string }) {
  const [result, run, pending] = useActionState(holdAgain, null);
  return <form action={run} className="flex flex-col items-start gap-2">
    {niche && <input type="hidden" name="niche" value={niche} />}
    <button disabled={pending} className="btn">Move queued posts to drafts</button>
    {result && <p role="status">{result.text}</p>}
  </form>;
}

function Identity({ account }: { account: Account }) {
  const { key, name } = platform(account.identifier);
  const detail = account.profile ? `@${account.profile.replace(/^@/, '')}` : account.name;
  return <span className="flex min-w-0 items-center gap-2.5 pr-2 md:gap-3.5">
    <svg width="24" height="24" viewBox="0 0 24 24" className="shrink-0" aria-hidden>
      {key === 'youtube' ? <><rect x="1" y="5" width="22" height="14" rx="4" fill="#E52323" /><path d="M10 9v6l5-3Z" fill="white" /></>
        : key === 'facebook' ? <><circle cx="12" cy="12" r="10.5" fill="#2366D9" /><path d="M13.6 23v-9h3l.5-3.5h-3.5V9c0-1.5.5-1.8 2-1.8h1.5V4.3c-5.5-.9-7.4.8-7.4 4.4v1.8H7V14h2.7v9Z" fill="white" /></>
        : key === 'instagram' ? <>
          <rect x="2" y="2" width="20" height="20" rx="6" fill="#CE3772" />
          <rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="white" strokeWidth="1.5" />
          <circle cx="12" cy="12" r="3.2" fill="none" stroke="white" strokeWidth="1.5" /><circle cx="16" cy="8" r="1" fill="white" />
        </> : <RadioTower size={22} />}
    </svg>
    <span className="flex min-w-0 flex-col gap-px">
      <span className="truncate text-[15px] leading-[21px] font-[570] tracking-[-0.02em]">{name}</span>
      <span className="truncate text-[13px] leading-[18px] text-muted-foreground" title={detail}>{detail}</span>
    </span>
  </span>;
}

const columns = 'grid items-center px-4 md:grid-cols-[29fr_20.5fr_22fr_26.5fr_21px] md:px-5';

export function AutomationList({ rows, brands, scope, access, paused }: {
  rows: Account[]; brands: Brand[]; scope?: string; access: 'open' | 'locked' | 'disabled'; paused: boolean;
}) {
  const [selected, select] = useState<Selection | null>(null);
  const [feedback, setFeedback] = useState<Result>(null);
  const [pauseResult, pause, pending] = useActionState(setPaused, null);
  const byId = new Map(brands.map(b => [b.id, b]));
  const current = scope && byId.get(scope);
  const visible = scope ? rows.filter(a => a.brandId === scope) : rows;
  return <>
    <div className="flex min-h-[46px] flex-wrap items-center justify-between gap-2">
      <h1 className="text-[27px] leading-[38px] font-[650] tracking-[-0.045em] lg:text-[30px] lg:leading-[42px]">Automation</h1>
      <div className="flex flex-wrap gap-2">
        {current && access !== 'disabled' && <button className="btn" onClick={() => select({ brand: current })}>Edit brand</button>}
        {access === 'open' && <form action={pause}>
          <input type="hidden" name="paused" value={String(!paused)} />
          <button disabled={pending} aria-busy={pending} className={cn('btn', paused && 'btn-primary')} title="Only affects automated posts">
            {paused ? <Play size={16} /> : <Pause size={16} />} {paused ? 'Resume all' : 'Pause all'}
          </button>
        </form>}
      </div>
    </div>
    {pauseResult && <p role="status" className={pauseResult.ok ? 'text-muted-foreground' : 'text-danger'}>{pauseResult.text}</p>}
    {feedback && <p role="status" className={feedback.ok ? 'sr-only' : 'text-danger'}>{feedback.text}</p>}
    <div className="overflow-hidden rounded-[13px] border bg-white lg:mt-1">
      <div aria-hidden className={cn(columns, 'hidden h-[42px] bg-sidebar text-[13px] font-[520] text-[#535b68] md:grid')}>
        <span>Channel</span><span>Brand</span><span>Publishing mode</span><span>Daily schedule (UTC)</span>
      </div>
      {!visible.length && <p className="px-5 py-12 text-center text-muted-foreground">
        {scope ? 'No channels assigned to this brand.' : 'No channels available.'} <Link href="/channels" className="font-medium text-accent">Manage channels</Link>
      </p>}
      <ul>{visible.map(account => {
        const brand = byId.get(account.brandId);
        const enabled = account.automated && brand && !account.issue;
        const stopped = paused || brand?.status === 'paused';
        const mode = account.issue || (!enabled ? 'Manual only' : stopped ? 'Paused' : !brand.times.length ? 'No schedule'
          : brand.approval_required ? 'Approval required' : 'Automatic');
        const times = enabled && brand.times.length ? brand.times : null;
        return <li key={account.id} className="border-t border-[#eaedf1] first:max-md:border-0">
          <button disabled={access === 'disabled'} aria-haspopup="dialog" onClick={() => select({ account, brand })}
            className={cn(columns, 'min-h-[73px] w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px] gap-y-2 py-3 text-left tracking-[-0.01em] focus-visible:-outline-offset-2 enabled:cursor-pointer enabled:hover:bg-[#f0f5ff]',
              selected?.account?.id === account.id && 'bg-[#f0f5ff]')}>
            <Identity account={account} />
            <span className="truncate pr-3 font-[480] max-md:col-start-1 max-md:row-start-2 max-md:pl-[34px] max-md:text-[13px]">{brand?.name || 'Unassigned'}</span>
            <span className={cn('flex items-center gap-2 font-[480] max-md:justify-end max-md:text-[13px]', !enabled && 'text-muted-foreground', account.issue && 'text-warning')}>
              <span className={cn('size-[7px] shrink-0 rounded-full', account.issue ? 'bg-warning' : !times || stopped ? 'bg-[#9aa1ac]' : brand?.approval_required ? 'bg-accent' : 'bg-success')} />{mode}
            </span>
            <span className="flex flex-wrap gap-x-3 tabular-nums max-md:col-start-2 max-md:row-start-2 max-md:justify-end max-md:gap-x-1.5 max-md:text-xs">
              {times ? <>{times.map(time => <span key={time}>{time}</span>)}<span className="md:sr-only">UTC</span></> : <span className="text-muted-foreground">Not scheduled</span>}
            </span>
            {access !== 'disabled' && <ChevronRight aria-hidden size={17} className="justify-self-end text-[#78818e] max-md:col-start-3 max-md:row-span-2 max-md:row-start-1" />}
          </button>
        </li>;
      })}</ul>
    </div>
    {selected && <Editor selected={selected} brands={brands} unlocked={access === 'open'} close={result => {
      select(null);
      setFeedback(result);
    }} />}
  </>;
}

function Editor({ selected, brands, unlocked, close }: {
  selected: Selection; brands: Brand[]; unlocked: boolean; close: (result: Result) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { account, brand: original } = selected;
  const [brand, setBrand] = useState(original);
  const [enabled, setEnabled] = useState(!!account?.automated);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const moving = original && brand && original.id !== brand.id;
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} aria-labelledby="automation-title" onCancel={event => pending && event.preventDefault()}
    onClose={() => close(null)} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(528px,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-2xl bg-white p-0 text-foreground shadow-[0_16px_54px_#0b152c2b,0_3px_10px_#0b152c12] backdrop:bg-[rgba(15,23,38,0.34)]">
    <div className="flex items-center justify-between px-5 pt-5 sm:px-6">
      <h2 id="automation-title" className="text-[21px] leading-7 font-[620] tracking-[-0.035em]">
        {!unlocked ? 'Unlock automation' : account ? 'Edit automation' : 'Edit brand'}
      </h2>
      <button aria-label="Close" disabled={pending} onClick={() => dialog.current?.close()} className="-mr-2 grid size-9 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X size={20} /></button>
    </div>
    {!unlocked ? <Unlock /> : <form onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      setError('');
      start(async () => {
        try {
          const result = await saveAutomation(form);
          if (result && !result.ok) return setError(result.text);
          close(result);
        } catch {
          setError('Save could not be confirmed. Check the channel before trying again.');
        }
      });
    }}>
      <fieldset disabled={pending} className="min-w-0">
        {account && <div className="flex flex-col gap-5 px-5 py-[21px] sm:px-6">
          <input type="hidden" name="id" value={account.id} />
          <input type="hidden" name="current" value={account.brandId} />
          <div className="flex items-center justify-between gap-2">
            <Identity account={account} />
            <label className="flex shrink-0 cursor-pointer items-center gap-2.5 font-medium has-disabled:cursor-default has-disabled:opacity-60">
              {enabled ? 'Enabled' : 'Disabled'}
              <input name="automated" type="checkbox" role="switch" aria-label="Enable channel automation" checked={enabled}
                disabled={!brand || (!!account.issue && !enabled)} onChange={e => setEnabled(e.target.checked)}
                className="h-[22px] w-[38px] cursor-pointer appearance-none rounded-full bg-[#a6adba] p-[3px] transition-colors after:block after:size-4 after:rounded-full after:bg-white after:transition-transform checked:bg-accent checked:after:translate-x-4" />
            </label>
          </div>
          <label className="flex items-center justify-between gap-3 font-[540]">Brand
            <select className="field w-[min(204px,70%)] font-normal" value={brand?.id ?? ''} required
              onChange={e => {
                const next = brands.find(b => b.id === e.target.value);
                setBrand(next);
                setEnabled(next?.id === account.brandId && account.automated);
                setError('');
              }}>
              <option disabled value="">Choose a brand</option>
              {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          {moving && <label className="flex items-start gap-2 text-warning">
            <input type="checkbox" name="move" required className="mt-1" />Move this channel from {original.name} to {brand.name}.
          </label>}
          {!!account.issue && <p className="text-warning">{account.issue}. Check this account in <Link href="/channels" className="underline">Channels</Link>.</p>}
        </div>}
        {brand && <SharedSettings key={brand.id} brand={brand} account={account} enabled={enabled} />}
        {error && <p role="alert" className="px-6 pb-4 text-danger">{error}</p>}
        <div className="sticky bottom-0 flex justify-end gap-2.5 border-t bg-white px-5 py-[17px] sm:px-6">
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
          <button className="btn btn-primary" disabled={!brand || pending} aria-busy={pending}>{pending ? 'Saving…' : 'Save changes'}</button>
        </div>
      </fieldset>
    </form>}
  </dialog>;
}

const label = 'flex flex-col gap-1.5 font-medium';
const summary = 'flex cursor-pointer list-none items-center gap-2.5 font-[530] [&::-webkit-details-marker]:hidden';

function SharedSettings({ brand, account, enabled }: { brand: Brand; account?: Account; enabled: boolean }) {
  const [times, setTimes] = useState(brand.times);
  const [editing, setEditing] = useState<number | null>(null);
  const [approval, setApproval] = useState(brand.approval_required);
  const destinations = brand.channels.filter(c => c.automated && c.id !== account?.id).map(c => platform(c.platform).name);
  if (account && enabled) destinations.unshift(platform(account.identifier).name);
  const scope = new Intl.ListFormat('en').format([...new Set(destinations)]);
  return <div className="flex flex-col gap-[21px] border-t px-5 py-[22px] sm:px-6">
    <input type="hidden" name="niche" value={brand.id} />
    <input type="hidden" name="version" value={brand.version} />
    <div>
      <details className="group">
        <summary className={cn(summary, 'text-base leading-[22px] font-[610] tracking-[-0.023em]')}>
          Brand settings <ChevronDown size={15} className="text-muted-foreground group-open:rotate-180" />
        </summary>
        <div className="mt-3 mb-4 grid gap-3 sm:grid-cols-2">
          <label className={label}>Brand name
            <input name="brand_name" className="field font-normal" defaultValue={brand.brand_name} maxLength={80} placeholder={brand.niche} />
          </label>
          <label className={label}>Generation
            <select name="status" className="field font-normal" defaultValue={brand.status}>
              <option value="active">Active</option><option value="paused">Paused</option>
            </select>
          </label>
        </div>
      </details>
      <p className="mt-1 text-muted-foreground wrap-anywhere">{scope
        ? `These settings apply to ${scope} for ${brand.name}.`
        : `No channels enabled for ${brand.name}.`}</p>
      {brand.status === 'paused' && <p className="mt-1 text-warning">Generation paused. Expand Brand settings to resume.</p>}
    </div>
    <fieldset>
      <legend className="mb-2 font-[540]">Publishing mode</legend>
      <div className="flex rounded-[9px] bg-[#f1f3f6] p-[3px]">
        {['approval', 'automatic'].map(mode => {
          const active = (mode === 'approval') === approval;
          return <label key={mode} className={cn('flex min-h-[34px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-[7px] px-1 text-center text-[13px] font-medium text-muted-foreground has-focus-visible:outline-2 has-focus-visible:outline-accent sm:gap-2 sm:text-sm',
            active && 'bg-white font-[560] text-accent shadow-sm ring-1 ring-border')}>
            <input type="radio" className="sr-only" name="approval" value={mode} checked={active} onChange={() => setApproval(mode === 'approval')} />
            {active && <Check size={16} className="shrink-0" aria-hidden />}{mode === 'approval' ? 'Approval required' : 'Automatic'}
          </label>;
        })}
      </div>
      {approval !== brand.approval_required && <p className="mt-2 text-[13px] text-warning">{approval
        ? 'Queued automated posts for this brand will move to drafts.'
        : 'Future posts will be scheduled without approval. Existing drafts stay drafts.'}</p>}
    </fieldset>
    <fieldset onBlur={event => {
      // Don't move Add time or Remove between pointer-down and click.
      if (!event.currentTarget.contains(event.relatedTarget) && !times.includes('')) setEditing(null);
    }}>
      <legend className="mb-2 font-[540]">Daily schedule (UTC)</legend>
      <input type="hidden" name="times" value={times.join(',')} />
      <div className="flex flex-wrap items-center gap-2">
        {times.map((time, i) => <div key={i} className="flex min-h-9 items-center rounded-lg border tabular-nums">
          {editing === i ? <input aria-label="Publish time (UTC)" type="time" required autoFocus className="min-h-9 px-2"
            value={time} onChange={e => setTimes(times.map((v, j) => i === j ? e.target.value : v))} />
            : <button type="button" className="cursor-pointer py-2 pr-1 pl-3" disabled={times.includes('')} aria-label={`Edit ${time} UTC`} onClick={() => setEditing(i)}>{time}</button>}
          <button type="button" aria-label={`Remove ${time || 'new time'}`} className="cursor-pointer p-2 text-muted-foreground hover:text-danger"
            onClick={() => {
              const next = times.filter((_, j) => j !== i);
              setTimes(next);
              setEditing(next.includes('') ? next.indexOf('') : null);
            }}><X size={14} /></button>
        </div>)}
        {times.length < 24 && <button type="button" className="flex min-h-9 cursor-pointer items-center gap-1 px-1.5 font-[540] text-accent disabled:opacity-50"
          disabled={times.includes('')} onClick={() => { setEditing(times.length); setTimes([...times, '']); }}><Plus size={16} />Add time</button>}
      </div>
      {!times.length && <p className="mt-1 text-[13px] text-muted-foreground">No daily posts until you add a time.</p>}
    </fieldset>
    <details className="group border-t border-[#eaedf1] pt-[18px]">
      <summary className={summary}><SlidersHorizontal size={17} className="text-muted-foreground" />
        Caption, hashtags and disclosure <ChevronDown size={16} className="ml-auto shrink-0 text-muted-foreground group-open:rotate-180" />
      </summary>
      <div className="mt-4 flex flex-col gap-3">
        <label className={label}>Default caption<textarea name="default_caption" defaultValue={brand.default_caption} maxLength={1000} className="field font-normal" /></label>
        <label className={label}>Hashtags<input name="hashtags" defaultValue={brand.hashtags} maxLength={300} className="field font-normal" /></label>
        <label className={label}>Disclosure<textarea name="disclosure" defaultValue={brand.disclosure} required maxLength={300} className="field font-normal" /></label>
      </div>
    </details>
  </div>;
}
