'use client';

import { LoaderCircle } from 'lucide-react';
import { useActionState, useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { assign, connect, disconnect, reconnect, refreshInventory } from './actions';

type Brand = { id: string; name: string };
const PROVIDERS = [
  ['facebook', 'Facebook Page'],
  ['instagram', 'Instagram via Facebook'],
  ['instagram-standalone', 'Instagram standalone'],
  ['youtube', 'YouTube'],
] as const;
const REAUTHORIZABLE: string[] = PROVIDERS.map(([id]) => id);

function Spinner({ pending }: { pending: boolean }) {
  return pending ? <LoaderCircle size={15} className="animate-spin" aria-hidden /> : null;
}

function Alert({ message }: { message: string }) {
  return message ? <p role="alert" className="text-[13px] text-danger">{message}</p> : null;
}

/** Connect buttons plus the on-demand inventory refresh. */
export function Connect({ returned }: { returned: boolean }) {
  const [error, run, pending] = useActionState(connect, '');
  const [refreshError, refresh, refreshing] = useActionState(refreshInventory, '');
  return (
    <div className="flex flex-col gap-4 px-5 py-5">
      {returned && (
        <p role="status" className="rounded-lg bg-accent-soft px-3 py-2.5 text-accent">
          Back from Postiz. Refresh the inventory to load the new account, then assign it to a brand.
        </p>
      )}
      <form action={run} className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-2">
          {PROVIDERS.map(([id, label]) => (
            <button key={id} name="integration" value={id} disabled={pending} aria-busy={pending} className="btn">{label}</button>
          ))}
        </div>
        <p className="text-[13px] text-muted-foreground">
          Postiz explains the connection, sends you to the platform to sign in, then returns you here.
          Instagram via Facebook needs a professional account linked to a Facebook Page.
        </p>
        <Alert message={error} />
      </form>
      <form action={refresh} className="flex flex-col gap-1.5">
        <button disabled={refreshing} aria-busy={refreshing} className={cn('btn', returned && 'btn-primary')}>
          <Spinner pending={refreshing} />Refresh inventory
        </button>
        <Alert message={refreshError} />
      </form>
    </div>
  );
}

/** Brand mapping, reauthorization and disconnect for one live account, in a native popover. */
export function Manage({ id, name, identifier, brands, current, automated, queued }: {
  id: string; name: string; identifier: string; brands: Brand[] | null;
  current: string | null; automated: boolean; queued: number;
}) {
  const popover = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [brand, setBrand] = useState(current ?? '');
  // A new or moved assignment starts with automation off; it is only ever turned on explicitly.
  const [auto, setAuto] = useState(automated);
  const [saveError, save, saving] = useActionState(async (previous: string, form: FormData) => {
    const result = await assign(previous, form);
    if (!result) panel.current?.hidePopover();
    return result;
  }, '');
  const [reauthError, reauth, reauthing] = useActionState(reconnect, '');
  const [removeError, remove, removing] = useActionState(disconnect, '');
  const from = brands?.find(b => b.id === current)?.name;
  const moving = !!current && !!brand && brand !== current;
  return (
    <>
      <button popoverTarget={popover} className="btn">Manage</button>
      <div ref={panel} id={popover} popover="auto" aria-label={`Manage ${name}`}
        className="m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border bg-white p-0 text-sm shadow-xl backdrop:bg-black/25">
        <div className="flex items-center justify-between gap-3 border-b px-5 py-3.5">
          <p className="truncate font-semibold">{name}</p>
          <button popoverTarget={popover} popoverTargetAction="hide" className="btn">Close</button>
        </div>

        <form action={save} className="flex flex-col gap-3 border-b px-5 py-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="current" value={current ?? ''} />
          {brands ? (
            <>
              <label className="flex flex-col gap-1.5 font-medium">
                Brand
                <select name="niche" value={brand} className="field" onChange={e => {
                  setBrand(e.target.value);
                  setAuto(e.target.value === current && automated);
                }}>
                  <option value="">Unassigned</option>
                  {brands.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <label className={cn('flex items-start gap-2', !brand && 'opacity-50')}>
                <input type="checkbox" name="automated" checked={!!brand && auto} disabled={!brand} onChange={e => setAuto(e.target.checked)} className="mt-0.5" />
                <span>Automated publishing<span className="block text-[13px] text-muted-foreground">The pipeline posts this brand's scheduled videos here.</span></span>
              </label>
              {moving && (
                <label className="flex items-start gap-2 rounded-lg bg-warning-soft px-3 py-2.5 text-warning">
                  <input type="checkbox" name="move" required className="mt-0.5" />
                  <span>Move this account from {from ?? 'its current brand'}. Its future automated posts go to the new brand.</span>
                </label>
              )}
              <button disabled={saving || (brand === (current ?? '') && auto === automated)} aria-busy={saving} className="btn btn-primary">
                <Spinner pending={saving} />Save
              </button>
            </>
          ) : <p className="text-muted-foreground">Brands can't be loaded right now, so the mapping can't be changed.</p>}
          <Alert message={saveError} />
        </form>

        {REAUTHORIZABLE.includes(identifier) && (
          <form action={reauth} className="flex flex-col gap-2 border-b px-5 py-4">
            <input type="hidden" name="id" value={id} />
            <button disabled={reauthing} aria-busy={reauthing} className="btn"><Spinner pending={reauthing} />Reauthorize</button>
            <p className="text-[13px] text-muted-foreground">
              Sign in again to renew access or grant new permissions. Postiz can't send you back afterwards: return to Channels and refresh the inventory.
            </p>
            <Alert message={reauthError} />
          </form>
        )}

        <form action={remove} className="flex flex-col gap-3 px-5 py-4">
          <input type="hidden" name="id" value={id} />
          <div className="rounded-lg bg-danger-soft px-3 py-2.5 text-danger">
            <p className="font-semibold">Disconnect deletes this account from Postiz</p>
            <p>
              Postiz also deletes every scheduled post for it{queued ? ` (${queued} in the next 30 days)` : ''}, and its brand mapping is removed.
              This can't be undone; reconnecting won't restore the posts.
            </p>
          </div>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="confirm" required className="mt-0.5" />
            <span>I understand that {name} and its scheduled posts will be deleted.</span>
          </label>
          <button disabled={removing} aria-busy={removing} className="btn text-danger"><Spinner pending={removing} />Disconnect</button>
          <Alert message={removeError} />
        </form>
      </div>
    </>
  );
}

/** Removes a brand mapping whose account is gone from Postiz. */
export function RemoveMapping({ id, current }: { id: string; current: string }) {
  const [error, run, pending] = useActionState(assign, '');
  return (
    <form action={run} className="flex flex-col items-end gap-1.5">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="current" value={current} />
      <input type="hidden" name="niche" value="" />
      <button disabled={pending} aria-busy={pending} className="btn"><Spinner pending={pending} />Remove mapping</button>
      <Alert message={error} />
    </form>
  );
}
