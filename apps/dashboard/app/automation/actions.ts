'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { holdQueued } from '../../lib/automation';
import { currentLinks } from '../../lib/channel-mapping';
import { platform } from '../../lib/format';
import { freshChannels, PostizError } from '../../lib/postiz';
import { requireWrite, writeDb } from '../../lib/studio';

export type Result = { ok: boolean; text: string } | null;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const posts = (n: number) => `${n} automated post${n === 1 ? '' : 's'}`;

/** Holds queued automated posts and reports every outcome; anything left over can be retried from the page. */
async function hold(niche: string | undefined, done: string): Promise<Result> {
  try {
    const { held, failed, busy, unknown, due } = await holdQueued(niche);
    const problems = [
      failed.length && `Postiz refused ${posts(failed.length)}: ${failed.join('; ')}.`,
      busy && `${posts(busy)} had another change in progress.`,
      unknown && `Postiz didn't confirm ${posts(unknown)}; retry in a minute to recheck them.`,
      due && `${posts(due)} due within two minutes or overdue ${due === 1 ? 'was' : 'were'} left alone and may still publish; check Publishing.`,
    ].filter(Boolean);
    const moved = held ? `Moved ${posts(held)} to drafts.` : problems.length ? '' : 'No queued automated posts to hold.';
    return { ok: !problems.length, text: [done, moved, ...problems, problems.length && 'Move queued posts to drafts to retry.'].filter(Boolean).join(' ') };
  } catch (error) {
    console.error(error);
    return { ok: false, text: `${done} Couldn't move queued posts to drafts (${message(error)}). Retry from this page.` };
  } finally {
    revalidatePath('/automation');
  }
}

export async function setPaused(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite(); } catch (error) { return { ok: false, text: message(error) }; }
  const choice = form.get('paused');
  if (choice !== 'true' && choice !== 'false') return { ok: false, text: 'Reload the page and try again.' };
  const paused = choice === 'true';
  try {
    await writeDb()`update publication_control set paused = ${paused}`;
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save. Check the dashboard database permissions and migrations.' };
  }
  if (paused) return hold(undefined, 'Automated publishing paused.');
  revalidatePath('/automation');
  return { ok: true, text: 'Automation resumed for new slots. Held drafts stay drafts until you review them in Publishing.' };
}

/** Retries a hold, only while its reason still stands: global pause, or the brand requiring approval. */
export async function holdAgain(_: Result, form: FormData): Promise<Result> {
  try { await requireWrite(); } catch (error) { return { ok: false, text: message(error) }; }
  const raw = form.get('niche');
  const niche = typeof raw === 'string' && raw ? raw : undefined;
  if (niche && !z.uuid().safeParse(niche).success) return { ok: false, text: 'Choose a valid brand.' };
  const sql = writeDb();
  try {
    const [row] = niche
      ? await sql<{ hold: boolean }[]>`select approval_required as hold from niches where id = ${niche}`
      : await sql<{ hold: boolean }[]>`select paused as hold from publication_control`;
    if (!row?.hold) {
      revalidatePath('/automation');
      return { ok: false, text: niche ? 'This brand no longer requires approval; nothing was held.' : 'Automation is no longer paused; nothing was held.' };
    }
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not read automation settings. Try again.' };
  }
  return hold(niche, '');
}

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const Settings = z.object({
  niche: z.uuid(),
  version: z.string().regex(/^\d+$/),
  brand_name: z.string().trim().max(80, 'Keep the brand name to 80 characters.'),
  status: z.enum(['active', 'paused']),
  times: z.string().max(400).transform((text, ctx) => {
    const list = text.split(/[\s,]+/).filter(Boolean);
    if (list.some(t => !TIME.test(t)) || list.length > 24) {
      ctx.addIssue({ code: 'custom', message: 'Use up to 24 times in 24-hour UTC, like 15:00, 21:30.' });
      return z.NEVER;
    }
    return [...new Set(list.map(t => t.padStart(5, '0')))].sort();
  }),
  approval: z.enum(['automatic', 'approval']),
  disclosure: z.string().trim().min(1, 'Add a disclosure for affiliate links.').max(300, 'Keep the disclosure to 300 characters.'),
  default_caption: z.string().trim().max(1000, 'Keep the default caption to 1,000 characters.'),
  hashtags: z.string().trim().max(300, 'Keep hashtags to 300 characters.'),
});

export async function saveAutomation(form: FormData) {
  try { await requireWrite(); } catch (error) { return { ok: false, text: message(error) }; }
  const parsed = Settings.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, text: parsed.error.issues[0].message };
  const s = parsed.data;
  const id = form.get('id');
  const automated = form.get('automated') === 'on';
  let live;
  try {
    live = id ? await freshChannels() : [];
  } catch (error) {
    return { ok: false, text: error instanceof PostizError ? error.message : 'Could not check channels in Postiz.' };
  }
  const channel = live.find(c => c.id === id);
  if (id && !channel) return { ok: false, text: 'This account is no longer connected.' };
  if (channel?.disabled && automated) return { ok: false, text: 'Enable this account in Postiz before automating it.' };
  const approval = s.approval === 'approval';
  let result;
  try {
    result = await writeDb().begin(async tx => {
      // A channel editor also changes shared defaults. Never overwrite another editor's newer schedule.
      const [previous] = await tx<{ approval_required: boolean }[]>`
        select approval_required from niches where id = ${s.niche} and xmin::text = ${s.version} for update`;
      if (!previous) return { error: 'This brand changed. Close the editor and refresh before saving.' };
      if (channel) {
        const link = (await currentLinks(tx, live)).get(channel.id);
        if (link?.brandId !== s.niche) return { error: 'The channel no longer matches this brand. Reload before saving.' };
        const key = platform(channel.identifier).key;
        if (!['youtube', 'instagram', 'facebook', 'tiktok'].includes(key) || (link.platform && link.platform !== key)) {
          return { error: 'Check the channel platform in Postiz.' };
        }
        const { count } = await tx`insert into channels (niche_id, platform, postiz_integration_id, automated)
          values (${s.niche}, ${key}, ${channel.id}, ${automated})
          on conflict (postiz_integration_id) do update set automated = excluded.automated
          where channels.niche_id = excluded.niche_id and channels.platform = excluded.platform`;
        if (!count) return { error: 'The channel changed. Reload before saving.' };
      }
      await tx`update niches set brand_name = ${s.brand_name}, status = ${s.status},
        publish_times = ${`{${s.times.join(',')}}`}::time[], approval_required = ${approval},
        disclosure = ${s.disclosure}, default_caption = ${s.default_caption}, hashtags = ${s.hashtags}
        where id = ${s.niche}`;
      return { hold: approval && !previous.approval_required };
    });
  } catch (error) {
    console.error(error);
    return { ok: false, text: 'Could not save. Check the dashboard database permissions and migrations.' };
  }
  if (result.error) return { ok: false, text: result.error };
  revalidatePath('/channels');
  revalidatePath('/automation');
  if (result.hold) return hold(s.niche, 'Saved. Approval is on.');
  return { ok: true, text: 'Changes saved.' };
}
