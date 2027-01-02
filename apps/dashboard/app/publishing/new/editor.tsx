import { CalendarDays, Check, ChevronDown, CircleAlert, CircleDashed, RotateCw } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { BrandMark, Message } from '../../../components/bits';
import { PlatformIcon } from '../../../components/platform-icon';
import { optionSummary } from '../../../components/post-options';
import { TikTokFields } from '../../../components/tiktok-fields';
import { YouTubeNotice } from '../../../components/youtube-notice';
import { Button } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupTextarea } from '@/components/ui/input-group';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { hasTitle, platform, zoneLabel } from '../../../lib/format';
import { captionLimit } from '../../../lib/hashtags';
import type { Tag } from '../../../lib/tags';
import { cn } from '../../../lib/utils';
import { Hashtags } from './hashtags';
import { Options } from './options';
import { account, hashtagCount, MAX_HASHTAGS, toBrand, toggle, type Brand, type Composed, type Known, type Post, type Problem, type Row } from './plan';
import { RewriteMenu } from './rewrite';
import { Stage } from './stage';
import { MAX_CHANNELS, NONE, SHARED, type Destination, type Fields } from './types';
import { timeLabel, WhenMenu } from './when';

/** The real select lies invisibly over whatever shows the choice. `loose` adds a way to post to channels no brand has. */
export function BrandSelect({ value, brands, loose, disabled, className, onChange, children }: {
  value: string; brands: Brand[]; loose?: boolean; disabled?: boolean; className?: string; onChange: (key: string) => void; children: React.ReactNode;
}) {
  return <span className={cn('relative flex min-w-0 items-center gap-2 rounded-md has-focus-visible:ring-3 has-focus-visible:ring-ring/50', className)}>
    {children}
    <select aria-label="Brand" value={value} disabled={disabled} onChange={e => onChange(e.target.value)} className="absolute inset-0 w-full cursor-pointer appearance-none opacity-0 disabled:cursor-default">
      <option value="" disabled>Choose a brand</option>
      {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
      {loose && <option value={NONE}>No brand</option>}
    </select>
  </span>;
}

/** An address for a file in this browser, until it is swapped or this goes away. */
function useAddress(file: File | null) {
  const [made, setMade] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setMade({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return made && made.file === file ? made.url : '';
}

/** Why a channel can't be chosen, or null. */
const barred = (channel: Destination, posted: string[]) => posted.includes(channel.id) ? 'Already has this video' : channel.disabled ? 'Turned off' : channel.reconnect ? 'Signed out' : null;

export type EditorProps = {
  row: Row; composed: Composed; problems: Problem[]; known: Known; tags: Tag[];
  /** When it goes out, and how to find the brand's other free times. */
  at?: number; free: () => number[];
  zone: string; home: string; now: number;
  /** Only where posting right away is a choice. */
  instant: boolean;
  canRewrite: boolean;
  /** Sent, or on its way. */
  locked: boolean;
  change: (patch: Partial<Row>) => void;
  onCoverBusy: (busy: boolean) => void;
  onRetry: () => void;
  onReplace?: () => void;
  children?: React.ReactNode;
};

/** One video: what it looks like, and everything about its posts. `children` go above the words. Give it a `key` of the row. */
export function Editor({ row, composed, problems, known, tags, at, free, zone, home, now, instant, canRewrite, locked, change, onCoverBusy, onRetry, onReplace, children }: EditorProps) {
  const { render, brand, channels, shared, posts, platforms, extras } = composed;
  const [split, setSplit] = useState(() => Object.keys(row.edits).some(key => key !== SHARED));
  const [tab, setTab] = useState(SHARED);
  const [shown, setShown] = useState('');
  // What AI last wrote in each tab, and the caption typed there before, if it had its own.
  const [rewrites, setRewrites] = useState<Record<string, { before?: string; after: string }>>({});
  const [length, setLength] = useState<{ src: string; seconds: number } | null>(null);
  const local = useAddress(row.file);
  const { source, edits } = row;
  const src = local || (source?.kind === 'upload' ? source.path : render?.preview ?? '');
  const active = split ? platforms.find(p => p.key === tab) : undefined;
  const current = active?.key ?? SHARED;
  const fields = active?.fields ?? shared;
  const preview = active ?? platforms.find(p => p.key === shown) ?? platforms[0];
  const posted = render?.postedTo ?? [];
  const tiktoks = posts.filter(p => p.key === 'tiktok');
  const of = (field: Problem['field']) => problems.filter(p => p.field === field && !p.missing);

  const edit = (patch: Partial<Fields>) => change({ edits: { ...edits, [current]: { ...edits[current], ...patch } } });
  function without(key: string) {
    const { [key]: _, ...rest } = edits;
    return rest;
  }
  function undoRewrite() {
    const { before } = rewrites[current];
    if (before !== undefined) return edit({ body: before });
    const { body: _, ...own } = edits[current] ?? {};
    change({ edits: Object.keys(own).length ? { ...edits, [current]: own } : without(current) });
  }

  const loose = known.destinations.some(d => d.brandId === null) || row.brandKey === NONE;
  // A brand has one channel on each platform. Only channels without a brand can be many, and need their names.
  const named = new Set(channels.map(c => platform(c.identifier).key)).size < channels.length;
  return <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain @4xl/main:flex-row @4xl/main:overflow-hidden">
    <div className="flex shrink-0 flex-col border-b bg-card p-4 @4xl/main:w-[51%] @4xl/main:overflow-y-auto @4xl/main:border-r @4xl/main:border-b-0 @4xl/main:px-8 @4xl/main:py-5">
      <Stage src={src} onSeconds={seconds => setLength({ src, seconds })} name={shared.title || 'Your video'} posts={platforms} shown={preview}
        onShow={key => { setShown(key); if (active) setTab(key); }} cover={row.cover} onCover={cover => change({ cover })} onCoverBusy={onCoverBusy} onReplace={onReplace} locked={locked} />
    </div>

    <div className="min-w-0 flex-1 @4xl/main:overflow-y-auto @4xl/main:overscroll-contain">
      <div inert={locked} className="mx-auto flex max-w-2xl flex-col gap-5 px-4 py-5 @4xl/main:px-8 @4xl/main:py-6">
        {children}
        {row.note && <p role="status" className="rounded-lg bg-muted px-4 py-3">{row.note}</p>}
        {row.uploadError && <Message boxed className="flex items-center gap-3 py-2 pr-2"><span className="flex-1">{row.uploadError}</span><Button variant="outline" onClick={onRetry}><RotateCw />Try again</Button></Message>}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <BrandSelect value={row.brandKey} brands={render ? known.brands.filter(b => b.id === render.brandId) : known.brands} loose={loose && !render} className={cn('mr-auto h-(--control)', !row.brandKey && 'border border-input px-2.5')} onChange={key => change(toBrand(row, key, known.destinations))}>
            {brand ? <BrandMark brand={brand} /> : <CircleDashed size={16} className="text-muted-foreground" aria-hidden />}
            <span className={cn('truncate font-medium', !row.brandKey && 'text-muted-foreground')}>{brand?.name ?? (row.brandKey === NONE ? 'No brand' : 'Choose a brand')}</span>
            <ChevronDown size={14} className="shrink-0 text-muted-foreground" aria-hidden />
          </BrandSelect>
          <div role="group" aria-label="Channels" className="flex flex-wrap gap-1.5">
            {channels.map(channel => {
              const why = barred(channel, posted), on = posts.some(p => p.channel === channel), { name } = platform(channel.identifier);
              return <Button key={channel.id} variant={on ? 'secondary' : 'ghost'} aria-pressed={on} disabled={!!why || (!on && posts.length >= MAX_CHANNELS)}
                aria-label={`${name}, ${account(channel)}${why ? `. ${why}` : ''}`} title={`${name}, ${account(channel)}${why ? `. ${why}` : ''}`}
                className={cn('min-w-9', !on && 'opacity-50')} onClick={() => change(toggle(row, channel))}>
                <PlatformIcon identifier={channel.identifier} size={16} />{named && <span className="max-w-36 truncate">{account(channel)}</span>}
              </Button>;
            })}
            {row.brandKey && !channels.length && <Link href={brand ? `/brands/${brand.id}` : '/brands'} className="font-medium text-primary hover:underline">Connect a channel</Link>}
          </div>
        </div>
        <Message>{of('brand').map(p => p.text).join(' ')}</Message>

        {split && <div className="flex flex-wrap items-center gap-2">
          <Tabs value={current} onValueChange={value => setTab(String(value))}><TabsList aria-label="Text for" className="flex-wrap">
            <TabsTrigger value={SHARED}>All</TabsTrigger>
            {platforms.map(({ key }) => <TabsTrigger key={key} value={key}><PlatformIcon identifier={key} size={16} />{platform(key).name}
              {edits[key] && <span className="size-1.5 rounded-full bg-muted-foreground" title="Has its own text" />}</TabsTrigger>)}
          </TabsList></Tabs>
          {active && edits[current] && <Button variant="ghost" className="ml-auto" onClick={() => change({ edits: without(current) })}>Use the shared text</Button>}
        </div>}

        {/* A new one for each tab, so a rewrite that arrives late can't land in another. */}
        <Words key={current} fields={fields} active={active} platforms={platforms} title={of('title')} caption={of('caption')} onChange={edit}
          rewriting={canRewrite ? {
            disclosure: brand?.disclosure ?? '',
            onText(after) {
              setRewrites(all => ({ ...all, [current]: { before: edits[current]?.body, after } }));
              edit({ body: after });
            },
            // Other tabs may read the shared caption, so each remembers its own.
            onUndo: rewrites[current]?.after === fields.body ? undoRewrite : undefined,
          } : undefined} />

        <Field>
          <Label text="When" htmlFor="when" detail={zoneLabel(zone)} />
          <WhenMenu at={at} picked={row.at !== null} free={free} zone={zone} home={home} now={now} className="w-(--anchor-width) min-w-72"
            onPick={next => change({ at: next, now: false, notes: { ...row.notes, time: undefined } })}
            instantly={instant ? { on: row.now, pick: () => change({ now: true }) } : undefined}
            repeat={render ? undefined : { value: row.repeat, onChange: repeat => change({ repeat }) }}
            trigger={<Button id="when" variant="outline" className="h-(--control-lg) justify-start gap-2 bg-transparent font-normal md:text-base" />}>
            <CalendarDays className="text-muted-foreground" />
            {row.now ? 'Now' : at === undefined ? <span className="text-muted-foreground">Pick a time</span> : timeLabel(at, zone, now)}
            <span className="truncate text-sm text-muted-foreground">{row.now ? 'Within a minute or two' : row.repeat && !render ? `Repeats, ${row.repeat.times} times` : at !== undefined && row.at === null ? 'Next free time' : ''}</span>
            <ChevronDown className="ml-auto text-muted-foreground" />
          </WhenMenu>
          <Message>{of('when').map(p => p.text).join(' ')}</Message>
        </Field>

        {tiktoks.length > 0 && <section aria-label="TikTok">
          <h2 className="mb-1.5 font-medium">TikTok</h2>
          {tiktoks.length > 1 ? <p className="text-muted-foreground">Each of these channels gets a TikTok draft. To post directly, choose only one TikTok channel.</p>
            : <TikTokFields key={tiktoks[0].channel.id} channel={tiktoks[0].channel.id} value={row.options.tiktok} onChange={tiktok => change({ options: { ...row.options, tiktok } })}
              madeWithAi={extras.madeWithAi} onMadeWithAi={ai => change({ ai })} seconds={length?.src === src ? length.seconds : null}
              // Any change also clears why sending failed, so only tell what is new.
              onLimit={why => { if (why !== row.tiktokLimit) change({ tiktokLimit: why }); }} disabled={locked} />}
        </section>}

        <div><Options row={row} composed={composed} products={known.products} tags={tags} change={change} split={split} onSplit={() => {
          // Closing the tabs keeps what each platform says of its own.
          setSplit(!split);
          setTab(preview?.key ?? SHARED);
        }} /></div>

        {channels.length > 0 && <section>
          <h2 className="mb-1.5 font-medium">What goes out</h2>
          <ul>{channels.map(channel => {
            const post = posts.find(p => p.channel === channel), key = platform(channel.identifier).key, why = barred(channel, posted);
            const wrong = problems.find(p => p.platform === key && !p.missing);
            return <li key={channel.id} className="flex min-h-9 items-center gap-3 border-t py-1.5">
              <PlatformIcon identifier={channel.identifier} size={16} />
              <span className={cn('max-w-40 truncate font-medium', !post && 'text-muted-foreground')}>{account(channel)}</span>
              {row.pending ? <><span className="flex-1" /><span className="text-muted-foreground">Not confirmed</span><CircleDashed size={14} className="text-muted-foreground" aria-hidden /></>
                : !post ? <><span className="flex-1" />{channel.reconnect && !channel.disabled ? <Link href={brand ? `/brands/${brand.id}` : '/brands'} className="font-medium text-primary hover:underline">Reconnect</Link> : <span className="text-muted-foreground">{why ?? 'Left out'}</span>}</>
                : wrong ? <><span className="min-w-0 flex-1 truncate text-destructive" title={wrong.text}>{wrong.text}</span><CircleAlert size={14} className="shrink-0 text-destructive" aria-hidden /></>
                : <><span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {/* TikTok takes no text with a draft. */}
                  {key === 'tiktok' && !extras.options.tiktok ? 'Only the video' : contents(post, !!edits[key])}</span>
                  <span className="truncate text-muted-foreground max-md:hidden">{optionSummary(key, extras)}</span><Check size={14} className="shrink-0 text-muted-foreground" aria-hidden /></>}
            </li>;
          })}</ul>
          {posts.some(p => p.key === 'youtube') && <YouTubeNotice className="border-t pt-2.5" />}
        </section>}
      </div>
    </div>
  </div>;
}

/** 'Title, caption, 3 hashtags' */
function contents({ key, fields, caption, text }: Post, own: boolean) {
  const tags = hashtagCount(text);
  const words = [hasTitle(key) && fields.title.trim() && 'title', caption && (key === 'youtube' ? 'description' : 'caption'), tags > 0 && `${tags} ${tags === 1 ? 'hashtag' : 'hashtags'}`, own && 'its own text'].filter(Boolean).join(', ');
  return words ? words[0].toUpperCase() + words.slice(1) : 'Only the video';
}

function Label({ text, htmlFor, detail, over }: { text: string; htmlFor: string; detail?: string; over?: boolean }) {
  return <div className="flex items-center justify-between gap-2"><FieldLabel htmlFor={htmlFor}>{text}</FieldLabel><span className={cn('text-xs text-muted-foreground tabular-nums', over && 'text-destructive')}>{detail}</span></div>;
}

function Words({ fields, active, platforms, title, caption, onChange, rewriting }: {
  fields: Fields; active?: Post; platforms: Post[]; title: Problem[]; caption: Problem[]; onChange: (change: Partial<Fields>) => void;
  /** Missing without an OpenAI key. */
  rewriting?: { disclosure: string; onText: (text: string) => void; onUndo?: () => void };
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const targets = active ? [active] : platforms;
  const titled = targets.filter(p => hasTitle(p.key));
  const key = active?.key;
  const opening = !!active && !hasTitle(active.key);
  const tightest = targets.reduce<Post | undefined>((worst, p) =>
    !worst || p.text.length / captionLimit(p.key) > worst.text.length / captionLimit(worst.key) ? p : worst, undefined);
  const instagram = targets.find(p => p.key === 'instagram');
  const used = instagram ? hashtagCount(instagram.text) : 0;
  const limit = tightest && captionLimit(tightest.key);
  const wrong = caption.filter(p => !active || p.platform === key);
  return <>
    {(active || titled.length > 0 || !targets.length) && <Field>
      <Label text={opening ? 'Opening line' : 'Title'} htmlFor="title" over={fields.title.trim().length > 100}
        detail={`${!active && titled.length < targets.length && titled.length ? `${titled.map(p => platform(p.key).name).join(' and ')}, ` : ''}${fields.title.trim().length} of 100`} />
      <Input id="title" className="h-(--control-lg) md:text-base" placeholder={opening ? 'Optional' : undefined} aria-invalid={title.length > 0 || undefined} value={fields.title} onChange={e => onChange({ title: e.target.value })} />
      <Message>{title.filter(p => !active || p.platform === key).map(p => p.text).join(' ')}</Message>
    </Field>}
    <Field>
      <Label text={key === 'youtube' ? 'Description' : 'Caption'} htmlFor="caption" over={wrong.length > 0}
        detail={tightest && limit ? used > MAX_HASHTAGS ? `${used} of ${MAX_HASHTAGS} hashtags on Instagram` : `${tightest.text.length.toLocaleString('en-US')} of ${limit.toLocaleString('en-US')}` : undefined} />
      {/* Rewrite can be off while the field isn't. */}
      <InputGroup className={cn('has-disabled:[&:not(:has([popover]_:disabled))]:bg-transparent has-disabled:[&:not(:has([popover]_:disabled))]:opacity-100 dark:has-disabled:[&:not(:has([popover]_:disabled))]:bg-input/30', wrong.length > 0 && 'border-destructive')}>
        <InputGroupTextarea id="caption" rows={3} className="max-h-80 md:text-base" placeholder="Write a caption…" readOnly={busy} value={fields.body} onChange={e => onChange({ body: e.target.value })} />
        <InputGroupAddon align="block-end" className="items-end border-t">
          <Hashtags key={key} value={fields.hashtags} onChange={hashtags => onChange({ hashtags })} />
          {rewriting && <RewriteMenu busy={busy} onBusy={setBusy} onText={rewriting.onText} onUndo={rewriting.onUndo} onError={setProblem} request={{
            platform: key ? platform(key).name : null, text: fields.body, disclosure: rewriting.disclosure,
            // Links and hashtags share the platform's limit with the caption.
            limit: Math.max(1, Math.min(5000, ...targets.map(p => captionLimit(p.key) - p.text.length + p.fields.body.trim().length))),
          }} />}
        </InputGroupAddon>
      </InputGroup>
      <Message>{problem || wrong.map(p => p.text).join(' ')}</Message>
    </Field>
  </>;
}
