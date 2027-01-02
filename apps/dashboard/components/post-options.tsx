'use client';

import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { count, platform } from '../lib/format';
import type { PostOptions } from '../lib/post-options';
import type { TikTok } from '../lib/post-rules';
import { cn } from '../lib/utils';
import { Message } from './bits';
import { ChipField } from './chip-field';
import { PlatformIcon } from './platform-icon';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Label } from './ui/label';
import { NativeSelect, NativeSelectOption } from './ui/native-select';
import { Switch } from './ui/switch';

export type Extras = { visibility: 'public' | 'unlisted' | 'private'; madeWithAi: boolean; options: PostOptions };

export const VISIBILITY: Record<Extras['visibility'], string> = { public: 'Public', unlisted: 'Unlisted', private: 'Private' };
/** TikTok's choices of who can see a post, in the order they're shown. TikTok wants none chosen at first. */
export const TIKTOK_PRIVACY: Record<TikTok['privacy'], string> = {
  '': 'Choose who can see it', PUBLIC_TO_EVERYONE: 'Everyone', FOLLOWER_OF_CREATOR: 'Followers', MUTUAL_FOLLOW_FRIENDS: 'Friends', SELF_ONLY: 'Only me',
};
/** The box option rows stack in. */
export const OPTION_BOX = 'divide-y overflow-hidden rounded-lg border bg-card';
const ROW = 'flex min-h-11 w-full items-center gap-3 px-3.5 py-2.5 text-left';

/** What a platform's row says while closed. */
export function optionSummary(key: string, { visibility, madeWithAi, options: { collaborators = [], keywords = [], feed, notify, kids, tiktok } }: Extras) {
  if (key === 'instagram') return [
    feed === false ? 'Not in feed' : 'Shown in feed', collaborators.length > 0 && `with ${collaborators.map(name => `@${name}`).join(' and ')}`,
    madeWithAi && 'made with AI',
  ].filter(Boolean).join(', ');
  if (key === 'youtube') return [
    VISIBILITY[visibility], keywords.length > 0 && count(keywords.length, 'tag'),
    notify === false && 'subscribers not notified', kids && 'made for kids', madeWithAi && 'made with AI',
  ].filter(Boolean).join(', ');
  if (key === 'tiktok') return tiktok ? [
    TIKTOK_PRIVACY[tiktok.privacy], tiktok.comments && 'comments on', tiktok.duet && 'Duet on', tiktok.stitch && 'Stitch on',
    tiktok.promotes?.includes('partner') ? 'paid partnership' : tiktok.promotes?.includes('self') && 'promotional content', madeWithAi && 'made with AI',
  ].filter(Boolean).join(', ') : 'Sent as a TikTok draft';
  return 'Public';
}

/** One line of an OPTION_BOX: what is set, and the fields to change it when opened. Without fields it only tells. */
export function OptionRow({ icon, name, summary, muted, children }: {
  icon: React.ReactNode; name: string; summary: string;
  /** Nothing is set yet. */
  muted?: boolean; children?: React.ReactNode;
}) {
  const line = <>
    <span className="grid size-5 shrink-0 place-items-center text-muted-foreground">{icon}</span>
    <span className="w-[104px] shrink-0 font-medium">{name}</span>
    <span className={cn('min-w-0 flex-1 truncate group-data-panel-open:invisible', muted && 'text-muted-foreground')} title={summary}>{summary}</span>
  </>;
  if (!children) return <div className={ROW}>{line}</div>;
  return <Collapsible>
    <CollapsibleTrigger className={cn(ROW, 'group hover:bg-muted/50 focus-ring focus-visible:ring-inset data-panel-open:bg-muted/50')}>
      {line}<ChevronDown size={16} aria-hidden className="shrink-0 text-muted-foreground group-data-panel-open:rotate-180" />
    </CollapsibleTrigger>
    <CollapsibleContent className="@container bg-muted/50 px-3.5 pt-1 pb-4">{children}</CollapsibleContent>
  </Collapsible>;
}

/** A platform's own settings as one row. Stack rows in an OPTION_BOX. */
export function PlatformOptions({ identifier, value, onChange, disabled }: {
  identifier: string; value: Extras; onChange: (value: Extras) => void; disabled?: boolean;
}) {
  const { key, name } = platform(identifier);
  return <OptionRow icon={<PlatformIcon identifier={identifier} size={16} />} name={name} summary={optionSummary(key, value)}>
    {hasOptions(identifier) && <PlatformFields identifier={identifier} value={value} onChange={onChange} disabled={disabled} />}
  </OptionRow>;
}

/** Whether a platform has settings of its own. */
export const hasOptions = (identifier: string) => ['instagram', 'youtube'].includes(platform(identifier).key);

/** The fields themselves. They lie side by side where the `@container` around them is wide enough. */
export function PlatformFields({ identifier, value, onChange, disabled }: {
  identifier: string; value: Extras; onChange: (value: Extras) => void; disabled?: boolean;
}) {
  const { key, name } = platform(identifier);
  const { options } = value;
  // An undefined key isn't stored, so a setting put back to its default leaves nothing behind.
  const set = (change: PostOptions) => onChange({ ...value, options: { ...options, ...change } });
  const ai = <Toggle label="Made with AI" hint={`${name} may show a label on the post.`} checked={value.madeWithAi} disabled={disabled}
    onChange={madeWithAi => onChange({ ...value, madeWithAi })} />;
  if (key === 'instagram') return <div className="grid gap-4 @lg:grid-cols-2 @lg:gap-6">
    <Chips label="Collaborators" placeholder="Add a username" prefix="@" value={options.collaborators ?? []} split={/[\s,]+/} disabled={disabled}
      hint="Up to 3 accounts, each invited to share this reel."
      clean={text => text.replace(/^@+/, '').toLowerCase()}
      problem={list => list.length > 3 ? 'Instagram takes up to 3 collaborators.' : list.some(name => !/^[\w.]{1,30}$/.test(name)) ? 'Usernames only have letters, numbers, periods and underscores.' : ''}
      onChange={list => set({ collaborators: list.length ? list : undefined })} />
    <div className="flex flex-col gap-3">
      <Toggle label="Also show in feed" checked={options.feed !== false} disabled={disabled} onChange={on => set({ feed: on ? undefined : false })} />
      {ai}
    </div>
  </div>;
  if (key !== 'youtube') return null;
  return <div className="grid gap-4 @lg:grid-cols-2 @lg:gap-6">
    <div className="flex min-w-0 flex-col gap-4">
      <Label className="flex-col items-start gap-1.5">Visibility
        <NativeSelect value={value.visibility} disabled={disabled} onChange={e => onChange({ ...value, visibility: e.target.value as Extras['visibility'] })}>
          {Object.entries(VISIBILITY).map(([id, text]) => <NativeSelectOption key={id} value={id}>{text}</NativeSelectOption>)}
        </NativeSelect>
      </Label>
      <Chips label="YouTube tags" placeholder="Add a tag" value={options.keywords ?? []} split={/[,\n]+/} disabled={disabled}
        hint="They help people search. Viewers don’t see them."
        clean={text => text.replace(/[<>]/g, '').replace(/^#+/, '').trim().replace(/\s+/g, ' ')}
        // The same sum as lib/post-options.ts, which would bring zod to the browser.
        problem={list => list.some(tag => tag.length > 100) ? 'Keep each tag to 100 characters.' : list.length > 50 || list.join('","').length > 498 ? 'YouTube takes no more tags than this.' : ''}
        onChange={list => set({ keywords: list.length ? list : undefined })} />
    </div>
    <div className="flex flex-col gap-3">
      <Toggle label="Notify subscribers" checked={options.notify !== false} disabled={disabled} onChange={on => set({ notify: on ? undefined : false })} />
      <Toggle label="Made for kids" hint="YouTube turns off comments on these." checked={!!options.kids} disabled={disabled} onChange={on => set({ kids: on || undefined })} />
      {ai}
    </div>
  </div>;
}

export function Toggle({ label, hint, checked, disabled, onChange }: { label: string; hint?: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return <Label className="items-start justify-between gap-4">
    <span>{label}{hint && <span className="mt-1 block text-sm font-normal text-muted-foreground">{hint}</span>}</span>
    <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} />
  </Label>;
}

/** A list typed as removable chips. Enter, a comma or leaving the field adds what was typed; what can't be added stays there to fix. */
function Chips({ label, hint, placeholder, prefix = '', value, split, clean, problem, disabled, onChange }: {
  label: string; hint: string; placeholder: string; prefix?: string; value: string[]; split: RegExp; clean: (text: string) => string;
  /** Why this list can't be, or ''. */
  problem: (list: string[]) => string; disabled?: boolean; onChange: (list: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  function add(text: string) {
    const known = new Set(value.map(v => v.toLowerCase()));
    const added = text.split(split).map(clean).filter(v => v && !known.has(v.toLowerCase()) && known.add(v.toLowerCase()));
    const why = added.length ? problem([...value, ...added]) : '';
    setError(why);
    setDraft(why ? text.replace(/[\s,]+$/, '') : '');
    if (added.length && !why) onChange([...value, ...added]);
  }
  return <div className="flex min-w-0 flex-col gap-1.5">
    <Label className="flex-col items-stretch gap-1.5">{label}
      <span className="flex flex-wrap items-center gap-1.5 rounded-lg border border-input bg-background px-1.5 py-1 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <ChipField label={label} placeholder={placeholder} chips={value.map(item => `${prefix}${item}`)} draft={draft} disabled={disabled} invalid={!!error}
          onDraft={text => {
            setError('');
            if (split.test(text)) add(text);
            else setDraft(text);
          }}
          onAdd={() => add(draft)}
          onRemove={index => {
            setError('');
            onChange(value.filter((_, i) => i !== index));
          }} />
      </span>
    </Label>
    {error ? <Message>{error}</Message> : <p className="text-muted-foreground">{hint}</p>}
  </div>;
}
