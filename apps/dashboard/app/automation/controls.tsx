'use client';

import { Check, ChevronDown, ChevronRight, Layers, Pause, Play, Plus, SlidersHorizontal, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../../components/ui/collapsible';
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../../components/ui/dialog';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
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
  return <span className="flex min-w-0 items-center gap-2">
    <Layers size={17} className="shrink-0 text-muted-foreground" aria-hidden />
    <NativeSelect aria-label="Filter by brand" className="min-w-0" value={selected}
      onChange={e => router.push(e.target.value ? `/automation?brand=${e.target.value}` : '/automation')}>
      <NativeSelectOption value="">All brands</NativeSelectOption>
      {brands.map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
    </NativeSelect>
  </span>;
}

export function HoldButton({ niche }: { niche?: string }) {
  const [result, run, pending] = useActionState(holdAgain, null);
  return <form action={run} className="flex flex-col items-start gap-2">
    {niche && <input type="hidden" name="niche" value={niche} />}
    <Button type="submit" variant="outline" disabled={pending}>Move queued posts to drafts</Button>
    {result && <p role="status">{result.text}</p>}
  </form>;
}

function Identity({ account }: { account: Account }) {
  const { name } = platform(account.identifier);
  const detail = account.profile ? `@${account.profile.replace(/^@/, '')}` : account.name;
  return <span className="flex min-w-0 items-center gap-2.5 pr-2 md:gap-3.5">
    <PlatformIcon identifier={account.identifier} />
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
        {current && access !== 'disabled' && <Button variant="outline" onClick={() => select({ brand: current })}>Edit brand</Button>}
        {access === 'open' && <form action={pause}>
          <input type="hidden" name="paused" value={String(!paused)} />
          <Button type="submit" variant={paused ? 'default' : 'outline'} disabled={pending} aria-busy={pending} title="Only affects automated posts">
            {paused ? <Play /> : <Pause />} {paused ? 'Resume all' : 'Pause all'}
          </Button>
        </form>}
      </div>
    </div>
    {pauseResult && <p role="status" className={pauseResult.ok ? 'text-muted-foreground' : 'text-destructive'}>{pauseResult.text}</p>}
    {feedback && <p role="status" className={feedback.ok ? 'sr-only' : 'text-destructive'}>{feedback.text}</p>}
    <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10 lg:mt-1">
      <div aria-hidden className={cn(columns, 'hidden h-[42px] bg-sidebar text-[13px] font-[520] text-muted-foreground md:grid')}>
        <span>Channel</span><span>Brand</span><span>Publishing mode</span><span>Daily schedule (UTC)</span>
      </div>
      {!visible.length && <p className="px-5 py-12 text-center text-muted-foreground">
        {scope ? 'No matching channels for this brand.' : 'No channels available.'} <Link href="/channels" className="font-medium text-primary">Manage channels</Link>
      </p>}
      <ul>{visible.map(account => {
        const brand = byId.get(account.brandId);
        const enabled = account.automated && brand && !account.issue;
        const stopped = paused || brand?.status === 'paused';
        const mode = account.issue || (!enabled ? 'Manual only' : stopped ? 'Paused' : !brand.times.length ? 'No schedule'
          : brand.approval_required ? 'Approval required' : 'Automatic');
        const times = enabled && brand.times.length ? brand.times : null;
        return <li key={account.id} className="border-t first:max-md:border-0">
          <button disabled={access === 'disabled' || !brand} aria-haspopup="dialog" onClick={() => select({ account, brand })}
            className={cn(columns, 'min-h-[73px] w-full grid-cols-[minmax(0,1fr)_minmax(0,1fr)_16px] gap-y-2 py-3 text-left tracking-[-0.01em] focus-visible:-outline-offset-2 enabled:cursor-pointer enabled:hover:bg-primary/5',
              selected?.account?.id === account.id && 'bg-primary/5')}>
            <Identity account={account} />
            <span className="truncate pr-3 font-[480] max-md:col-start-1 max-md:row-start-2 max-md:pl-[34px] max-md:text-[13px]">{brand?.name || 'No matching brand'}</span>
            <span className={cn('flex items-center gap-2 font-[480] max-md:justify-end max-md:text-[13px]', !enabled && 'text-muted-foreground', account.issue && 'text-warning')}>
              <span className={cn('size-[7px] shrink-0 rounded-full', account.issue ? 'bg-warning' : !times || stopped ? 'bg-muted-foreground/60' : brand?.approval_required ? 'bg-primary' : 'bg-success')} />{mode}
            </span>
            <span className="flex flex-wrap gap-x-3 tabular-nums max-md:col-start-2 max-md:row-start-2 max-md:justify-end max-md:gap-x-1.5 max-md:text-xs">
              {times ? <>{times.map(time => <span key={time}>{time}</span>)}<span className="md:sr-only">UTC</span></> : <span className="text-muted-foreground">Not scheduled</span>}
            </span>
            {access !== 'disabled' && brand && <ChevronRight aria-hidden size={17} className="justify-self-end text-muted-foreground max-md:col-start-3 max-md:row-span-2 max-md:row-start-1" />}
          </button>
        </li>;
      })}</ul>
    </div>
    {selected && <Editor selected={selected} unlocked={access === 'open'} close={result => {
      select(null);
      setFeedback(result);
    }} />}
  </>;
}

function Editor({ selected, unlocked, close }: {
  selected: Selection; unlocked: boolean; close: (result: Result) => void;
}) {
  const { account, brand } = selected;
  const [enabled, setEnabled] = useState(!!account?.automated);
  const [error, setError] = useState('');
  const [pending, start] = useTransition();

  // Mounted only while open; closing is refused mid-save.
  return <Dialog open onOpenChange={open => !open && !pending && close(null)}>
    <DialogContent className="max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-0 sm:max-w-[528px]">
      <DialogHeader className="px-5 pt-5 sm:px-6">
        <DialogTitle className="text-xl">{!unlocked ? 'Unlock automation' : account ? 'Edit automation' : 'Edit brand'}</DialogTitle>
      </DialogHeader>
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
            <div className="flex items-center justify-between gap-2">
              <Identity account={account} />
              <Label className="shrink-0">
                {enabled ? 'Enabled' : 'Disabled'}
                <Switch name="automated" aria-label="Enable channel automation" checked={enabled}
                  disabled={pending || !brand || (!!account.issue && !enabled)} onCheckedChange={setEnabled} />
              </Label>
            </div>
            {!!account.issue && <p className="text-warning">{account.issue}. Check this account in <Link href="/channels" className="underline">Channels</Link>.</p>}
          </div>}
          {brand && <SharedSettings key={brand.id} brand={brand} account={account} enabled={enabled} pending={pending} />}
          {error && <p role="alert" className="px-6 pb-4 text-destructive">{error}</p>}
          <DialogFooter className="sticky bottom-0 m-0 bg-muted px-5 sm:px-6">
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button type="submit" disabled={!brand || pending} aria-busy={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
          </DialogFooter>
        </fieldset>
      </form>}
    </DialogContent>
  </Dialog>;
}

const label = 'flex-col items-stretch gap-1.5';

function SharedSettings({ brand, account, enabled, pending }: { brand: Brand; account?: Account; enabled: boolean; pending: boolean }) {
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
      {/* keepMounted: collapsed fields must still submit with the form. */}
      <Collapsible>
        <CollapsibleTrigger className="group flex cursor-pointer items-center gap-2.5 text-base font-semibold">
          Brand settings <ChevronDown size={15} className="text-muted-foreground group-data-panel-open:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent keepMounted className="mt-3 mb-4 grid gap-3 sm:grid-cols-2">
          <Label className={label}>Brand name
            <Input name="brand_name" className="font-normal" defaultValue={brand.brand_name} maxLength={80} placeholder={brand.niche} />
          </Label>
          <Label className={label}>Generation
            <NativeSelect name="status" className="w-full font-normal" defaultValue={brand.status}>
              <NativeSelectOption value="active">Active</NativeSelectOption><NativeSelectOption value="paused">Paused</NativeSelectOption>
            </NativeSelect>
          </Label>
        </CollapsibleContent>
      </Collapsible>
      <p className="mt-1 text-muted-foreground wrap-anywhere">{scope
        ? `These settings apply to ${scope} for ${brand.name}.`
        : `No channels enabled for ${brand.name}.`}</p>
      {brand.status === 'paused' && <p className="mt-1 text-warning">Generation paused. Expand Brand settings to resume.</p>}
    </div>
    <div>
      <p id="publishing-mode" className="mb-2 font-[540]">Publishing mode</p>
      <RadioGroup variant="pills" name="approval" aria-labelledby="publishing-mode" disabled={pending}
        value={approval ? 'approval' : 'automatic'} onValueChange={value => setApproval(value === 'approval')}>
        <RadioGroupPill value="approval"><Check className="hidden group-data-checked/pill:block" aria-hidden />Approval required</RadioGroupPill>
        <RadioGroupPill value="automatic"><Check className="hidden group-data-checked/pill:block" aria-hidden />Automatic</RadioGroupPill>
      </RadioGroup>
      {approval !== brand.approval_required && <p className="mt-2 text-[13px] text-warning">{approval
        ? 'Queued automated posts for this brand will move to drafts.'
        : 'Future posts will be scheduled without approval. Existing drafts stay drafts.'}</p>}
    </div>
    <fieldset onBlur={event => {
      // Don't move Add time or Remove between pointer-down and click.
      if (!event.currentTarget.contains(event.relatedTarget) && !times.includes('')) setEditing(null);
    }}>
      <legend className="mb-2 font-[540]">Daily schedule (UTC)</legend>
      <input type="hidden" name="times" value={times.join(',')} />
      <div className="flex flex-wrap items-center gap-2">
        {times.map((time, i) => <div key={i} className="flex items-center gap-0.5 rounded-lg border tabular-nums">
          {editing === i ? <Input aria-label="Publish time (UTC)" type="time" required autoFocus className="w-auto border-0"
            value={time} onChange={e => setTimes(times.map((v, j) => i === j ? e.target.value : v))} />
            : <Button variant="ghost" disabled={times.includes('')} aria-label={`Edit ${time} UTC`} onClick={() => setEditing(i)}>{time}</Button>}
          <Button variant="ghost" size="icon-sm" aria-label={`Remove ${time || 'new time'}`} className="text-muted-foreground hover:text-destructive"
            onClick={() => {
              const next = times.filter((_, j) => j !== i);
              setTimes(next);
              setEditing(next.includes('') ? next.indexOf('') : null);
            }}><X /></Button>
        </div>)}
        {times.length < 24 && <Button variant="ghost" className="text-primary"
          disabled={times.includes('')} onClick={() => { setEditing(times.length); setTimes([...times, '']); }}><Plus />Add time</Button>}
      </div>
      {!times.length && <p className="mt-1 text-[13px] text-muted-foreground">No daily posts until you add a time.</p>}
    </fieldset>
    <Collapsible className="border-t pt-[18px]">
      <CollapsibleTrigger className="group flex w-full cursor-pointer items-center gap-2.5 font-[530]"><SlidersHorizontal size={17} className="text-muted-foreground" />
        Caption, hashtags and disclosure <ChevronDown size={16} className="ml-auto shrink-0 text-muted-foreground group-data-panel-open:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent keepMounted className="mt-4 flex flex-col gap-3">
        <Label className={label}>Default caption<Textarea name="default_caption" defaultValue={brand.default_caption} maxLength={1000} className="font-normal" /></Label>
        <Label className={label}>Hashtags<Input name="hashtags" defaultValue={brand.hashtags} maxLength={300} className="font-normal" /></Label>
        <Label className={label}>Affiliate link disclosure<Textarea name="disclosure" defaultValue={brand.disclosure} required maxLength={300} className="font-normal" /></Label>
      </CollapsibleContent>
    </Collapsible>
  </div>;
}
