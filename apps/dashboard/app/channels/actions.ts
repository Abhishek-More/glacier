'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { moveToBrand } from '../../lib/brands';
import { addMetaApp } from '../../lib/connections';
import { isStudio, write } from '../../lib/data';
import { expireDue, syncVideo } from '../../lib/queue';
import { session, type Role } from '../../lib/session';
import { requireWrite } from '../../lib/studio';

const DB_ERROR = 'Could not update the channel. Nothing was changed. Try again.';

/** requireWrite as a form message: empty when allowed. */
async function denied(needs: Role) {
  try {
    await requireWrite(needs);
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : 'Sign in to make changes.';
  }
}

/** Signs the account out of Glacier, with every post that hasn't gone out and its brand mapping. Published posts stay. */
export async function disconnect(_: string, form: FormData) {
  const refused = await denied('owner');
  if (refused) return refused;
  const id = String(form.get('id') ?? '');
  if (form.get('confirm') !== 'on') return 'Confirm that this deletes its scheduled posts.';
  try {
    const problem = await write(async tx => {
      const [account] = await tx`select 1 from accounts where id = ${id} and disconnected_at is null for update`;
      if (!account) return 'This account is already disconnected.';
      const waiting = await tx<{ state: string }[]>`select state from posts where account_id = ${id} and state <> 'published' for update`;
      if (waiting.some(p => p.state === 'publishing')) return 'A post is going out on this account right now. Try again in a few minutes.';
      const removed = await tx<{ video: string | null }[]>`delete from posts where account_id = ${id} and state <> 'published' returning video_id as video`;
      for (const video of new Set(removed.map(p => p.video))) if (video) await syncVideo(tx, video, 'Channel disconnected');
      await tx`delete from channels where integration_id = ${id}`;
      await tx`update accounts set disconnected_at = now(), access_token = null, access_expires_at = null, refresh_token = null, reconnect = true, updated_at = now()
        where id = ${id}`;
      return '';
    });
    if (problem) return problem;
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  expireDue();
  revalidatePath('/channels');
  return '';
}

const NEW = 'new';
/** Puts an account in one of the brands, or in a new one called `name`. */
export async function changeBrand(_: string, form: FormData) {
  const refused = await denied('editor');
  if (refused) return refused;
  const id = String(form.get('id') ?? ''), brand = form.get('brand'), name = String(form.get('name') ?? '').replace(/\s+/g, ' ').trim();
  if (brand === NEW && (!name || name.length > 80)) return 'Give the brand a name of up to 80 characters.';
  if (brand !== NEW && !z.uuid().safeParse(brand).success) return 'Choose a brand.';
  try {
    const problem = await write(tx => moveToBrand(tx, id, brand === NEW ? { name } : { id: String(brand) }));
    if (problem) return problem;
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  revalidatePath('/channels');
  return '';
}

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const Settings = z.object({
  niche: z.uuid(),
  version: z.string().regex(/^\d+$/),
  brand_name: z.string().trim().min(1, 'Give the brand a name.').max(80, 'Keep the brand name to 80 characters.'),
  status: z.enum(['active', 'paused']),
  times: z.string().max(400).transform((text, ctx) => {
    const list = text.split(/[\s,]+/).filter(Boolean);
    if (list.some(t => !TIME.test(t)) || list.length > 24) {
      ctx.addIssue({ code: 'custom', message: 'Use up to 24 posting times.' });
      return z.NEVER;
    }
    return [...new Set(list.map(t => t.padStart(5, '0')))].sort();
  }),
  default_caption: z.string().trim().max(1000, 'Keep the default caption to 1,000 characters.'),
  hashtags: z.string().trim().max(300, 'Keep hashtags to 300 characters.'),
});

/** Saves a brand's settings. Returns a problem to show, or ''. */
export async function saveBrand(form: FormData) {
  const refused = await denied('editor');
  if (refused) return refused;
  const parsed = Settings.safeParse(Object.fromEntries(form));
  if (!parsed.success) return parsed.error.issues[0].message;
  const s = parsed.data;
  try {
    const { count } = await write(tx => tx`update niches set brand_name = ${s.brand_name}, status = ${s.status},
      publish_times = ${`{${s.times.join(',')}}`}::time[], time_zone = (select time_zone from workspaces), default_caption = ${s.default_caption}, hashtags = ${s.hashtags}
      where id = ${s.niche} and xmin::text = ${s.version}`);
    if (!count) return 'This brand changed. Reload the page before saving.';
  } catch (error) {
    console.error(error);
    return 'Could not save the brand. Try again.';
  }
  revalidatePath('/channels');
  return '';
}

/** Saves a customer's own Meta app. Gives back the App ID, so a mistake in the secret doesn't clear both boxes. */
export async function saveMeta(_: { id: string; problem: string }, form: FormData) {
  const id = String(form.get('app_id') ?? '').trim(), secret = String(form.get('app_secret') ?? '').trim();
  const refuse = (problem: string) => ({ id, problem });
  const refused = await denied('owner');
  if (refused) return refuse(refused);
  const who = await session();
  if (!who || await isStudio()) return refuse('This Glacier’s own Meta app is set in its settings file.');
  if (!/^\d{5,25}$/.test(id)) return refuse('The App ID is a long number, with no letters or spaces. Copy it again.');
  if (!/^[0-9a-f]{32}$/i.test(secret)) return refuse('The App secret is 32 letters and numbers. In Meta, press Show first, then copy it again.');
  try {
    const problem = await addMetaApp(who.workspace, { id, secret });
    if (problem) return refuse(problem);
  } catch (error) {
    console.error('Could not save a Meta app:', (error as Error).message);
    return refuse('Could not save your app. Nothing was changed. Try again.');
  }
  revalidatePath('/channels', 'layout');
  return { id: '', problem: '' };
}

/** Forgets a customer's Meta app and the sign-ins it made. */
export async function removeMeta(_: string) {
  const refused = await denied('owner');
  if (refused) return refused;
  try {
    await write(async tx => {
      await tx`delete from meta_apps where workspace_id = current_workspace()`;
      await tx`update accounts set access_token = null, reconnect = true, updated_at = now()
        where platform in ('facebook', 'instagram') and disconnected_at is null`;
    });
  } catch (error) {
    console.error(error);
    return 'Could not remove your app. Nothing was changed. Try again.';
  }
  revalidatePath('/channels', 'layout');
  return '';
}

/** Cleans up a saved route whose account is gone. */
export async function forget(_: string, form: FormData) {
  const refused = await denied('owner');
  if (refused) return refused;
  const id = String(form.get('id') ?? '');
  try {
    const { count } = await write(tx => tx`delete from channels where integration_id = ${id}
      and not exists (select 1 from accounts where id = ${id} and disconnected_at is null)`);
    if (!count) return 'This channel is still connected.';
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  revalidatePath('/channels');
  return '';
}
