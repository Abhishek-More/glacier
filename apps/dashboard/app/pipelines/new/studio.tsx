'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useId, useState } from 'react';
import { Status, type Tone } from '../../../components/bits';
import { LocalTime } from '../../../components/client';
import { Button } from '@/components/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOptGroup, NativeSelectOption } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import { ago } from '../../../lib/format';
import type { Draft, Tip } from '../../../lib/studio';
import { cn } from '../../../lib/utils';
import { createScript, generateVideo, retryScript, retryVideo, unlock } from './actions';

type Action = (previous: string, form: FormData) => Promise<string>;

function Submit({ pending, primary, children }: { pending: boolean; primary?: boolean; children: React.ReactNode }) {
  return (
    <Button type="submit" variant={primary ? 'default' : 'outline'} disabled={pending} aria-busy={pending} className="w-fit">
      {pending && <LoaderCircle className="animate-spin" aria-hidden />}
      {children}
    </Button>
  );
}

/** One-button form posting hidden fields; disabled while the action runs so it can't be sent twice. */
function Act({ action, fields, primary, children }: { action: Action; fields: Record<string, string>; primary?: boolean; children: React.ReactNode }) {
  const [error, run, pending] = useActionState(action, '');
  return (
    <form action={run} className="flex flex-col gap-1.5">
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <Submit pending={pending} primary={primary}>{children}</Submit>
      <FieldError>{error}</FieldError>
    </form>
  );
}

/** Password form for the site-wide session. `inline` is the compact bar used by <Access/>. */
export function Unlock({ inline }: { inline?: boolean }) {
  const [error, run, pending] = useActionState(unlock, '');
  const id = useId();
  if (inline) return (
    <form action={run} className="flex flex-wrap items-center gap-2">
      <Input name="password" type="password" required autoComplete="current-password" aria-label="Password" placeholder="Password"
        className="w-full sm:w-48" />
      <Submit pending={pending} primary>Unlock</Submit>
      <FieldError className="w-full">{error}</FieldError>
    </form>
  );
  return (
    <form action={run} className="flex flex-col gap-3 px-5 py-5">
      <Field>
        <FieldLabel htmlFor={id}>Password</FieldLabel>
        <Input id={id} name="password" type="password" required autoComplete="current-password" />
      </Field>
      <FieldError>{error}</FieldError>
      <Submit pending={pending} primary>Unlock</Submit>
    </form>
  );
}

export function RequestForm({ tips }: { tips: Tip[] }) {
  const [error, run, pending] = useActionState(createScript, '');
  const [tipId, setTipId] = useState(tips[0]?.id ?? '');
  if (!tips.length) return <p className="px-5 py-6 text-muted-foreground">No approved tips yet. Approve a tip first, then come back to write its script.</p>;
  const tip = tips.find(t => t.id === tipId) ?? tips[0];
  const niches = [...new Set(tips.map(t => t.niche))];
  return (
    <form action={run} className="flex flex-col gap-4 px-5 py-5">
      <Field>
        <FieldLabel htmlFor="request-tip">Approved tip</FieldLabel>
        <NativeSelect id="request-tip" name="tipId" required value={tip.id} onChange={e => setTipId(e.target.value)} className="w-full">
          {niches.map(niche => (
            <NativeSelectOptGroup key={niche} label={niche}>
              {tips.filter(t => t.niche === niche).map(t => <NativeSelectOption key={t.id} value={t.id}>{t.mistake}</NativeSelectOption>)}
            </NativeSelectOptGroup>
          ))}
        </NativeSelect>
      </Field>
      {tip && (
        <div className="rounded-lg bg-muted px-3 py-2.5">
          <p className="text-xs text-muted-foreground">{tip.niche} · the fix</p>
          <p>{tip.fix}</p>
        </div>
      )}
      <Field>
        <FieldLabel htmlFor="request-brief">Creative angle <span className="font-normal text-muted-foreground">(optional)</span></FieldLabel>
        <Textarea id="request-brief" name="brief" maxLength={500} rows={3}
          placeholder="e.g. Open on the fall, then explain the fix like a coach who's tired of watching it." />
        <FieldDescription>Up to 500 characters. Each request writes one version; send more to compare.</FieldDescription>
      </Field>
      <FieldError>{error}</FieldError>
      <Submit pending={pending} primary>Write script</Submit>
    </form>
  );
}

function state(d: Draft): [string, Tone] {
  if (d.video_id) {
    if (d.video_status === 'failed') return ['Video failed', 'danger'];
    if (d.video_status === 'generating') return [d.video_stage ?? 'Rendering', 'accent'];
    const status = d.video_status ?? 'video';
    return [status[0].toUpperCase() + status.slice(1), 'success'];
  }
  if (d.error) return ['Failed', 'danger'];
  if (d.narration) return ['Ready', 'success'];
  if (d.started_at) return ['Writing', 'accent'];
  return ['Queued', 'neutral'];
}

export function Drafts({ drafts }: { drafts: Draft[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  if (!drafts.length) return (
    <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <p className="text-base font-semibold">Your scripts will appear here</p>
      <p className="max-w-sm text-muted-foreground">Compare versions, then choose which scripts to turn into videos. Nothing is uploaded or published.</p>
    </div>
  );
  const current = drafts.find(d => d.id === selected) ?? drafts[0];
  return (
    <div className="grid md:grid-cols-[minmax(0,32%)_minmax(0,1fr)]">
      <ul aria-label="Scripts" className="max-h-80 overflow-y-auto border-b md:max-h-[720px] md:border-r md:border-b-0">
        {drafts.map(d => {
          const [text, tone] = state(d);
          return (
            <li key={d.id} className="border-b last:border-b-0">
              <Button variant="ghost" aria-pressed={d.id === current.id} onClick={() => setSelected(d.id)}
                className="h-auto w-full flex-col items-stretch gap-1.5 rounded-none px-5 py-3 text-left font-normal whitespace-normal aria-pressed:bg-primary/5">
                <span className="flex items-center justify-between gap-2">
                  <Status tone={tone}>{text}</Status>
                  <span className="text-xs text-muted-foreground">{ago(d.created_at)}</span>
                </span>
                <span className="line-clamp-1 font-[570]">{d.narration?.title ?? d.mistake}</span>
                <span className="line-clamp-2 text-[13px] text-muted-foreground">{d.narration?.hook || d.brief || d.niche}</span>
              </Button>
            </li>
          );
        })}
      </ul>
      <Detail key={current.id} draft={current} />
    </div>
  );
}

function Detail({ draft: d }: { draft: Draft }) {
  const [text, tone] = state(d);
  const script = d.narration;
  return (
    <article aria-live="polite" className="flex min-w-0 flex-col gap-5 px-5 py-5 wrap-anywhere">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[13px] text-muted-foreground">{d.niche} · {d.mistake}</p>
          <h2 className="text-[19px] leading-7 font-[620] tracking-[-0.03em]">{script?.title ?? (d.error ? 'Script failed' : 'Script in progress')}</h2>
          <p className="text-[13px] text-muted-foreground">
            Requested <LocalTime value={d.created_at} />
            {d.started_at && <> · started <LocalTime value={d.started_at} /></>}
          </p>
        </div>
        <Status tone={tone}>{text}</Status>
      </header>
      {d.brief && <p className="rounded-lg bg-muted px-3 py-2.5"><span className="text-muted-foreground">Angle: </span>{d.brief}</p>}

      {!script && !d.error && (
        <p className="flex items-center gap-2 text-muted-foreground">
          <LoaderCircle size={15} className={cn(d.started_at && 'animate-spin')} aria-hidden />
          {d.started_at ? 'Writing your script. This page updates automatically.' : 'Waiting for the Mac mini to start writing.'}
        </p>
      )}
      {d.error && !script && (
        <div className="flex flex-col gap-3">
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2.5 text-destructive">{d.error}</p>
          <Act action={retryScript} fields={{ id: d.id }}>Try again</Act>
        </div>
      )}

      {script && <>
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase">Hook</h3>
          <p className="text-[15px] font-[570]">{script.hook}</p>
        </section>
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase">Spoken beats</h3>
          <ol className="flex list-decimal flex-col gap-2 pl-5 marker:text-muted-foreground">
            {script.beats.map((beat, i) => (
              <li key={i}>
                {beat.narration}
                {beat.shotHint && <p className="mt-1 text-[13px] text-muted-foreground"><span className="font-semibold">Shot hint:</span> {beat.shotHint}</p>}
              </li>
            ))}
          </ol>
        </section>
        <section className="flex flex-col gap-1.5">
          <h3 className="text-xs font-semibold text-muted-foreground uppercase">Caption</h3>
          <p className="whitespace-pre-line text-muted-foreground">{script.caption}</p>
        </section>
      </>}

      {d.video_id ? (
        <div className="flex flex-col gap-3 rounded-lg border px-4 py-3">
          <p className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-[570]">Video</span>
            <Link href={`/videos/${d.video_id}`} className="font-medium text-primary">Open video #{d.video_id.slice(0, 8)}</Link>
          </p>
          {d.video_status === 'generating' && <p className="text-muted-foreground">{d.video_stage ?? 'Queued'}. Renders on the Mac mini, then stops. Nothing is uploaded or published.</p>}
          {d.video_status === 'failed' && <>
            {d.video_error && <p role="alert" className="text-destructive">{d.video_error}</p>}
            <Act action={retryVideo} fields={{ id: d.id }}>Retry video</Act>
          </>}
          {d.video_status !== 'generating' && d.video_status !== 'failed' && <p className="text-muted-foreground">Rendered. Publishing stays manual.</p>}
        </div>
      ) : script && (
        <div className="flex flex-wrap items-start gap-3 border-t pt-4">
          {d.eligible ? <>
            <Act action={generateVideo} fields={{ id: d.id }} primary>Generate video</Act>
            <Act action={createScript} fields={{ tipId: d.tip_id, brief: d.brief }}>Write another version</Act>
            <p className="w-full text-xs text-muted-foreground">Generating renders this script only. Nothing is uploaded or published.</p>
          </> : <p className="w-full text-muted-foreground">This tip or its niche is no longer active, so this script can't become a video.</p>}
        </div>
      )}
    </article>
  );
}
