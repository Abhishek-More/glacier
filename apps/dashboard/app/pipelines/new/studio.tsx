'use client';

import { LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useActionState, useState } from 'react';
import { Status, type Tone } from '../../../components/bits';
import { LocalTime } from '../../../components/client';
import { ago } from '../../../lib/format';
import type { Draft, Tip } from '../../../lib/studio';
import { cn } from '../../../lib/utils';
import { createScript, generateVideo, retryScript, retryVideo, unlock } from './actions';

type Action = (previous: string, form: FormData) => Promise<string>;

const field = 'w-full rounded-lg border bg-white px-3 py-2 placeholder:text-muted-foreground/70';
const label = 'flex flex-col gap-1.5 font-medium';

function Submit({ pending, primary, children }: { pending: boolean; primary?: boolean; children: React.ReactNode }) {
  return (
    <button disabled={pending} aria-busy={pending} className={cn(
      'inline-flex h-9 w-fit items-center gap-2 rounded-lg px-3.5 font-medium whitespace-nowrap disabled:cursor-wait disabled:opacity-60',
      primary ? 'bg-accent text-white hover:bg-accent/90' : 'border bg-white hover:bg-muted')}>
      {pending && <LoaderCircle size={15} className="animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

function Alert({ message }: { message: string }) {
  return message ? <p role="alert" className="text-[13px] text-danger">{message}</p> : null;
}

/** One-button form posting hidden fields; disabled while the action runs so it can't be sent twice. */
function Act({ action, fields, primary, children }: { action: Action; fields: Record<string, string>; primary?: boolean; children: React.ReactNode }) {
  const [error, run, pending] = useActionState(action, '');
  return (
    <form action={run} className="flex flex-col gap-1.5">
      {Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <Submit pending={pending} primary={primary}>{children}</Submit>
      <Alert message={error} />
    </form>
  );
}

/** Password form for the site-wide session. `inline` is the compact bar used by <Access/>. */
export function Unlock({ inline }: { inline?: boolean }) {
  const [error, run, pending] = useActionState(unlock, '');
  if (inline) return (
    <form action={run} className="flex flex-wrap items-center gap-2">
      <input name="password" type="password" required autoComplete="current-password" aria-label="Password" placeholder="Password"
        className="field w-full sm:w-48" />
      <Submit pending={pending} primary>Unlock</Submit>
      {error && <p role="alert" className="w-full text-[13px] text-danger">{error}</p>}
    </form>
  );
  return (
    <form action={run} className="flex flex-col gap-3 px-5 py-5">
      <label className={label}>
        Password
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>
      <Alert message={error} />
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
      <label className={label}>
        Approved tip
        <select name="tipId" required value={tip.id} onChange={e => setTipId(e.target.value)} className={field}>
          {niches.map(niche => (
            <optgroup key={niche} label={niche}>
              {tips.filter(t => t.niche === niche).map(t => <option key={t.id} value={t.id}>{t.mistake}</option>)}
            </optgroup>
          ))}
        </select>
      </label>
      {tip && (
        <div className="rounded-lg bg-muted px-3 py-2.5">
          <p className="text-xs text-muted-foreground">{tip.niche} · the fix</p>
          <p>{tip.fix}</p>
        </div>
      )}
      <label className={label}>
        <span>Creative angle <span className="font-normal text-muted-foreground">(optional)</span></span>
        <textarea name="brief" maxLength={500} rows={3} className={cn(field, 'resize-y')}
          placeholder="e.g. Open on the fall, then explain the fix like a coach who's tired of watching it." />
        <span className="text-xs font-normal text-muted-foreground">Up to 500 characters. Each request writes one version; send more to compare.</span>
      </label>
      <Alert message={error} />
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
              <button type="button" aria-pressed={d.id === current.id} onClick={() => setSelected(d.id)}
                className={cn('flex w-full flex-col gap-1.5 px-5 py-3 text-left hover:bg-muted/50', d.id === current.id && 'bg-accent-soft/60 hover:bg-accent-soft/60')}>
                <span className="flex items-center justify-between gap-2">
                  <Status tone={tone}>{text}</Status>
                  <span className="text-xs text-muted-foreground">{ago(d.created_at)}</span>
                </span>
                <span className="line-clamp-1 font-[570]">{d.narration?.title ?? d.mistake}</span>
                <span className="line-clamp-2 text-[13px] text-muted-foreground">{d.narration?.hook || d.brief || d.niche}</span>
              </button>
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
          <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2.5 text-danger">{d.error}</p>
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
            <Link href={`/videos/${d.video_id}`} className="font-medium text-accent">Open video #{d.video_id.slice(0, 8)}</Link>
          </p>
          {d.video_status === 'generating' && <p className="text-muted-foreground">{d.video_stage ?? 'Queued'}. Renders on the Mac mini, then stops. Nothing is uploaded or published.</p>}
          {d.video_status === 'failed' && <>
            {d.video_error && <p role="alert" className="text-danger">{d.video_error}</p>}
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
