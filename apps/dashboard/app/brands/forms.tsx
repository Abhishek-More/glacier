'use client';

import { Plus, X } from 'lucide-react';
import { useActionState, useState, useTransition } from 'react';
import { Message } from '../../components/bits';
import { Row } from '../../components/settings';
import { Button } from '../../components/ui/button';
import { Checkbox } from '../../components/ui/checkbox';
import { Input } from '../../components/ui/input';
import { Label } from '../../components/ui/label';
import { RadioGroup, RadioGroupPill } from '../../components/ui/radio-group';
import { Switch } from '../../components/ui/switch';
import { Textarea } from '../../components/ui/textarea';
import type { Brand } from '../../lib/brands';
import type { CommentSettings, Mode } from '../../lib/comments';
import { clockTime } from '../../lib/format';
import { saveComments } from '../comments/actions';
import { saveBrand } from './actions';

const Save = ({ pending, discard }: { pending: boolean; discard?: () => void }) => <div className="flex flex-wrap justify-end gap-2 px-3.5 py-3">
  {discard && <Button type="button" variant="outline" onClick={discard}>Discard changes</Button>}
  <Button type="submit" aria-busy={pending}>{pending ? 'Saving…' : 'Save changes'}</Button>
</div>;

/** What Compose fills in. Mount with the brand's version as key, so a save starts it over. `zone` names the workspace's, which the times are in. */
export function NewPosts({ brand, zone, editor }: { brand: Brand; zone: string; editor: boolean }) {
  const [times, setTimes] = useState(brand.times);
  const [caption, setCaption] = useState(brand.default_caption);
  const [hashtags, setHashtags] = useState(brand.hashtags);
  const [problem, setProblem] = useState('');
  const [pending, start] = useTransition();
  const dirty = times.join() !== brand.times.join() || caption !== brand.default_caption || hashtags !== brand.hashtags;
  const discard = () => { setTimes(brand.times); setCaption(brand.default_caption); setHashtags(brand.hashtags); setProblem(''); };
  return <form onSubmit={event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setProblem('');
    start(async () => setProblem(await saveBrand(form).catch(() => 'Save could not be confirmed. Reload the page before trying again.')));
  }}>
    <fieldset disabled={pending || !editor} className="min-w-0 divide-y">
      <input type="hidden" name="niche" value={brand.id} />
      <input type="hidden" name="version" value={brand.version} />
      <input type="hidden" name="times" value={times.join(',')} />
      <Row title="Posting times" detail={`Suggested when you schedule. ${zone[0].toUpperCase()}${zone.slice(1)}`}>
        <div className="flex flex-wrap items-center gap-2 @xl/main:justify-end">
          {times.map((time, i) => <div key={i} className="flex items-center rounded-md border border-input">
            <Input type="time" required aria-label={`Posting time, ${zone}`} className="w-auto border-0" value={time}
              onChange={e => setTimes(times.map((t, j) => i === j ? e.target.value : t))} />
            {editor && <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${time ? clockTime(time) : 'new time'}`}
              onClick={() => setTimes(times.filter((_, j) => j !== i))}><X /></Button>}
          </div>)}
          {!times.length && !editor && <span className="text-muted-foreground">None</span>}
          {editor && times.length < 24 && <Button type="button" variant="ghost" onClick={() => setTimes([...times, ''])}><Plus />Add</Button>}
        </div>
      </Row>
      <Row title={<label htmlFor="caption">Caption</label>}>
        <Textarea id="caption" name="default_caption" maxLength={1000} value={caption} onChange={e => setCaption(e.target.value)} placeholder="Added to every new post" className="min-h-0 @xl/main:max-w-90" rows={1} />
      </Row>
      <Row title={<label htmlFor="hashtags">Hashtags</label>}>
        <Input id="hashtags" name="hashtags" maxLength={300} value={hashtags} onChange={e => setHashtags(e.target.value)} placeholder="#hashtags" className="@xl/main:max-w-90" />
      </Row>
      {dirty && <Save pending={pending} discard={discard} />}
      <Message className="px-3.5 py-3">{problem}</Message>
    </fieldset>
  </form>;
}

const MODES: Record<Mode, string> = { off: 'Off', shadow: 'Preview', live: 'Live' };

/**
 * The settings all of a brand's channels share. `seen` names what they are now, for the server to check, and works as the key.
 * `differ` lists each channel's own while they aren't the same yet. `where` is the platforms that going live covers.
 */
export function Comments({ brand, settings, seen, differ, where, sorts, editor }: {
  brand: { id: string; name: string }; settings: CommentSettings; seen: string; differ: string | null; where: string; /** The plan lets AI pick replies. */ sorts: boolean; editor: boolean;
}) {
  const [result, run, pending] = useActionState(saveComments, null);
  const [mode, setMode] = useState(settings.mode);
  const [first, setFirst] = useState(settings.first);
  const [replies, setReplies] = useState(settings.replies);
  const [limit, setLimit] = useState(String(settings.limit));
  const changed = mode !== settings.mode || first !== settings.first || replies !== settings.replies || limit !== String(settings.limit);
  const discard = () => { setMode(settings.mode); setFirst(settings.first); setReplies(settings.replies); setLimit(String(settings.limit)); };
  return <form action={run}>
    <input type="hidden" name="brand" value={brand.id} />
    <input type="hidden" name="seen" value={seen} />
    <fieldset disabled={pending || !editor} className="min-w-0 divide-y">
      {differ && <div className="px-3.5 py-3 text-warning"><p className="font-medium">These channels have different settings</p>
        <p className="mt-0.5">{differ}. Saving gives them all the ones below.</p></div>}
      <Row title="Sending" detail="Live posts publicly. Preview only saves drafts.">
        <RadioGroup variant="pills" name="mode" disabled={!editor} value={mode} onValueChange={value => setMode(value as Mode)} aria-label="Sending" className="w-fit">
          {(['off', 'shadow', 'live'] as const).map(m => <RadioGroupPill key={m} value={m}>{MODES[m]}</RadioGroupPill>)}
        </RadioGroup>
      </Row>
      <Row title={<label htmlFor="first">First comment</label>} detail="Posted once on each new post.">
        <Switch id="first" name="first" disabled={!editor} checked={first} onCheckedChange={setFirst} />
      </Row>
      <Row title={<label htmlFor="replies">Automatic replies</label>} detail={sorts ? 'When off, comments wait for you in the inbox.' : 'Your plan answers exact keywords. Other comments wait for you in the inbox.'}>
        <Switch id="replies" name="replies" disabled={!editor} checked={replies} onCheckedChange={setReplies} />
      </Row>
      <Row title={<label htmlFor="limit">Daily limit</label>} detail="The most Glacier sends on each channel in a day.">
        <Input id="limit" type="number" name="limit" className="w-20" required min={1} max={500} step={1} value={limit} onChange={e => setLimit(e.target.value)} />
      </Row>
      {mode === 'live' && (settings.mode !== 'live') && <Label className="items-start px-3.5 py-3 leading-normal"><Checkbox name="authorize" required className="mt-0.5" />
        <span>I authorize public comments from {brand.name} on {where}.
          <span className="mt-0.5 block font-normal text-muted-foreground">Only new comments and posts count. Preview drafts are never sent. Channels you add to this brand later go live too.</span></span>
      </Label>}
      {editor && (changed || differ) && <Save pending={pending} discard={changed ? discard : undefined} />}
      <Message ok={result?.ok} className="px-3.5 py-3">{!result?.ok && result?.text}</Message>
    </fieldset>
  </form>;
}
