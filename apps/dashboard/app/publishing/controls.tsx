'use client';

import { ArrowUpRight, ChevronRight, Copy, Ellipsis, LoaderCircle, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createContext, useActionState, useContext, useState, useTransition } from 'react';
import { ChannelCell, Status } from '../../components/bits';
import { CoverPicker, type Cover } from '../../components/cover-picker';
import { PlatformIcon } from '../../components/platform-icon';
import { When, type Item, type Shared } from '../../components/posts';
import { TagName, TagPicker } from '../../components/tag-picker';
import { useWorkspaceZone } from '../../components/zone';
import { platform, zoneLabel } from '../../lib/format';
import { editProblem, mayChange, textLimit, textProblem, titleFor } from '../../lib/post-rules';
import type { Post } from '../../lib/posts';
import { instant, wall } from '../../lib/slots';
import type { Tag } from '../../lib/tags';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '../../lib/utils';
import { changePost, editPost } from './actions';

/** `items` is every loaded post, filtered out or not, to find others of the same video. `editor` and `writer` say which controls to show. */
type Studio = { items: Item[]; tags: Tag[]; editor: boolean; writer: boolean };
const StudioContext = createContext<Studio>({ items: [], tags: [], editor: false, writer: false });
export const StudioProvider = StudioContext.Provider;

type Kind = 'approve' | 'reschedule' | 'draft' | 'cancel' | 'retry' | 'restart';

const COPY: Record<Kind, { title: string; confirm: string; body: (item: Item) => string }> = {
  approve: { title: 'Approve post', confirm: 'Approve', body: i => `This post goes out on ${i.channel.name}.` },
  reschedule: { title: 'Reschedule post', confirm: 'Reschedule', body: i => `Pick a new time for ${i.channel.name}. Nothing else changes.` },
  draft: { title: 'Move to drafts', confirm: 'Move to drafts', body: i => `This post won't go out on ${i.channel.name} until it's approved again.` },
  cancel: { title: 'Cancel post', confirm: 'Cancel post', body: i => `This deletes the post for ${i.channel.name}. It can't be undone.${i.started ? ' If it reached the platform, it stays there.' : ''}` },
  retry: { title: 'Retry failed post', confirm: 'Retry', body: i => `Only ${i.channel.name} is retried.${i.started ? ' Glacier first checks whether it already went out.' : ''}` },
  restart: { title: 'Start over', confirm: 'Start over', body: i => `This uploads a new copy to ${i.channel.name}. Look at the channel first: if the video is there, it will be posted twice.` },
};

/** The furthest ahead the backend accepts a schedule. */
const YEAR = 365 * 86_400_000;
/** The wall-clock time in a zone, as <input type="datetime-local"> takes it. */
const local = (ms: number, zone: string) => wall(ms, zone).slice(0, 16).replace(' ', 'T');

export function PostActions({ item, shared, time }: { item: Item; shared?: Shared | null; time?: boolean }) {
  const { editor, writer } = useContext(StudioContext);
  const mine = writer && mayChange(editor, item);
  const [kind, setKind] = useState<Kind | 'details' | 'edit' | null>(null);
  const [notice, setNotice] = useState('');
  const network = platform(item.channel.identifier).name;
  const title = `${network}, ${item.channel.name}, ${item.video?.title || item.text || 'No caption'}`;
  const button = (k: Kind | 'edit', label: string) => (
    <Button onClick={() => { setNotice(''); setKind(k); }} aria-haspopup="dialog" className="text-[13px]"
      variant={k === 'approve' ? 'default' : k === 'cancel' || k === 'restart' ? 'destructive' : 'outline'}>
      {label}<span className="sr-only">: {title}</span>
    </Button>
  );
  const primary = item.url
    ? <Button variant="ghost" nativeButton={false} render={<a href={item.url} target="_blank" rel="noreferrer" />}>View post <ArrowUpRight /></Button>
    : !editor ? null
    : item.state === 'QUEUE' ? button('reschedule', 'Reschedule')
    : item.state === 'DRAFT' ? button('approve', 'Approve')
    : item.state === 'ERROR' ? button('retry', 'Retry') : null;
  return (
    <>
      {!shared && <div className="hidden @min-[820px]/main:block">{primary}</div>}
      <Button variant={shared ? 'outline' : 'ghost'} size={shared ? 'default' : 'icon-sm'} aria-label={`Post details: ${title}`}
        aria-haspopup="dialog" onClick={() => setKind('details')}
        className={shared ? 'h-auto min-h-8 max-w-full flex-wrap justify-start gap-1.5 px-2 py-1 text-xs @xl/main:text-[13px]'
          : 'text-muted-foreground @max-[820px]/main:after:absolute @max-[820px]/main:after:inset-0'}>
        {shared ? <>
          <PlatformIcon identifier={item.channel.identifier} size={18} />
          <span className="truncate">{network}{!shared.account && ` · ${item.channel.name}`}</span>
          {!shared.date && <span className="whitespace-normal text-muted-foreground"><When value={item.date} time={time} /></span>}
          {!shared.status && <Status tone={item.status[1]}>{item.status[0]}</Status>}
        </> : <><ChevronRight className="@min-[820px]/main:hidden" /><Ellipsis className="hidden @min-[820px]/main:block" /></>}
      </Button>
      {notice && <p role="status" className="absolute right-0 bottom-0 text-xs text-success">{notice}</p>}
      {kind === 'details' && <Dialog open onOpenChange={next => { if (!next) setKind(null); }}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
          <DialogHeader><DialogTitle>Post details</DialogTitle></DialogHeader>
          <PostPreview item={item} />
          <div className="flex flex-wrap justify-end gap-2">
            {editor && item.state === 'QUEUE' && <>{button('draft', 'Move to drafts')}{button('cancel', 'Cancel post')}</>}
            {mine && (item.state === 'DRAFT' || item.state === 'ERROR') && button('cancel', 'Delete')}
            {writer && <Button variant="outline" className="text-[13px]" nativeButton={false} render={<Link href={`/publishing/new?from=${encodeURIComponent(item.id)}`} />}><Copy />Duplicate</Button>}
            {mine && !editProblem(item, false) && button('edit', editProblem(item, true) ? 'Edit tags' : 'Edit')}
            {editor && item.state === 'ERROR' && (item.started ? button('restart', 'Start over') : button('reschedule', 'Pick a new time'))}
            {primary}
          </div>
        </DialogContent>
      </Dialog>}
      {kind === 'edit' && <Edit item={item} onDone={message => { setKind(null); setNotice(message ?? ''); }} />}
      {kind && kind !== 'details' && kind !== 'edit' && <Confirm kind={kind} item={item} onDone={message => { setKind(null); setNotice(message ?? ''); }} />}
    </>
  );
}

function PostPreview({ item }: { item: Item }) {
  // Everything that goes out with the post, so nobody approves something they weren't shown.
  const extras = [item.visibility !== 'public' && VISIBILITY[item.visibility], item.madeWithAi && platform(item.channel.identifier).key === 'instagram' && 'Made with AI'].filter(Boolean);
  return <div className="flex flex-col gap-3 rounded-lg border p-3 wrap-anywhere">
    <div className="flex items-center justify-between gap-3">
      <ChannelCell name={item.channel.name} picture={item.channel.picture} identifier={item.channel.identifier} />
      <Status tone={item.status[1]}>{item.status[0]}</Status>
    </div>
    <p className="text-[13px] text-muted-foreground"><When value={item.date} />{item.needsApproval && item.author && ` · Made by ${item.author}`}</p>
    {item.video && <Link href={`/videos/${item.video.id}`} className="font-[570] text-primary">{item.video.title}</Link>}
    {item.preview && <video src={item.preview} controls preload="metadata" playsInline className="max-h-72 w-full rounded-lg bg-black" />}
    {item.cover && <div className="flex items-center gap-3 text-[13px] text-muted-foreground">
      <img src={item.cover.url} alt="Cover" className="h-20 rounded-md" />Cover
    </div>}
    {item.title && item.title !== item.video?.title && <p className="font-medium"><span className="sr-only">Title: </span>{item.title}</p>}
    <p className="max-h-40 overflow-y-auto text-[13px] whitespace-pre-line">{item.caption || item.text || 'No caption'}</p>
    {extras.length > 0 && <p className="text-[13px] text-muted-foreground">{extras.join(' · ')}</p>}
    {item.tags.length > 0 && <p className="flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground"><span className="sr-only">Tags:</span>{item.tags.map(t => <TagName key={t.id} tag={t} />)}</p>}
    {item.error && (item.state === 'PUBLISHED' ? <p className="rounded-lg bg-muted px-3 py-2 text-[13px]"><span className="font-medium">Note:</span> {item.error}</p>
      : <p className="text-[13px] text-destructive">{item.error}</p>)}
  </div>;
}

function Confirm({ kind, item, onDone }: { kind: Kind; item: Item; onDone: (message?: string) => void }) {
  const router = useRouter();
  const zone = useWorkspaceZone();
  const future = Date.parse(item.date) > Date.now();
  const [now, setNow] = useState(kind === 'approve' && !future);
  const copy = COPY[kind];
  const [error, run, pending] = useActionState(async (_: string, form: FormData) => {
    let at: string | undefined;
    if (kind === 'reschedule' || (kind === 'approve' && !now)) {
      const typed = String(form.get('at')).slice(0, 16);
      const [day, clock] = typed.split('T');
      if (!clock) return 'Pick a date and a time.';
      const ms = instant(day, clock, zone);
      if (local(ms, zone) !== typed) return 'The clocks change that day and skip this time. Pick another one.';
      if (!(ms > Date.now())) return 'Pick a time in the future.';
      if (ms > Date.now() + YEAR) return 'Pick a time within the next year.';
      at = new Date(ms).toISOString();
    }
    const operation = kind === 'approve' ? (now ? 'publish' : 'schedule') : kind === 'reschedule' ? 'schedule' : kind;
    try {
      const result = await changePost({ id: item.id, version: item.version, date: item.date, operation, at });
      if (!result.ok) return result.message;
      router.refresh();
      onDone(result.message);
      return '';
    } catch {
      return 'The connection dropped before the change was confirmed. Refresh and check this post before trying again.';
    }
  }, '');

  return (
    <Dialog open onOpenChange={open => { if (!open && !pending) onDone(); }}>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto text-left sm:max-w-[520px]">
      <form action={run} className="contents">
        <DialogHeader>
          <DialogTitle className="text-[17px] font-[610] tracking-[-0.026em]">{copy.title}</DialogTitle>
          <DialogDescription>{copy.body(item)}</DialogDescription>
        </DialogHeader>
        <PostPreview item={item} />
        {kind === 'approve' && (
          <FieldSet className="gap-2">
            <FieldLegend variant="label">When</FieldLegend>
            <RadioGroup name="when" value={now ? 'now' : 'schedule'} onValueChange={value => setNow(value === 'now')}>
              <Label className="font-normal"><RadioGroupItem value="now" /> Publish now</Label>
              <Label className="font-normal"><RadioGroupItem value="schedule" /> Schedule</Label>
            </RadioGroup>
          </FieldSet>
        )}
        {(kind === 'reschedule' || (kind === 'approve' && !now)) && (
          <Field>
            <FieldLabel htmlFor={`${item.id}-at`}>Publish at</FieldLabel>
            <Input id={`${item.id}-at`} type="datetime-local" name="at" required min={local(Date.now(), zone)} max={local(Date.now() + YEAR, zone)}
              defaultValue={local(future ? Date.parse(item.date) : Math.ceil(Date.now() / 3_600_000 + 1) * 3_600_000, zone)} />
            <FieldDescription className="text-xs">{zoneLabel(zone)}</FieldDescription>
          </Field>
        )}
        {error && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[13px] text-destructive">{error}</p>}
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="outline" />}>Keep as is</DialogClose>
          <Button type="submit" variant={kind === 'cancel' || kind === 'restart' ? 'destructive' : 'default'} disabled={pending} aria-busy={pending}>
            {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
            {kind === 'approve' && now ? 'Publish now' : copy.confirm}
          </Button>
        </DialogFooter>
      </form>
      </DialogContent>
    </Dialog>
  );
}

const VISIBILITY: Record<Post['visibility'], string> = { public: 'Public', unlisted: 'Unlisted', private: 'Private' };

function Edit({ item: live, onDone }: { item: Item; onDone: (message?: string) => void }) {
  const router = useRouter();
  const { items, tags: allTags, editor } = useContext(StudioContext);
  // The page refreshes by itself. Saving must be compared with what this form was filled from, not with a newer version.
  const [{ item, others }] = useState(() => ({
    item: live,
    others: items.filter(p => p.groupKey === live.groupKey && p.id !== live.id && !editProblem(p, true) && mayChange(editor, p)),
  }));
  const saved: Cover | null = item.cover && { uploadId: '', ...item.cover };
  const [cover, setCover] = useState<Cover | null | undefined>();
  const [coverBusy, setCoverBusy] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [caption, setCaption] = useState(item.caption);
  const [visibility, setVisibility] = useState(item.visibility);
  const [madeWithAi, setMadeWithAi] = useState(item.madeWithAi);
  const [tags, setTags] = useState(() => item.tags.map(t => t.id));
  const [also, setAlso] = useState<string[]>([]);
  const words = !editProblem(item, true);
  const { key, name } = platform(item.channel.identifier);
  const targets = [item, ...others.filter(p => also.includes(p.id))];
  const limit = Math.min(...targets.map(p => textLimit(p.channel.identifier)));
  const length = caption.trim().length;
  const problem = words ? targets.map(p => textProblem(p.channel.identifier, p.channel.name, titleFor(p.channel.identifier, item.channel.identifier, p.title, title.trim()), caption.trim())).find(Boolean) : null;
  const [error, run, pending] = useActionState(async () => {
    try {
      const result = await editPost({
        id: item.id, version: item.version, tags,
        ...(words && { words: {
          title, caption, visibility, madeWithAi, cover: cover && { uploadId: cover.uploadId, ms: cover.ms },
          also: targets.slice(1).map(p => ({ id: p.id, version: p.version })),
        } }),
      });
      if (!result.ok) return result.message;
      router.refresh();
      onDone(result.message);
      return '';
    } catch {
      return 'The connection dropped before the change was confirmed. Refresh and check this post before trying again.';
    }
  }, '');

  return <Dialog open onOpenChange={open => { if (!open && !pending) onDone(); }}>
    <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto text-left sm:max-w-[560px]">
      <form action={run} className="contents">
        <DialogHeader>
          <DialogTitle className="text-[17px] font-[610] tracking-[-0.026em]">{words ? 'Edit post' : 'Edit tags'}</DialogTitle>
          <DialogDescription>{!words ? 'Only tags can change now.' : <>{item.channel.name} on {name}. The time stays <When value={item.date} />.</>}</DialogDescription>
        </DialogHeader>
        {words && <>
          {key !== 'instagram' && <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={`${item.id}-title`}>Title</FieldLabel>
              <span className="text-xs text-muted-foreground tabular-nums">{title.trim().length} / 100</span>
            </div>
            <Input id={`${item.id}-title`} value={title} onChange={e => setTitle(e.target.value)} required={key === 'youtube'} />
          </Field>}
          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor={`${item.id}-caption`}>{key === 'youtube' ? 'Description and hashtags' : 'Caption and hashtags'}</FieldLabel>
              <span className={cn('text-xs text-muted-foreground tabular-nums', length > limit && 'text-destructive')}>{length.toLocaleString('en-US')} / {limit.toLocaleString('en-US')}</span>
            </div>
            <Textarea id={`${item.id}-caption`} className="max-h-60 min-h-28" value={caption} onChange={e => setCaption(e.target.value)} />
          </Field>
          {others.length > 0 && <FieldSet className="gap-2">
            <FieldLegend variant="label">Use this text on the video’s other posts too</FieldLegend>
            {others.map(p => <Label key={p.id} className="min-h-8 font-normal">
              <Checkbox checked={also.includes(p.id)} onCheckedChange={on => setAlso(ids => on ? [...ids, p.id] : ids.filter(id => id !== p.id))} />
              <PlatformIcon identifier={p.channel.identifier} size={18} />
              <span className="min-w-0 truncate">{platform(p.channel.identifier).name}, {p.channel.name}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{p.status[0]}</span>
            </Label>)}
          </FieldSet>}
          {key === 'youtube' && <Field>
            <FieldLabel htmlFor={`${item.id}-visibility`}>Visibility</FieldLabel>
            <NativeSelect id={`${item.id}-visibility`} value={visibility} onChange={e => setVisibility(e.target.value as Post['visibility'])}>
              {Object.entries(VISIBILITY).map(([value, label]) => <NativeSelectOption key={value} value={value}>{label}</NativeSelectOption>)}
            </NativeSelect>
          </Field>}
          {key === 'instagram' && <Label className="items-start font-normal">
            <Checkbox className="mt-0.5" checked={madeWithAi} onCheckedChange={setMadeWithAi} />
            <span><span className="block font-medium">Made with AI</span>
              <span className="text-xs text-muted-foreground">Glacier tells Instagram, which may show a label on the post.</span></span>
          </Label>}
          {item.preview && <CoverPicker video={item.preview} value={cover === undefined ? saved : cover} onChange={setCover} onBusy={setCoverBusy} />}
        </>}
        <FieldSet className="gap-2">
          <FieldLegend variant="label">Tags</FieldLegend>
          <TagPicker tags={allTags} value={tags} onChange={setTags} />
        </FieldSet>
        {(error || problem) && <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-[13px] text-destructive">{problem || error}</p>}
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="outline" />}>Discard changes</DialogClose>
          <Button type="submit" disabled={pending || coverBusy || !!problem} aria-busy={pending}>
            {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
            {targets.length > 1 ? `Save ${targets.length} posts` : 'Save'}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return <Button variant="ghost" className="text-xs text-muted-foreground" aria-label="Refresh" disabled={pending} aria-busy={pending} onClick={() => start(() => router.refresh())}>
    <RefreshCw size={15} className={cn(pending && 'animate-spin')} aria-hidden />
    <span className="hidden md:inline">{pending ? 'Refreshing' : 'Refresh'}</span>
  </Button>;
}
