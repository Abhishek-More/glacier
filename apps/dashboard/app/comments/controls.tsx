'use client';

import { Bookmark, Check, ChevronDown, Globe, Pause, Play, Send } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useRef, useState } from 'react';
import { LocalTime, Refresh } from '../../components/client';
import { PlatformIcon } from '../../components/platform-icon';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '../../components/ui/input-group';
import { Label } from '../../components/ui/label';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/popover';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import type { Account, Mode, Reply, State } from '../../lib/comments';
import { ago, platform } from '../../lib/format';
import { moderate, saveSettings, setCommentsPaused, type Result } from './actions';

export function Note({ result }: { result: Result }) {
  return result && <p role="status" className={result.ok ? 'text-success' : 'text-destructive'}>{result.text}</p>;
}

export function PauseComments({ paused }: { paused: boolean }) {
  const [result, run, pending] = useActionState(setCommentsPaused, null);
  return <form action={run} className="flex flex-wrap items-center justify-end gap-2">
    <input type="hidden" name="paused" value={String(!paused)} />
    {result && !result.ok && <span role="alert" className="text-[13px] text-destructive">{result.text}</span>}
    <Button type="submit" variant={paused ? 'default' : 'outline'} disabled={pending} aria-busy={pending}>
      {paused ? <Play /> : <Pause />}{paused ? 'Resume sending' : 'Pause sending'}
    </Button>
  </form>;
}

export function CommentActions({ id, state, account, platform, live, options, brand }: {
  id: string; state: State; account: string; platform: string; live: boolean; options: Pick<Reply, 'intent' | 'text'>[]; brand: string;
}) {
  const [result, run, pending] = useActionState(moderate, null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const move = (name: string, label: string) => <Button type="submit" name="move" value={name} variant="outline" className="h-11 px-4" disabled={pending}>{label}</Button>;
  return <form action={run} className="space-y-4">
    <input type="hidden" name="id" value={id} />
    {state === 'review' && <>
      {!text && !open && <Refresh active={false} />}
      <div className="flex items-center gap-2 text-muted-foreground"><span className="shrink-0">Reply as</span>
        <PlatformIcon identifier={platform} size={20} /><span className="truncate font-semibold text-foreground">{account}</span>
        <span className="ml-auto flex items-center gap-1.5 text-[13px]"><Globe size={15} />Public</span></div>
      <InputGroup className="rounded-xl border-primary/70 shadow-[0_0_0_3px_#EFF3FF]">
        <InputGroupTextarea ref={input} name="text" value={text} onChange={e => setText(e.target.value)} maxLength={500}
          aria-label="Reply" placeholder="Write a public reply…" className="min-h-32 px-4 pt-4 leading-6 md:text-base" disabled={!live || pending} />
        <InputGroupAddon align="block-end" className="justify-between px-3 pb-3">
          <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger render={<Button variant="ghost" type="button" disabled={!live || pending} />}><Bookmark />Saved replies <ChevronDown /></PopoverTrigger>
            <PopoverContent align="start" className="max-h-80 w-[min(90vw,24rem)] overflow-y-auto">
              {options.map(({ intent, text: reply }, i) => <button type="button" key={i} className="rounded-lg p-2 text-left wrap-anywhere hover:bg-muted focus-visible:bg-muted"
                disabled={text.length + reply.length > 500} onClick={() => {
                  const field = input.current!;
                  setText(text.slice(0, field.selectionStart) + reply + text.slice(field.selectionEnd));
                  setOpen(false);
                  field.focus();
                }}><span className="block text-[13px] font-semibold text-primary capitalize">{intent.replaceAll('_', ' ').toLowerCase()}</span>
                {reply}{text.length + reply.length > 500 && <span className="block text-warning">Too long to insert</span>}</button>)}
              {!options.length && <p className="p-2 text-muted-foreground">No approved replies for this post.</p>}
              <Link href={`/comments?view=banks&brand=${brand}`} className="border-t p-2 font-medium text-primary">Manage saved replies</Link>
            </PopoverContent>
          </Popover>
          <span className="shrink-0 text-[13px] font-normal tabular-nums">{text.length} / 500</span>
        </InputGroupAddon>
      </InputGroup>
      {!live && <p className="text-muted-foreground">Replies need a live account, active brand and sending enabled before this comment arrived. <Link className="text-primary" href={`/comments?view=accounts&brand=${brand}`}>Check accounts</Link></p>}
      <div className="flex justify-between gap-3">{move('ignore', 'Ignore')}
        <Button type="submit" name="move" value="reply" className="h-11 px-4" disabled={!live || !text.trim() || pending}><Send />Queue reply</Button>
      </div>
    </>}
    {state === 'unknown' && <div className="space-y-3 pt-5">
      <p className="text-base font-semibold">Did the reply appear?</p>
      <div className="grid grid-cols-2 gap-3">{move('unsent', 'Not sent')}{move('sent', 'Sent')}</div>
      <p className="text-muted-foreground">This only updates the record. It won’t send a reply.</p>
    </div>}
    {state === 'quarantined' && move('ignore', 'Ignore')}
    {state === 'ready' && move('cancel', 'Cancel reply')}
    {state === 'failed' && move('review', 'Move to review')}
    <Note result={result} />
  </form>;
}

const setting = 'flex flex-wrap items-center justify-between gap-3 border-b py-5';
export function AccountSettings({ account, name, approved, modes }: { account: Account; name: string; approved: boolean; modes: Record<Mode, string> }) {
  const [result, run, pending] = useActionState(saveSettings, null);
  const [mode, setMode] = useState(account.mode);
  const [first, setFirst] = useState(account.first_enabled);
  const [replies, setReplies] = useState(account.replies_enabled);
  const [limit, setLimit] = useState(String(account.daily_limit));
  const goingLive = mode === 'live' && account.mode !== 'live';
  const dirty = mode !== account.mode || first !== account.first_enabled || replies !== account.replies_enabled || limit !== String(account.daily_limit);
  return <form action={run}>
    <input type="hidden" name="channel" value={account.channel_id} />
    <input type="hidden" name="seen_account" value={account.account_id} />
    <input type="hidden" name="seen_mode" value={account.mode} />
    <input type="hidden" name="seen_first" value={String(account.first_enabled)} />
    <input type="hidden" name="seen_replies" value={String(account.replies_enabled)} />
    <input type="hidden" name="seen_limit" value={account.daily_limit} />
    <div className={setting}>
      <div><h2 className="text-2xl font-semibold tracking-tight">{name}</h2>
        <p className="mt-1 text-muted-foreground">{account.brand} · {platform(account.platform).name} · {account.account_id}</p></div>
      <span className="rounded-md bg-primary/10 px-2 py-1 text-[13px] font-medium text-primary">Currently {account.mode === 'shadow' ? 'in preview' : modes[account.mode].toLowerCase()}</span>
    </div>
    <fieldset disabled={pending}>
      <div className={setting}>
        <div><h3 className="text-base font-[570]">Sending mode</h3><p className="mt-1 text-muted-foreground">Live posts publicly. Preview only records drafts.</p></div>
        <RadioGroup variant="pills" name="mode" value={mode} onValueChange={value => setMode(value as Mode)} aria-label="Sending mode" className="w-fit rounded-full">
          {(['off', 'shadow', 'live'] as const).map(m => <RadioGroupPill key={m} value={m} className="min-w-[78px] rounded-full">{modes[m]}</RadioGroupPill>)}
        </RadioGroup>
      </div>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">First comment
        <span className="mt-1 block text-sm font-normal text-muted-foreground">Post the approved opener on each new post.</span></span>
        <Switch name="first" checked={first} onCheckedChange={setFirst} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">Automatic replies
        <span className="mt-1 block text-sm font-normal text-muted-foreground">Use approved replies for new comments.</span></span>
        <Switch name="replies" checked={replies} onCheckedChange={setReplies} /></Label>
      <Label className={setting}><span className="min-w-0 flex-1 text-base font-[570]">Daily limit
        <span className="mt-1 block text-sm font-normal text-muted-foreground">{account.sent} used in the last 24 hours</span></span>
        <Input type="number" name="limit" className="h-10 w-24" required min={1} max={500} step={1} value={limit} onChange={e => setLimit(e.target.value)} /></Label>
      <div className="flex flex-wrap items-center justify-between gap-3 py-5">
        {approved ? <span className="flex items-center gap-2 text-success"><Check size={16} />Approved replies available</span>
          : <span className="text-warning">No approved replies for {account.brand} yet.</span>}
        <Link className="font-medium text-primary" href={`/comments?view=banks&brand=${account.brand_id}`}>View replies</Link>
      </div>
      {goingLive && <Label className="items-start rounded-xl bg-muted p-5 leading-5"><Checkbox name="authorize" required value={account.account_id} />
        <span>I authorize public comments from {name} on {platform(account.platform).name} ({account.account_id}).
          <span className="mt-1 block font-normal text-muted-foreground">Only new comments and posts are eligible. Preview drafts will never be sent.</span></span>
      </Label>}
      {dirty && <div className="flex flex-wrap justify-end gap-3 py-5">
        <Button type="button" variant="outline" size="lg" onClick={() => {
          setMode(account.mode); setFirst(account.first_enabled); setReplies(account.replies_enabled); setLimit(String(account.daily_limit));
        }}>Discard changes</Button>
        <Button type="submit" size="lg" aria-busy={pending}>{pending ? 'Saving…' : goingLive ? 'Enable live replies' : 'Save changes'}</Button>
      </div>}
    </fieldset>
    <Note result={result} />
    {account.error && <p className="text-destructive">{account.error}</p>}
    <p className="mt-2 text-[13px] text-muted-foreground" suppressHydrationWarning>
      {account.last_sync_at && `Synced ${ago(account.last_sync_at)}. `}
      {account.platform === 'youtube' && (account.last_poll_at ? `Checked ${ago(account.last_poll_at)}. ` : 'Not checked yet. ')}
      {account.enabled_at && account.mode !== 'off' && <>On since <LocalTime value={account.enabled_at} /></>}
    </p>
  </form>;
}
