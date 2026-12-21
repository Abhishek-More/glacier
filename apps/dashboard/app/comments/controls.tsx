'use client';

import { Check, Pause, Play, Plus, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useActionState, useState, useTransition } from 'react';
import { LocalTime } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { NativeSelect, NativeSelectOption } from '../../components/ui/native-select';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import type { Account, Mode, Reply, State } from '../../lib/comments';
import { ago, platform } from '../../lib/format';
import { cn } from '../../lib/utils';
import { approveBank, moderate, revokeBank, saveBank, saveSettings, setCommentsPaused, type Result } from './actions';

const note = (result: Result) => result && <p role="status" className={cn('text-[13px]', result.ok ? 'text-success' : 'text-destructive')}>{result.text}</p>;
const label = 'flex-col items-stretch gap-1.5';

export function Jump({ label, value, options }: { label: string; value: string; options: { value: string; label: string; href: string }[] }) {
  const router = useRouter();
  return <NativeSelect aria-label={label} className="min-w-0" value={value}
    onChange={e => router.push(options.find(o => o.value === e.target.value)!.href)}>
    {options.map(o => <NativeSelectOption key={o.value} value={o.value}>{o.label}</NativeSelectOption>)}
  </NativeSelect>;
}

export function PauseComments({ paused }: { paused: boolean }) {
  const [result, run, pending] = useActionState(setCommentsPaused, null);
  return <form action={run} className="flex items-center gap-2">
    <input type="hidden" name="paused" value={String(!paused)} />
    {result && !result.ok && <span role="alert" className="text-[13px] text-destructive">{result.text}</span>}
    <Button type="submit" variant={paused ? 'default' : 'outline'} disabled={pending} aria-busy={pending}>
      {paused ? <Play /> : <Pause />}{paused ? 'Resume comments' : 'Pause comments'}
    </Button>
  </form>;
}

/** Moves a comment out of the states the inbox showed; the server refuses if it changed meanwhile. */
export function CommentActions({ id, state, account, live }: { id: string; state: State; account: string; live: boolean }) {
  const [result, run, pending] = useActionState(moderate, null);
  const [replying, setReplying] = useState(false);
  const move = (name: string, text: string) => <form action={run}>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="move" value={name} />
    <Button type="submit" variant="outline" disabled={pending}>{text}</Button>
  </form>;
  const buttons = ({
    review: <>
      <Button disabled={pending} aria-expanded={replying} onClick={() => setReplying(!replying)}>Reply</Button>
      {move('ignore', 'Ignore')}
    </>,
    quarantined: move('ignore', 'Ignore'),
    ready: move('cancel', 'Cancel reply'),
    failed: move('review', 'Move to review'),
    unknown: <>{move('sent', 'It was sent')}{move('unsent', 'It wasn’t sent')}</>,
  } as Partial<Record<State, React.ReactNode>>)[state];
  if (!buttons) return null;
  return <div className="flex flex-col gap-2">
    <div className="flex flex-wrap gap-2">{buttons}</div>
    {replying && state === 'review' && <form action={run} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="move" value="reply" />
      <Textarea name="text" required maxLength={500} aria-label="Reply" placeholder="Write the exact public reply" disabled={!live || pending} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[13px] text-muted-foreground">{live
          ? `Posts publicly from ${account} as written. The worker rechecks live mode and pauses before sending.`
          : `${account} isn’t live, or comment sending is paused. Manual replies need a live account.`}</span>
        <Button type="submit" disabled={!live || pending} aria-busy={pending}>Queue reply</Button>
      </div>
    </form>}
    {note(result)}
  </div>;
}

type Draft = Reply & { key: number };
let keys = 0;
const blank = (): Draft => ({ key: keys++, intent: '', description: '', keyword: '', text: '' });

export function BankEditor({ bank, brand, video }: {
  bank: { id: string; version: string; approved: boolean; first_comment: string; replies: Reply[] } | null;
  brand: string; video?: string;
}) {
  const [first, setFirst] = useState(bank?.first_comment ?? '');
  const [rows, setRows] = useState<Draft[]>(() => (bank?.replies ?? []).map(r => ({ ...r, key: keys++ })));
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState<Result>(null);
  const [saving, start] = useTransition();
  const [approval, approve, approving] = useActionState(approveBank, null);
  const [revoked, revoke, revoking] = useActionState(revokeBank, null);
  const edit = (i: number, change: Partial<Reply>) => {
    setRows(rows.map((r, j) => (i === j ? { ...r, ...change } : r)));
    setDirty(true);
  };
  const busy = saving || approving || revoking;

  return <div className="flex flex-col">
    <form className="flex flex-col gap-4 px-5 py-4" onSubmit={event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      form.set('replies', JSON.stringify(rows.map(({ intent, description, keyword, text }) => ({ intent, description, keyword, text }))));
      setSaved(null);
      start(async () => {
        try {
          const result = await saveBank(form);
          setSaved(result);
          if (result?.ok) setDirty(false);
        } catch {
          setSaved({ ok: false, text: 'Save could not be confirmed. Reload and check the bank before trying again.' });
        }
      });
    }}>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        {bank ? <><input type="hidden" name="id" value={bank.id} /><input type="hidden" name="version" value={bank.version} /></>
          : video ? <input type="hidden" name="video" value={video} /> : <input type="hidden" name="brand" value={brand} />}
        <Label className={label}>First comment
          <Textarea name="first_comment" maxLength={500} value={first} onChange={e => { setFirst(e.target.value); setDirty(true); }}
            placeholder={video ? 'Leave empty to use the approved brand default.' : 'Posted once on each new post. Leave empty for none.'} className="font-normal" />
        </Label>
        <div className="flex flex-col gap-2">
          <p className="font-medium">Replies <span className="font-normal text-muted-foreground">· {rows.length}/40</span></p>
          <p className="text-[13px] text-muted-foreground">Each viewer comment gets at most one reply, chosen by intent. A keyword answers comments that are exactly that word. Repeat an intent (same description and keyword) to add variations.</p>
          {rows.map((r, i) => <div key={r.key} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Input aria-label="Intent" required pattern="[A-Z][A-Z0-9_]{0,39}" maxLength={40} placeholder="INTENT" value={r.intent}
              onChange={e => edit(i, { intent: e.target.value.toUpperCase().replace(/\s+/g, '_') })} className="font-mono" />
            <Input aria-label="Keyword" pattern="[A-Za-z0-9]{0,40}" maxLength={40} placeholder="Keyword (optional)" value={r.keyword}
              onChange={e => edit(i, { keyword: e.target.value.trim() })} />
            <Button variant="ghost" size="icon" aria-label={`Remove ${r.intent || 'reply'}`} onClick={() => { setRows(rows.filter((_, j) => j !== i)); setDirty(true); }}
              className="self-center text-muted-foreground hover:text-destructive"><X /></Button>
            <Input aria-label="When it applies" required maxLength={200} placeholder="When it applies, e.g. asks where to buy" value={r.description}
              onChange={e => edit(i, { description: e.target.value })} className="sm:col-span-3" />
            <Textarea aria-label="Reply text" required maxLength={500} placeholder="Exact public reply" value={r.text}
              onChange={e => edit(i, { text: e.target.value })} className="min-h-[72px] sm:col-span-3" />
          </div>)}
          {rows.length < 40 && <Button variant="ghost" onClick={() => { setRows([...rows, blank()]); setDirty(true); }}
            className="w-fit text-primary"><Plus />Add reply</Button>}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          {bank?.approved && dirty && <span className="mr-auto text-[13px] text-warning">Saving removes approval until you approve again.</span>}
          <Button type="submit" disabled={busy || (!!bank && !dirty)} aria-busy={saving}>{saving ? 'Saving…' : bank ? 'Save draft' : 'Create draft'}</Button>
        </div>
        {note(saved)}
      </fieldset>
    </form>
    {bank && <div className="flex flex-wrap items-center gap-2.5 border-t px-5 py-3.5">
      <span className="mr-auto text-[13px] text-muted-foreground">{dirty
        ? 'Save your changes before approving.'
        : bank.approved ? 'Approved. Exactly this saved version is used.' : 'Approval covers exactly this saved version.'}</span>
      {bank.approved ? <form action={revoke}>
        <input type="hidden" name="id" value={bank.id} />
        <Button type="submit" variant="destructive" disabled={busy}>Revoke approval</Button>
      </form> : <form action={approve}>
        <input type="hidden" name="id" value={bank.id} />
        <input type="hidden" name="version" value={bank.version} />
        <Button type="submit" disabled={busy || dirty} aria-busy={approving}><Check />Approve</Button>
      </form>}
      <div className="basis-full">{note(approval)}{note(revoked)}</div>
    </div>}
  </div>;
}

const MODE_COPY: Record<Mode, string> = { off: 'Off', shadow: 'Shadow', live: 'Live' };

/** One account's settings. Hidden "seen" values let the server refuse changes made on a stale view. */
export function AccountSettings({ account, name, approved }: { account: Account; name: string; approved: boolean }) {
  const [result, run, pending] = useActionState(saveSettings, null);
  const [mode, setMode] = useState(account.mode);
  const goingLive = mode === 'live' && account.mode !== 'live';
  return <form action={run} className="flex flex-col gap-4 px-5 py-4">
    <input type="hidden" name="channel" value={account.channel_id} />
    <input type="hidden" name="seen_account" value={account.account_id} />
    <input type="hidden" name="seen_mode" value={account.mode} />
    <input type="hidden" name="seen_first" value={String(account.first_enabled)} />
    <input type="hidden" name="seen_replies" value={String(account.replies_enabled)} />
    <input type="hidden" name="seen_limit" value={account.daily_limit} />
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-2.5">
        <PlatformIcon identifier={account.platform} />
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-[570]">{name} · {account.brand}</span>
          <span className="truncate text-[13px] text-muted-foreground">{platform(account.platform).name} account {account.account_id}</span>
        </span>
      </span>
      <RadioGroup variant="pills" name="mode" value={mode} onValueChange={value => setMode(value as Mode)} disabled={pending}
        aria-label={`Mode for ${name}`} className="w-fit">
        {(['off', 'shadow', 'live'] as const).map(m => <RadioGroupPill key={m} value={m}>{MODE_COPY[m]}</RadioGroupPill>)}
      </RadioGroup>
    </div>
    <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-[1fr_1fr_160px]">
      <Label><Switch name="first" defaultChecked={account.first_enabled} disabled={pending} />First comment on new posts</Label>
      <Label><Switch name="replies" defaultChecked={account.replies_enabled} disabled={pending} />Reply to new viewer comments</Label>
      <Label className={label}>Daily limit
        <Input name="limit" type="number" required min={1} max={500} step={1} defaultValue={account.daily_limit} className="font-normal" />
      </Label>
    </fieldset>
    {goingLive && <Label className="items-start rounded-lg bg-warning/10 px-3 py-2.5 leading-normal font-normal text-warning">
      <Checkbox name="authorize" required value={account.account_id} className="mt-0.5" />
      <span>I authorize public comments from {name} ({platform(account.platform).name} account {account.account_id}). Only approved banks and manual replies are sent, from now on.</span>
    </Label>}
    {mode !== 'off' && !approved && <p className="text-[13px] text-warning">{account.brand} has no approved reply bank yet, so nothing will be sent.</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <span className="text-[13px] text-muted-foreground" suppressHydrationWarning>
        {account.sent}/{account.daily_limit} sent in the last 24 hours
        {account.enabled_at && account.mode !== 'off' && <> · on since <LocalTime value={account.enabled_at} /></>}
        {account.platform === 'youtube' && (account.last_poll_at ? ` · checked ${ago(account.last_poll_at)}` : ' · not checked yet')}
        {account.last_sync_at && ` · synced ${ago(account.last_sync_at)}`}
      </span>
      <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? 'Saving…' : 'Save'}</Button>
    </div>
    {account.error && <p className="text-[13px] text-destructive">{account.error}</p>}
    {note(result)}
  </form>;
}
