'use client';

import type { TikTokCreator } from '@glacier/publisher';
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { clock } from '../lib/format';
import type { TikTok } from '../lib/post-rules';
import { Status } from './bits';
import { Avatar } from './client';
import { TIKTOK_PRIVACY, Toggle } from './post-options';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Label } from './ui/label';
import { NativeSelect, NativeSelectOption } from './ui/native-select';
import { RadioGroup, RadioGroupPill } from './ui/radio-group';

const KINDS = [
  ['self', 'Your brand', 'It promotes yourself or your own business.'],
  ['partner', 'Branded content', 'It promotes another brand or a third party.'],
] as const;
const INTERACTIONS = [['comments', 'Allow comments'], ['duet', 'Allow Duet'], ['stitch', 'Allow Stitch']] as const;
const LINK = 'font-medium text-primary hover:underline';

/** Like getJson(), but keeps the words of a refusal, which say what to do. */
async function loadCreator(channel: string, signal: AbortSignal): Promise<TikTokCreator> {
  const response = await fetch(`/publishing/tiktok?${new URLSearchParams({ channel })}`, { signal });
  if (response.ok) return response.json();
  const answer: { error?: string } | null = await response.json().catch(() => null);
  throw new Error(answer?.error, { cause: response.status });
}

/**
 * How a video goes out on TikTok: as a draft for the TikTok app, or directly. What the direct form shows and says is required
 * by TikTok, which checks it before it lets an app post: https://developers.tiktok.com/doc/content-sharing-guidelines
 */
export function TikTokFields({ channel, value, onChange, madeWithAi, onMadeWithAi, seconds, onLimit, disabled }: {
  /** The account id of the TikTok channel. */
  channel: string;
  /** Missing: goes to the TikTok app as a draft. */
  value: TikTok | undefined;
  onChange: (value: TikTok | undefined) => void;
  madeWithAi: boolean; onMadeWithAi: (on: boolean) => void;
  /** The video's length, once known. */
  seconds: number | null;
  /** Why TikTok won't take a direct post right now (too long, daily limit, signed out), or ''. */
  onLimit: (why: string) => void;
  disabled?: boolean;
}) {
  const direct = !!value;
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['tiktok', channel], queryFn: ({ signal }) => loadCreator(channel, signal), enabled: direct,
    // The account's settings and its daily limit change, so an earlier answer never counts.
    gcTime: 0,
  });
  const failed = direct && !isFetching && error ? (error.cause ? error.message : '') || 'This TikTok account couldn’t be loaded. Try again.' : '';
  const creator = direct && !isFetching && !error ? data : undefined;
  const limit = failed || (!creator || !value ? ''
    : seconds !== null && seconds > creator.seconds ? `Videos on this TikTok account can be up to ${clock(creator.seconds)} long. Choose a shorter one.`
      : value.privacy && !creator.privacy.includes(value.privacy) ? `This TikTok account no longer offers “${TIKTOK_PRIVACY[value.privacy]}”. Choose again who can see it.` : '');
  useEffect(() => {
    onLimit(limit);
    // Only when the text changes: the parent makes a new function every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [limit, channel]);

  return <div className="@container flex flex-col gap-4">
    <RadioGroup variant="pills" aria-label="How it goes out on TikTok" value={direct ? 'direct' : 'draft'} disabled={disabled}
      onValueChange={way => onChange(way === 'direct' ? { privacy: '' } : undefined)}>
      <RadioGroupPill value="draft">Send as a TikTok draft</RadioGroupPill>
      <RadioGroupPill value="direct">Post directly</RadioGroupPill>
    </RadioGroup>
    {!direct && <p className="text-muted-foreground">The video arrives in the TikTok inbox of this account, where you add sounds, write the caption and post it. TikTok takes no caption with a draft, and keeps at most 5 unfinished drafts a day.</p>}
    {direct && !creator && !failed && <p role="status" className="text-muted-foreground">Asking TikTok what this account allows…</p>}
    {limit && <div className="flex flex-col items-start gap-3">
      <Status tone="danger" wrap>{limit}</Status>
      {failed && <Button variant="outline" disabled={disabled} onClick={() => refetch()}>Try again</Button>}
    </div>}
    {creator && value && <Direct creator={creator} value={value} onChange={onChange} madeWithAi={madeWithAi} onMadeWithAi={onMadeWithAi} disabled={disabled} />}
  </div>;
}

function Direct({ creator, value, onChange, madeWithAi, onMadeWithAi, disabled }: {
  creator: TikTokCreator; value: TikTok; onChange: (value: TikTok) => void; madeWithAi: boolean; onMadeWithAi: (on: boolean) => void; disabled?: boolean;
}) {
  const { privacy, promotes } = value;
  const partner = !!promotes?.includes('partner');
  // An undefined key isn't stored, so a switch turned off leaves nothing behind.
  const set = (change: Partial<TikTok>) => onChange({ ...value, ...change });
  function promote(kind: 'self' | 'partner', on: boolean) {
    const next = KINDS.map(([id]) => id).filter(id => id === kind ? on : promotes?.includes(id));
    // Branded content can't be private, and only a person may pick something else.
    set({ promotes: next, privacy: next.includes('partner') && privacy === 'SELF_ONLY' ? '' : privacy });
  }
  return <>
    <div className="flex min-w-0 items-center gap-2.5">
      <Avatar src={creator.picture} name={creator.nickname} />
      <p className="min-w-0 wrap-anywhere">Posts to <span className="font-medium">{creator.nickname}</span> <span className="text-muted-foreground">@{creator.username}</span></p>
    </div>
    <div className="grid gap-4 @lg:grid-cols-2 @lg:gap-6">
      <div className="flex min-w-0 flex-col gap-3">
        <Label className="flex-col items-start gap-1.5">Who can see it
          <NativeSelect value={creator.privacy.includes(privacy) ? privacy : ''} disabled={disabled} onChange={e => set({ privacy: e.target.value as TikTok['privacy'] })}>
            {Object.entries(TIKTOK_PRIVACY).filter(([id]) => !id || creator.privacy.includes(id)).map(([id, text]) =>
              <NativeSelectOption key={id} value={id} disabled={partner && id === 'SELF_ONLY'}>{text}</NativeSelectOption>)}
          </NativeSelect>
        </Label>
        {partner && <p className="text-muted-foreground">Branded content visibility cannot be set to private.</p>}
        {INTERACTIONS.map(([id, label]) => <Toggle key={id} label={label} hint={creator[id] ? undefined : 'Turned off in this account’s TikTok settings.'}
          checked={creator[id] && !!value[id]} disabled={disabled || !creator[id]} onChange={on => set({ [id]: on || undefined })} />)}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <Toggle label="This video promotes something" hint="Turn this on if it promotes yourself, a third party, or both in exchange for something of value."
          checked={!!promotes} disabled={disabled} onChange={on => set({ promotes: on ? [] : undefined })} />
        {promotes && <>
          {KINDS.map(([id, label, hint]) => <Label key={id} className="items-start leading-normal">
            <Checkbox className="mt-0.5" checked={promotes.includes(id)} disabled={disabled} onCheckedChange={on => promote(id, on)} />
            <span>{label}<span className="block font-normal text-muted-foreground">{hint}</span></span>
          </Label>)}
          <p role="status" className={promotes.length ? 'text-muted-foreground' : 'text-warning'}>{promotes.length
            ? `Your video will be labeled as '${partner ? 'Paid partnership' : 'Promotional content'}'.`
            : 'You need to indicate if your content promotes yourself, a third party, or both.'}</p>
        </>}
        <Toggle label="Made with AI" hint="TikTok may show a label on the post." checked={madeWithAi} disabled={disabled} onChange={onMadeWithAi} />
      </div>
    </div>
    <div className="flex flex-col gap-1 text-muted-foreground">
      <p>By posting, you agree to TikTok’s {partner && <><a href="https://www.tiktok.com/legal/page/global/bc-policy/en" target="_blank" rel="noreferrer" className={LINK}>Branded Content Policy</a> and </>}
        <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer" className={LINK}>Music Usage Confirmation</a>.</p>
      <p>Once it’s posted, it may take a few minutes to show on the profile.</p>
    </div>
  </>;
}
