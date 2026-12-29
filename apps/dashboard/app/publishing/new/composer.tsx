'use client';

import { ArrowLeft, ArrowRight, Bookmark, CalendarDays, Check, LoaderCircle, LogOut, MessageCircle, Pencil, Plus, Send, Tag, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { TimerStopped } from '../../../components/bits';
import { CoverPicker, type Cover } from '../../../components/cover-picker';
import { PlatformIcon } from '../../../components/platform-icon';
import { OPTION_BOX, OptionRow, optionSummary, PlatformOptions, type Extras } from '../../../components/post-options';
import { TagPicker } from '../../../components/tag-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupText, InputGroupTextarea } from '@/components/ui/input-group';
import { Label } from '@/components/ui/label';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RadioGroup, RadioGroupPill } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { ago, platform, zoneLabel } from '../../../lib/format';
import { captionLimit as limit, postCopy, tagList } from '../../../lib/hashtags';
import { instant, wall } from '../../../lib/slots';
import type { Tag as PostTag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import { signOut } from '../../auth/actions';
import type { Result } from '../../../lib/publish';
import { publish } from './actions';
import { account, ChannelPicker } from './channel-picker';
import { Hashtags } from './hashtags';
import { RewriteMenu } from './rewrite';
import {
  MAX_CHANNELS, MAX_FIRST_COMMENT, NONE, occurrences, REPEATS, SHARED,
  type Brand, type Destination, type Fields, type Product, type PublishInput, type Render, type Repeat, type Source, type Start,
} from './types';
import { clear, load, save, type Unfinished } from './unfinished';
import { Library, Media } from './video';

type Props = {
  brands: Brand[]; destinations: Destination[]; products: Product[]; renders: Render[];
  /** Each brand's next usual posting times, soonest first. More than one, because the page can stay open for hours. */
  next: Record<string, string[]>;
  tags: PostTag[]; zone: string;
  preselect: string | null; initialDate: string; logo: React.ReactNode; lockable: boolean; timerStopped: boolean;
  /** Contributors only send posts for approval. */
  canPublish: boolean;
  canRewrite: boolean;
  /** Where this browser keeps an unfinished post. */
  saveKey: string | null;
};
type Mode = PublishInput['type'];
type Post = { channel: Destination; key: string; fields: Fields; caption: string; hashtags: string; text: string };
// Instagram's limit since December 2025, counting those in the caption.
const MAX_HASHTAGS = 5;
const hashtagCount = (text: string) => text.match(/#[\p{L}\p{N}_]+/gu)?.length ?? 0;
const MODES = [
  ['schedule', 'Schedule', CalendarDays], ['now', 'Publish now', Send], ['draft', 'Save as draft', Bookmark],
] as const;
const hint = 'text-sm font-normal text-muted-foreground';
const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' };
const TIME: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
const LEAD_MS = 5 * 60_000;

export function Composer({ copy, ...props }: Props & { copy: Start | null }) {
  const [round, setRound] = useState(0);
  const [start, setStart] = useState(copy);
  const [unfinished, setUnfinished] = useState<Unfinished | null>(null);
  const router = useRouter();
  const { saveKey } = props;
  const offers = !!saveKey && !copy && !props.preselect;
  useEffect(() => {
    if (!offers) return;
    let gone = false;
    void load(saveKey, props).then(found => { if (!gone) setUnfinished(found); });
    return () => { gone = true; };
    // Once, when Compose opens. What is written after that is this post.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function open(next: Start | null) {
    setStart(next);
    setUnfinished(null);
    setRound(r => r + 1);
    window.scrollTo(0, 0);
  }
  return <Form key={round} {...props} start={start} preselect={round ? null : props.preselect} restart={() => { open(null); router.refresh(); }}
    offer={unfinished && <section aria-label="Unfinished post" className="flex flex-wrap items-center gap-3 rounded-xl border bg-tint/50 px-4 py-3">
      <div className="min-w-48 flex-1">
        <p className="truncate font-[570]" title={unfinished.name}>{unfinished.name}</p>
        <p className={hint}>Unfinished post from {ago(unfinished.at)}. Starting another one replaces it.</p>
      </div>
      <Button variant="ghost" onClick={() => { clear(saveKey!); setUnfinished(null); }}>Discard</Button>
      <Button onClick={() => open(unfinished.start)}>Resume unfinished post</Button>
    </section>} />;
}

function Form({
  brands, destinations, products, renders, next, tags, zone, preselect, initialDate, logo, lockable, timerStopped, canPublish, canRewrite, saveKey,
  start, offer, restart,
}: Props & { start: Start | null; offer: React.ReactNode; restart: () => void }) {
  const initial = start ? undefined : preselect ? renders.find(r => r.id === preselect) : renders[0];
  const [source, setSource] = useState<Source | null>(start ? start.source : initial ? { kind: 'video', id: initial.id } : null);
  const [uploading, setUploading] = useState(false);
  const [brandKey, setBrandKey] = useState(start?.brandKey ?? initial?.brandId ?? '');
  // Unmatched channels belong to nobody, so "No brand" starts empty. Accounts that would fail are left out too.
  const defaults = (brandId: string) => destinations.filter(d => d.brandId === brandId && !d.disabled && !d.reconnect).slice(0, MAX_CHANNELS).map(d => d.id);
  const [selected, setSelected] = useState(() => start?.selected ?? defaults(initial?.brandId ?? ''));
  const [productIds, setProductIds] = useState(start?.productIds ?? []);
  const [edits, setEdits] = useState(start?.edits ?? {});
  // What AI last wrote in each tab, and the caption typed there before, if it had its own.
  const [rewrites, setRewrites] = useState<Record<string, { before?: string; after: string }>>({});
  const [tagIds, setTagIds] = useState(start?.tags ?? []);
  const [cover, setCover] = useState<Cover | null>(start?.cover ?? null);
  const [coverBusy, setCoverBusy] = useState(false);
  // null: whatever the brand's last Instagram post said.
  const [ai, setAi] = useState<boolean | null>(start?.ai ?? null);
  const [visibility, setVisibility] = useState(start?.visibility ?? 'public');
  // Each platform reads its own keys, so one object holds them all.
  const [options, setOptions] = useState(start?.options ?? {});
  const [firstComment, setFirstComment] = useState(start?.firstComment ?? '');
  const [tab, setTab] = useState(SHARED);
  const [shown, setShown] = useState('');
  const [step, setStep] = useState(start?.source ? 1 : 0);
  const [mode, setMode] = useState<Mode>(canPublish ? start?.type ?? 'schedule' : 'draft');
  const [when, setWhen] = useState(start?.when ?? null);
  const [repeat, setRepeat] = useState(start?.repeat ?? null);
  const [timingError, setTimingError] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [sending, startSending] = useTransition();
  const busy = useRef(false);
  const submitted = useRef<PublishInput | null>(null);
  const requestId = useRef(start?.requestId);
  const heading = useRef<HTMLHeadingElement>(null);
  const objectUrl = source?.kind === 'upload' ? source.url : '';
  useEffect(() => () => { if (objectUrl) URL.revokeObjectURL(objectUrl); }, [objectUrl]);

  const written = source?.kind === 'upload' || !!cover || !!tagIds.length || !!productIds.length || Object.values(edits).some(e => Object.keys(e).length)
    || !!firstComment || Object.values(options).some(value => value !== undefined);
  const state = JSON.stringify({
    source, brandKey, selected, productIds, edits, ai, visibility, options, firstComment, tags: tagIds, cover, type: mode, when, repeat,
  } satisfies Start);
  const opened = useRef(state);
  useEffect(() => {
    // Looking around isn't a post yet, and a sent one is finished.
    if (!saveKey || result?.ok || state === opened.current) return;
    if (written) save(saveKey, { ...JSON.parse(state), requestId: requestId.current ??= crypto.randomUUID() });
    else if (requestId.current) clear(saveKey);
  }, [saveKey, result, state, written]);

  const render = source?.kind === 'video' ? renders.find(r => r.id === source.id) : undefined;
  const title = source?.kind === 'upload' ? source.name : render?.title;
  const videoProblem = !source ? preselect ? 'That video is not available for manual publishing. Choose another video.' : 'Choose a video or upload an MP4.'
    : source.kind === 'video' && !render ? 'This video is no longer available.' : '';
  const brand = brands.find(b => b.id === brandKey);
  const channels = destinations.filter(d => (d.brandId ?? NONE) === brandKey);
  // After a successful send the page refreshes with these channels in postedTo; the receipt still lists them.
  const chosen = channels.filter(d => selected.includes(d.id) && (result?.ok || (!d.disabled && !render?.postedTo.includes(d.id))));
  const linked = products.filter(p => p.brandId === brandKey && productIds.includes(p.id));
  const links = [linked.some(p => p.affiliate) && brand?.disclosure.trim(), ...linked.map(p => `${p.name}: ${p.link}`)].filter(Boolean).join('\n');
  const shared: Fields = { title: render?.title ?? '', ...postCopy(render?.caption, brand), ...edits[SHARED] };
  const posts: Post[] = chosen.map(channel => {
    const key = platform(channel.identifier).key;
    // Instagram has no video title. Only a custom opening line belongs in its caption.
    const fields = { ...shared, title: key === 'instagram' ? '' : shared.title, ...edits[key] };
    const caption = [key === 'instagram' && fields.title.trim(), fields.body.trim(), links].filter(Boolean).join('\n\n');
    const hashtags = tagList(fields.hashtags, caption).join(' ');
    return { channel, key, fields, caption, hashtags, text: [caption, hashtags].filter(Boolean).join('\n\n') };
  });
  const platforms = [...new Map(posts.map(p => [p.key, p])).values()];
  const extras: Extras = { visibility, madeWithAi: ai ?? brand?.madeWithAi ?? false, options };
  const problems: string[] = [];
  if (!brandKey) problems.push('Choose a brand.');
  else if (!posts.length) problems.push('Choose at least one channel.');
  for (const { key, fields, caption, hashtags, text } of platforms) {
    const name = platform(key).name;
    if (key === 'youtube' && !fields.title.trim()) problems.push('Add a YouTube title.');
    if (fields.title.trim().length > 100) problems.push(`Shorten the ${name} title to 100 characters.`);
    if (hashtags.length > 1000) problems.push(`Shorten ${name} hashtags to 1,000 characters.`);
    if (caption.length > 5000) problems.push(`Shorten the ${name} caption and links to 5,000 characters.`);
    else if (text.length > limit(key)) problems.push(`Shorten ${name} text by ${text.length - limit(key)} characters.`);
    if (key === 'instagram' && hashtagCount(text) > MAX_HASHTAGS) problems.push(`Instagram takes up to ${MAX_HASHTAGS} hashtags. Remove ${hashtagCount(text) - MAX_HASHTAGS}.`);
  }
  const usual = next[brandKey]?.find(at => Date.parse(at) > Date.now() + LEAD_MS);
  const clock = usual ? wall(Date.parse(usual), zone) : '';
  // A day picked in the calendar stays, even when its usual times are taken.
  const { date, time } = when ?? (initialDate && !clock.startsWith(initialDate) ? { date: initialDate, time: '' } : { date: clock.slice(0, 10), time: clock.slice(11, 16) });
  const at = date && time ? instant(date, time, zone) : NaN;
  // A library video goes to each channel once.
  const repeats = source?.kind === 'upload' ? repeat : null;
  const repeating = mode === 'now' ? null : repeats;
  const scheduled = mode === 'now' || !at ? null : new Date(at);
  const inZone = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleString('en-US', { timeZone: zone, ...options });
  // The weekday alone is clear for the coming days.
  const soon = at > Date.now() + LEAD_MS && `${inZone(at, at - Date.now() < 6 * 86_400_000 ? { weekday: 'short' } : DAY)} ${inZone(at, TIME)}`;
  const n = posts.length;
  const plural = n === 1 ? '' : 's';
  const total = `${n * (repeating?.times ?? 1)}`;
  const many = total === '1' ? '' : 's';
  const action = {
    schedule: `Schedule ${total} post${many}`, now: `Publish to ${n} channel${plural}`, draft: canPublish ? `Save ${total} draft${many}` : `Send ${total} post${many} for approval`,
  }[mode];
  const done = result?.ok;
  const receipt = {
    schedule: `${total} post${many} scheduled`, now: `Publishing ${n} post${plural}`, draft: canPublish ? `${total} draft${many} saved` : `${total} post${many} sent for approval`,
  }[mode];
  const locked = sending || !!result;

  function go(next: number) {
    setStep(next);
    setTimingError('');
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  function changeBrand(id: string, keepText: boolean) {
    setBrandKey(id);
    setSelected(defaults(id));
    setProductIds([]);
    if (keepText) return;
    setAi(null);
    setVisibility('public');
    setOptions({});
    setFirstComment('');
    setTab(SHARED);
    setEdits({});
  }
  function pick(next: Source) {
    if (next.id === source?.id) return;
    // A resumed or copied post that lost its video only needs a new one.
    const keepText = !source && !!start;
    const owner = next.kind === 'video' ? renders.find(r => r.id === next.id)!.brandId : keepText ? brandKey : brands.length === 1 ? brands[0].id : '';
    setSource(next);
    setCover(null);
    if (!keepText) setTagIds([]);
    if (!keepText || owner !== brandKey) changeBrand(owner, keepText);
  }
  function undoRewrite(tab: string) {
    const { before } = rewrites[tab];
    setEdits(({ [tab]: { body: _, ...own }, ...rest }) => {
      if (before !== undefined) return { ...rest, [tab]: { ...own, body: before } };
      return Object.keys(own).length ? { ...rest, [tab]: own } : rest;
    });
  }
  /** Sends the post as set up, or schedules it without the review. */
  function send(direct = false) {
    if (busy.current || !source || problems.length || videoProblem) return;
    if (!submitted.current) {
      const type = direct ? 'schedule' : mode;
      const repeat = type === 'now' ? null : repeats;
      if (type !== 'now' && (type === 'schedule' || repeat || date || time)) {
        if (!at) return setTimingError('Choose both a date and a time.');
        const year = Date.now() + 365 * 86_400_000;
        if (at < Date.now() + LEAD_MS || at > year) return setTimingError('Pick a time between 5 minutes and 365 days from now.');
        if (wall(at, zone).slice(0, 16) !== `${date} ${time.slice(0, 5)}`) return setTimingError('The clocks change that day and skip this time. Choose another time.');
        if (occurrences(at, repeat, zone).at(-1)! > year) return setTimingError('The last repeat is more than a year from now. Repeat it fewer times.');
      }
      if (direct) {
        setMode('schedule');
        go(2);
      }
      // Sending fills this time, and the refreshed page would then suggest the next one: keep the time that was sent.
      setWhen({ date, time });
      // A retry must repeat the same request, even if the first response was lost.
      submitted.current = {
        requestId: requestId.current ??= crypto.randomUUID(), type, date: new Date(type === 'now' || !at ? Date.now() : at).toISOString(),
        source: source.kind === 'video' ? { videoId: source.id } : { uploadId: source.id },
        brandId: brandKey === NONE ? null : brandKey, madeWithAi: extras.madeWithAi, tags: tagIds, cover: cover && { uploadId: cover.uploadId, ms: cover.ms },
        firstComment: firstComment.trim(), repeat,
        destinations: posts.map(({ channel, key, fields, caption, hashtags }) => ({
          id: channel.id, title: fields.title.trim(), caption, hashtags,
          visibility: key === 'youtube' ? visibility : 'public', options,
        })),
      };
    }
    const input = submitted.current;
    busy.current = true;
    startSending(async () => {
      try {
        const outcome = await publish(input);
        if (outcome.ok && saveKey) clear(saveKey);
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
  const video = source?.kind === 'upload' ? source.url : render?.preview;
  // Other tabs may read the shared caption, so each remembers its own.
  const rewritten = rewrites[current]?.after === fields.body;
  const preview = active ?? platforms.find(p => p.key === shown) ?? platforms[0];
  const issue = step === 0 ? videoProblem : videoProblem || problems.join(' ');
  return <div className="min-h-[calc(100dvh-var(--demo-banner,0px))] text-[15px] leading-[21px] tracking-[-0.01em]">
    <header className="flex h-16 items-center justify-between gap-3 border-b bg-background px-4 lg:sticky lg:top-0 lg:z-40 lg:h-[76px] lg:px-[42px]">
      <Link className="hidden w-[200px] sm:block" href="/">{logo}</Link>
      <ol aria-label="New post" className="flex items-center gap-2 sm:gap-4">
        {['Video', 'Compose', 'Review'].map((text, i) => <li key={text} aria-current={!done && step === i ? 'step' : undefined} className="flex items-center gap-2">
          {i > 0 && <span className={cn('mr-2 hidden h-px w-12 bg-border lg:block', step >= i && 'bg-primary')} />}
          <span className={cn('grid size-[26px] place-items-center rounded-full bg-muted text-[13px] font-semibold text-muted-foreground', step >= i && 'bg-primary text-white')}>{step > i || done ? <Check size={16} /> : i + 1}</span>
          <span className={cn('text-sm font-medium text-muted-foreground sm:text-[15px]', step !== i && 'sr-only md:not-sr-only', step === i && 'font-semibold text-foreground')}>{text}</span>
        </li>)}
      </ol>
      <div className="flex items-center justify-end gap-4 text-sm font-medium text-muted-foreground sm:w-[200px]">
        {lockable && <form action={signOut}><Button type="submit" variant="ghost" disabled={sending} aria-label="Sign out"><LogOut /><span className="hidden lg:inline">Sign out</span></Button></form>}
        <Button variant="ghost" nativeButton={false} aria-label="Close" render={<Link href="/publishing" />}><span className="hidden sm:inline">Close</span><X /></Button>
      </div>
    </header>
    <main className="grid lg:grid-cols-[min(38.33%,552px)_minmax(0,1fr)]">
      <Media key={source?.id} source={source} render={render} preview={step === 1 && preview ? {
        key: preview.key, keys: platforms.map(p => p.key), name: account(preview.channel), title: preview.fields.title.trim(), text: preview.text,
        onChange: key => {
          setShown(key);
          // While one platform's text is open, the editor follows the preview.
          if (active) setTab(key);
        },
      } : undefined} />
      <div className="mx-auto flex min-w-0 w-full max-w-[744px] flex-col px-5 sm:px-8 lg:min-h-[calc(100dvh-76px)]">
        <div className={cn('flex flex-1 flex-col gap-[22px] py-6 lg:pt-[46px]', done && 'gap-8 lg:pt-[110px]')}>
          {timerStopped && <TimerStopped />}
          {step < 2 && offer}
          {done && <span className="grid size-[54px] place-items-center rounded-full bg-success/10 text-success"><Check size={30} /></span>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 tabIndex={-1} ref={heading} className="text-[27px] leading-10 font-[650] tracking-[-0.04em] outline-none sm:text-[32px]">{done ? receipt : ['Choose a video', 'Compose post', canPublish ? 'Review and schedule' : 'Review and send'][step]}</h1>
            {/* Text written before there was a brand stays. */}
            {step === 1 && <NativeSelect aria-label="Brand" className="max-w-full" value={brandKey} onChange={e => changeBrand(e.target.value, !brandKey)}>
              <NativeSelectOption value="" disabled>Choose a brand</NativeSelectOption>
              {brands.filter(b => !render || b.id === render.brandId).map(b => <NativeSelectOption key={b.id} value={b.id}>{b.name}</NativeSelectOption>)}
              <NativeSelectOption value={NONE}>No brand (unmatched)</NativeSelectOption>
            </NativeSelect>}
          </div>
          {start?.note && step === (start.source ? 1 : 0) && <p role="status" className="rounded-lg bg-muted px-4 py-3">{start.note}</p>}
          {step === 0 && <>
            <p className="-mt-4 text-base text-muted-foreground">{renders.length ? 'Pick a video from your library or upload a finished MP4.' : 'Upload a finished MP4.'}</p>
            <Library brands={brands} renders={renders} source={source} onPick={pick} uploading={uploading} onUploading={setUploading} />
          </>}
          {step === 1 && <>
            {brandKey && <ChannelPicker channels={channels} selected={chosen} posted={render?.postedTo ?? []} onChange={setSelected} />}
            <Tabs value={current} onValueChange={value => setTab(String(value))}>
              <TabsList variant="line" aria-label="Post text" className="w-full flex-wrap justify-start border-b">
                {[SHARED, ...platforms.map(p => p.key)].map(key => <TabsTrigger key={key} value={key} className="flex-none">
                  {key === SHARED ? 'Shared copy' : <><PlatformIcon identifier={key} size={18} />{platform(key).name}{edits[key] && <span className="size-1.5 rounded-full bg-primary" title="Customized" />}</>}
                </TabsTrigger>)}
              </TabsList>
            </Tabs>
            {/* A new one for each tab and brand, so a rewrite that arrives late can't land in another. */}
            <Editor key={`${brandKey} ${current}`} fields={fields} active={active} platforms={platforms} customized={!!edits[current]}
              onChange={change => setEdits(all => ({ ...all, [current]: { ...all[current], ...change } }))}
              reset={() => setEdits(({ [current]: _, ...rest }) => rest)}
              rewriting={canRewrite ? {
                disclosure: brand?.disclosure ?? '',
                onText(after) {
                  setRewrites(all => ({ ...all, [current]: { before: edits[current]?.body, after } }));
                  setEdits(all => ({ ...all, [current]: { ...all[current], body: after } }));
                },
                onUndo: rewritten ? () => undoRewrite(current) : undefined,
              } : undefined} />
            <div className={cn(OPTION_BOX, 'shrink-0')}>
              {platforms.map(({ key }) => <PlatformOptions key={key} identifier={key} value={extras} onChange={next => {
                setVisibility(next.visibility);
                setOptions(next.options);
                if (next.madeWithAi !== extras.madeWithAi) setAi(next.madeWithAi);
              }} />)}
              <OptionRow icon={<MessageCircle size={18} />} name="First comment" summary={firstComment.trim() || 'None'} muted={!firstComment.trim()}>
                <Textarea aria-label="First comment" rows={2} maxLength={MAX_FIRST_COMMENT} placeholder="Write the first comment…" className="bg-background" value={firstComment} onChange={e => setFirstComment(e.target.value)} />
                <p className={cn(hint, 'mt-2 flex justify-between gap-4')}>
                  <span>Posted from your account once the video is out. Comments have to be turned on for the account, in Live mode.</span>
                  <span className="shrink-0 tabular-nums">{firstComment.length} / {MAX_FIRST_COMMENT}</span>
                </p>
              </OptionRow>
            </div>
            {video && <CoverPicker key={source!.id} video={video} value={cover} onChange={setCover} onBusy={setCoverBusy} />}
            <section className="flex flex-col gap-2 border-t pt-5">
              <h2 className="font-[570]">Tags</h2>
              <TagPicker tags={tags} value={tagIds} onChange={setTagIds} />
              <p className={hint}>Only you and your team see these. Use them to compare posts in Analytics.</p>
            </section>
            {brand && <Products key={brand.id} products={products.filter(p => p.brandId === brand.id)} tipId={render?.tipId} selected={productIds}
              onToggle={id => setProductIds(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])} />}
          </>}
          {step === 2 && !done && <>
            <fieldset disabled={locked} className="flex min-w-0 flex-col gap-5" onChange={() => setTimingError('')}>
              <legend className="sr-only">When to post</legend>
              {canPublish && <RadioGroup variant="pills" disabled={locked} aria-label="When to post"
                value={mode} onValueChange={next => { setMode(next as Mode); setTimingError(''); }}>
                {MODES.map(([id, text, Icon]) => <RadioGroupPill key={id} value={id} className="min-h-10">
                  <Icon className="hidden sm:block" />{text}
                </RadioGroupPill>)}
              </RadioGroup>}
              {mode === 'now' ? <p className={hint}>Posts go out within a minute or two.</p> : <>
                {mode === 'draft' && <p className={hint}>{canPublish ? 'Planned time is optional. Drafts won’t publish until you approve them.'
                  : 'An editor or the owner has to approve this before it goes out. Change the time if you have another one in mind.'}</p>}
                <div className="grid min-w-0 grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field className="min-w-0"><FieldLabel htmlFor="post-date">Date</FieldLabel><Input id="post-date" type="date" value={date} onChange={e => setWhen({ date: e.target.value, time })} /></Field>
                  <Field className="min-w-0"><FieldLabel htmlFor="post-time">Time</FieldLabel><Input id="post-time" type="time" value={time} onChange={e => setWhen({ date, time: e.target.value })} /></Field>
                  {source?.kind === 'upload' && <Field className="min-w-0"><FieldLabel htmlFor="post-repeat">Repeat</FieldLabel>
                    <NativeSelect id="post-repeat" className="w-full" value={repeat?.every ?? ''}
                      onChange={e => setRepeat(e.target.value ? { every: Number(e.target.value) as Repeat['every'], times: repeat?.times ?? 4 } : null)}>
                      <NativeSelectOption value="">Doesn’t repeat</NativeSelectOption>
                      {Object.entries(REPEATS).map(([days, name]) => <NativeSelectOption key={days} value={days}>{name}</NativeSelectOption>)}
                    </NativeSelect>
                  </Field>}
                  {repeats && <Field className="min-w-0"><FieldLabel htmlFor="post-times">How many times</FieldLabel>
                    <NativeSelect id="post-times" className="w-full" value={repeats.times} onChange={e => setRepeat({ ...repeats, times: Number(e.target.value) })}>
                      {Array.from({ length: 11 }, (_, i) => <NativeSelectOption key={i} value={i + 2}>{i + 2} times</NativeSelectOption>)}
                    </NativeSelect>
                  </Field>}
                  <p className={cn(hint, 'col-span-full')}>{zoneLabel(zone)}.{repeats && scheduled && ` The last one goes out ${inZone(occurrences(at, repeats, zone).at(-1)!, { ...DAY, year: 'numeric' })}.`}</p>
                </div>
              </>}
            </fieldset>
            <div className="flex items-center justify-between gap-2 border-t pt-5">
              <h2 className="text-xl font-semibold tracking-tight">{n} post{plural} {brand && `for ${brand.name}`}</h2>
              {!locked && <Button variant="link" className="shrink-0" onClick={() => go(1)}><Pencil />Edit posts</Button>}
            </div>
          </>}
          {done && <>
            <p role="status" className="-mt-6 text-base text-muted-foreground">{result.message}</p>
            <div className="flex flex-wrap items-center justify-between gap-3 border-y py-5">
              <div className="min-w-0"><h2 className="truncate text-lg font-semibold">{title}</h2><p className={hint}>{brand?.name ?? 'No brand'}</p></div>
              {scheduled && <time className="font-medium" dateTime={scheduled.toISOString()}>{scheduled.toLocaleString('en-US', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })} · {zoneLabel(zone)}</time>}
            </div>
          </>}
          {step === 2 && <ul className="-mt-5 divide-y">
            {posts.map(({ channel, key, fields, text }) => <li key={channel.id} className="flex flex-col gap-2.5 py-5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <PlatformIcon identifier={key} size={26} /><span className="w-[90px] text-base font-semibold">{platform(key).name}</span>
                <span className="min-w-28 flex-1 truncate text-muted-foreground" title={channel.name}>{account(channel)}</span>
                <span className={done ? 'font-medium text-success' : hint}>{done ? { schedule: 'Scheduled', draft: canPublish ? 'Draft' : 'Waiting for approval', now: 'Publishing' }[mode] : optionSummary(key, extras)}</span>
              </div>
              {!done && <div className="space-y-2 leading-[23px] wrap-anywhere sm:pl-[38px]">
                {key !== 'instagram' && fields.title.trim() && <p className="font-semibold">{fields.title.trim()}</p>}
                <p className="whitespace-pre-wrap">{text}</p>
              </div>}
            </li>)}
            {!done && firstComment.trim() && <li className="flex flex-col gap-2.5 py-5">
              <h3 className="flex items-center gap-3 text-base font-semibold"><MessageCircle size={20} className="mx-[3px] text-muted-foreground" />First comment</h3>
              <p className="leading-[23px] whitespace-pre-wrap wrap-anywhere sm:pl-[38px]">{firstComment.trim()}</p>
            </li>}
          </ul>}
          {done && <div className="flex flex-wrap gap-3">
            <Button size="lg" nativeButton={false} render={<Link href={scheduled ? `/publishing?day=${wall(scheduled.getTime(), zone).slice(0, 10)}` : '/publishing'} />}>View calendar <ArrowRight /></Button>
            <Button size="lg" variant="outline" onClick={restart}>Create another post</Button>
          </div>}
          {result && !done && <div role="alert" className="rounded-lg bg-destructive/10 p-4 text-destructive">
            <p className="whitespace-pre-line wrap-anywhere">{result.message}</p>
            <p className="mt-2 text-foreground">Retry keeps this request intact. Check <Link className="underline" href="/publishing">Publishing</Link> before creating another post.</p>
          </div>}
        </div>
        {!done && <footer className="sticky bottom-0 z-20 border-t bg-background py-4 sm:py-[26px]">
          {issue && <p role="status" className="mb-3 text-sm text-muted-foreground">{issue}</p>}
          {timingError && <p role="alert" className="mb-3 text-sm text-destructive">{timingError}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            {step === 0 ? <Button variant="ghost" size="lg" nativeButton={false} render={<Link href="/publishing" />}>Cancel</Button>
              : result ? <Button variant="link" size="lg" disabled={sending} onClick={restart}>Create another post</Button>
              : <Button variant="ghost" size="lg" disabled={sending} onClick={() => go(step - 1)}><ArrowLeft />Back</Button>}
            {step < 2 ? <div className="ml-auto flex flex-wrap justify-end gap-2">
              {step === 1 && canPublish && soon && <Button size="lg" variant="outline" title={zoneLabel(zone)} disabled={!!issue || coverBusy} onClick={() => send(true)}>
                {/* Browsers and the server can space a time differently. */}
                <CalendarDays /><span suppressHydrationWarning>Schedule {repeats ? `${repeats.times} times from` : 'for'} {soon}</span>
              </Button>}
              <Button size="lg" disabled={!!issue || uploading || coverBusy} onClick={() => go(step + 1)}>{step === 0 ? 'Continue' : 'Review post'} <ArrowRight /></Button>
            </div>
              : <Button size="lg" aria-busy={sending} disabled={!!issue || sending || coverBusy} onClick={() => send()}>
                  {sending ? <><LoaderCircle className="animate-spin" />Sending…</> : <>{result ? `Retry: ${action.toLowerCase()}` : action}{mode === 'schedule' && <CalendarDays />}</>}
                </Button>}
          </div>
        </footer>}
      </div>
    </main>
  </div>;
}

function Editor({ fields, active, platforms, customized, onChange, reset, rewriting }: {
  fields: Fields; active?: Post; platforms: Post[]; customized: boolean; onChange: (change: Partial<Fields>) => void; reset: () => void;
  /** Missing without an OpenAI key. */
  rewriting?: { disclosure: string; onText: (text: string) => void; onUndo?: () => void };
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const targets = active ? [active] : platforms;
  const titled = targets.filter(p => p.key !== 'instagram').map(p => platform(p.key).name);
  const key = active?.key;
  const count = targets.reduce<Post | undefined>((worst, p) =>
    !worst || p.text.length / limit(p.key) > worst.text.length / limit(worst.key) ? p : worst, undefined);
  const instagram = targets.find(p => p.key === 'instagram');
  const used = instagram ? hashtagCount(instagram.text) : 0;
  return <>
    {(active || titled.length > 0 || !targets.length) && <Field>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <FieldLabel htmlFor="title">{key === 'instagram' ? 'Opening line (optional)' : 'Title'}</FieldLabel>
        <span className={hint}>{!active && titled.length > 0 && `${titled.join(' and ')} · `}{fields.title.trim().length} / 100</span>
      </div>
      <Input id="title" value={fields.title} onChange={e => onChange({ title: e.target.value })} />
    </Field>}
    <Field>
      <div className="flex flex-wrap items-center justify-between gap-1">
        <FieldLabel htmlFor="caption">{key === 'youtube' ? 'Description' : 'Caption'}</FieldLabel>
        <span className="flex flex-wrap items-center gap-2"><span className={hint}>{targets.map(p => platform(p.key).name).join(', ')}</span>
          {rewriting && <RewriteMenu busy={busy} onBusy={setBusy} onText={rewriting.onText} onUndo={rewriting.onUndo} onError={setProblem} request={{
            platform: key ? platform(key).name : null, text: fields.body, disclosure: rewriting.disclosure,
            // Links and hashtags share the platform's limit with the caption.
            limit: Math.max(1, Math.min(5000, ...targets.map(p => limit(p.key) - p.text.length + p.fields.body.trim().length))),
          }} />}</span>
      </div>
      <InputGroup>
        <InputGroupTextarea id="caption" rows={4} placeholder="Write a caption…" readOnly={busy} value={fields.body} onChange={e => onChange({ body: e.target.value })} />
        <InputGroupAddon align="block-end" className="border-t max-sm:flex-wrap">
          <Hashtags key={key ?? SHARED} value={fields.hashtags} onChange={hashtags => onChange({ hashtags })} />
          <span className="flex justify-between gap-3 max-sm:w-full">
            {instagram && <InputGroupText title="Instagram’s limit" className={cn('font-normal tabular-nums', used > MAX_HASHTAGS && 'text-destructive')}>{used} of {MAX_HASHTAGS} hashtags</InputGroupText>}
            {count && <InputGroupText className={cn('font-normal tabular-nums', count.text.length > limit(count.key) && 'text-destructive')}>{count.text.length.toLocaleString()} / {limit(count.key).toLocaleString()}</InputGroupText>}
          </span>
        </InputGroupAddon>
      </InputGroup>
      {problem && <p role="alert" className="text-sm text-destructive">{problem}</p>}
    </Field>
    {customized && <Button variant="link" className="self-start px-0" onClick={reset}>{active ? 'Use shared copy' : 'Reset to defaults'}</Button>}
  </>;
}

function Products({ products, tipId, selected, onToggle }: {
  products: Product[]; tipId?: string; selected: string[]; onToggle: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  if (!products.length) return null;
  return <section className="border-t pt-5">
    <div className="flex items-center gap-3">
      <Tag size={21} className="hidden text-muted-foreground sm:block" />
      <div className="flex-1"><h2 className="font-[570]">Product links</h2><p className={hint}>Affiliate links include your brand disclosure.</p></div>
      <Button variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Done' : selected.length ? `${selected.length} linked` : <>Add products <Plus /></>}</Button>
    </div>
    {open && <ul className="mt-3 max-h-60 divide-y overflow-y-auto">
      {products.map(p => <li key={p.id} className="flex items-center gap-3 py-3">
        <Checkbox id={p.id} checked={selected.includes(p.id)} onCheckedChange={() => onToggle(p.id)} />
        <div className="min-w-0 flex-1"><Label htmlFor={p.id} className="block cursor-pointer truncate">{p.name}</Label>
          <a className="block truncate text-sm text-primary" href={p.link} target="_blank" rel="noreferrer">{p.link}</a></div>
        <span className={hint}>{tipId && p.tipIds.includes(tipId) ? 'In this video' : p.category}</span>
      </li>)}
    </ul>}
  </section>;
}
