'use server';

import { revokeYouTube } from '@glacier/accounts';
import { and, eq, inArray, isNull, ne, notExists, reason, refusal, sql } from '@glacier/database';
import { accounts, channels, meta_apps, niches, posts } from '@glacier/database/schema';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { addBrand, moveToBrand, nameTaken, taken } from '../../lib/brands';
import { addMetaApp, choose } from '../../lib/connections';
import { isStudio, write } from '../../lib/data';
import { systemDb } from '../../lib/db';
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
    return error instanceof Error ? reason(error) : 'Sign in to make changes.';
  }
}

/** Signs the account out of Glacier, with every post that hasn't gone out. Its brand and published posts stay. */
export async function disconnect(_: string, form: FormData) {
  const refused = await denied('owner');
  if (refused) return refused;
  const id = String(form.get('id') ?? '');
  if (form.get('confirm') !== 'on') return 'Confirm that this deletes its scheduled posts.';
  try {
    const problem = await write(async tx => {
      const [account] = await tx.select({ platform: accounts.platform }).from(accounts).where(and(eq(accounts.id, id), isNull(accounts.disconnected_at))).for('update');
      if (!account) return 'This channel is already disconnected.';
      const unpublished = and(eq(posts.account_id, id), ne(posts.state, 'published'));
      const waiting = await tx.select({ state: posts.state }).from(posts).where(unpublished).for('update');
      if (waiting.some(p => p.state === 'publishing')) return 'A post is going out on this channel right now. Try again in a few minutes.';
      // Before the sign-in is deleted, or there would be nothing left to try again with. People can't read sign-ins, only the system can.
      await revokeYouTube(systemDb(), id);
      const removed = await tx.delete(posts).where(unpublished).returning({ video: posts.video_id });
      for (const video of new Set(removed.map(p => p.video))) if (video) await syncVideo(tx, video, 'Channel disconnected');
      await tx.delete(channels).where(eq(channels.integration_id, id));
      await tx.update(accounts).set({
        disconnected_at: sql`now()`, access_token: null, access_expires_at: null, refresh_token: null, reconnect: true, updated_at: sql`now()`,
        // YouTube wants everything it gave about a channel gone. The id stays, so connecting it again finds its published posts.
        ...(account.platform === 'youtube' && { name: 'Disconnected channel', username: '', picture: '' }),
      }).where(eq(accounts.id, id));
      return '';
    });
    if (problem) return problem;
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  expireDue();
  revalidatePath('/brands', 'layout');
  return '';
}

const NEW = 'new';
const nameOf = (form: FormData) => String(form.get('name') ?? '').replace(/\s+/g, ' ').trim();
const badName = (name: string) => !name || name.length > 80 ? 'Give the brand a name of up to 80 characters.' : '';

/** Makes a brand without channels. Returns its id, or a problem to show. */
export async function createBrand(form: FormData): Promise<{ id: string } | { problem: string }> {
  const name = nameOf(form);
  const problem = await denied('editor') || badName(name);
  if (problem) return { problem };
  try {
    const made = await write(tx => addBrand(tx, name));
    if ('id' in made) revalidatePath('/brands', 'layout');
    return made;
  } catch (error) {
    console.error(error);
    return { problem: 'Could not create the brand. Try again.' };
  }
}

export async function renameBrand(form: FormData) {
  const id = form.get('brand'), name = nameOf(form);
  const refused = await denied('editor') || badName(name);
  if (refused) return refused;
  if (!z.uuid().safeParse(id).success) return 'This brand no longer exists. Reload the page.';
  try {
    const problem = await write(async tx => {
      if (await nameTaken(tx, name, String(id))) return taken(name);
      const { count } = await tx.update(niches).set({ brand_name: name }).where(eq(niches.id, String(id)));
      return count ? '' : 'This brand no longer exists. Reload the page.';
    });
    if (problem) return problem;
  } catch (error) {
    console.error(error);
    return 'Could not rename the brand. Try again.';
  }
  revalidatePath('/brands', 'layout');
  return '';
}

/** Deletes a brand without channels, with its settings, saved replies and topics no video was made from. `href` lists the videos in the way. */
export async function deleteBrand(id: string): Promise<{ problem: string; href?: string }> {
  const refused = await denied('editor');
  if (refused) return { problem: refused };
  if (!z.uuid().safeParse(id).success) return { problem: 'This brand no longer exists. Reload the page.' };
  try {
    const blocked = await write(async tx => {
      // Locked, so no channel can join it meanwhile.
      const [brand] = await tx.execute<{ channels: boolean; videos: boolean; products: boolean }>(sql`select exists(select 1 from channels where niche_id = n.id) as channels,
        exists(select 1 from videos v join tips t on t.id = v.tip_id where t.niche_id = n.id) as videos,
        exists(select 1 from products where niche_id = n.id) as products from niches n where id = ${id} for update`);
      if (!brand) return { problem: 'This brand no longer exists. Reload the page.' };
      if (brand.channels) return { problem: 'Disconnect or move its channels first.' };
      if (brand.videos) return { problem: 'This brand has videos in your library, so it can’t be deleted.', href: `/videos?brand=${id}` };
      if (brand.products) return { problem: 'This brand has products in your library, so it can’t be deleted.' };
      await tx.delete(niches).where(eq(niches.id, id));
      return null;
    });
    if (blocked) return blocked;
  } catch (error) {
    console.error(error);
    return { problem: 'Could not delete the brand. Nothing was changed. Try again.' };
  }
  revalidatePath('/brands', 'layout');
  return { problem: '' };
}

/** Moves a channel to another brand, or to a new one called `name`. */
export async function moveChannel(form: FormData) {
  const refused = await denied('editor');
  if (refused) return refused;
  const id = String(form.get('id') ?? ''), brand = form.get('brand'), name = nameOf(form);
  if (brand === NEW && badName(name)) return badName(name);
  if (brand !== NEW && !z.uuid().safeParse(brand).success) return 'Choose a brand.';
  try {
    // A refusal also takes back the brand that was made for it.
    await write(async tx => {
      const problem = await moveToBrand(tx, id, brand === NEW ? { name } : { id: String(brand) });
      if (problem) throw new Refusal(problem);
    });
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    if (refusal(error)?.constraint_name === 'comment_settings_active') {
      return 'Someone else on Glacier already handles comments for this channel, so it can’t join a brand that has them on.';
    }
    console.error(error);
    return DB_ERROR;
  }
  revalidatePath('/brands', 'layout');
  return '';
}
class Refusal extends Error {}

/** Connects the Page or Instagram account chosen from a sign-in that covers several. Returns how it ended; see OUTCOMES in connection.ts. */
export async function chooseAccount(platform: string, brand: string, account: string) {
  if (await denied('owner')) return 'owner';
  try {
    return await choose(platform, brand, account);
  } catch (error) {
    console.error(`Connecting ${platform} failed:`, (error as Error).name);
    return 'failed';
  } finally {
    revalidatePath('/brands', 'layout');
  }
}

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;
const Settings = z.object({
  niche: z.uuid(),
  version: z.string().regex(/^\d+$/),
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

export type BrandFields = z.input<typeof Settings>;

/** Saves what a brand's new posts start with. Returns a problem to show, or ''. */
export async function saveBrand(form: FormData) {
  const refused = await denied('editor');
  if (refused) return refused;
  const parsed = Settings.safeParse(Object.fromEntries(form));
  if (!parsed.success) return parsed.error.issues[0].message;
  const s = parsed.data;
  try {
    const { count } = await write(async tx => tx.update(niches).set({
      publish_times: s.times, time_zone: sql`(select time_zone from workspaces)`, default_caption: s.default_caption, hashtags: s.hashtags,
    }).where(and(eq(niches.id, s.niche), sql`xmin::text = ${s.version}`)));
    if (!count) return 'This brand changed. Reload the page before saving.';
  } catch (error) {
    console.error(error);
    return 'Could not save the brand. Try again.';
  }
  revalidatePath('/brands', 'layout');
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
    console.error('Could not save a Meta app:', reason(error));
    return refuse('Could not save your app. Nothing was changed. Try again.');
  }
  revalidatePath('/brands', 'layout');
  return { id: '', problem: '' };
}

/** Forgets a customer's Meta app and the sign-ins it made. */
export async function removeMeta(_: string) {
  const refused = await denied('owner');
  if (refused) return refused;
  try {
    await write(async tx => {
      await tx.delete(meta_apps).where(eq(meta_apps.workspace_id, sql`current_workspace()`));
      await tx.update(accounts).set({ access_token: null, reconnect: true, updated_at: sql`now()` })
        .where(and(inArray(accounts.platform, ['facebook', 'instagram']), isNull(accounts.disconnected_at)));
    });
  } catch (error) {
    console.error(error);
    return 'Could not remove your app. Nothing was changed. Try again.';
  }
  revalidatePath('/brands', 'layout');
  return '';
}

/** Cleans up a saved route whose account is gone. */
export async function forget(_: string, form: FormData) {
  const refused = await denied('owner');
  if (refused) return refused;
  const id = String(form.get('id') ?? '');
  try {
    const { count } = await write(async tx => tx.delete(channels).where(and(eq(channels.integration_id, id),
      notExists(tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.id, id), isNull(accounts.disconnected_at)))))));
    if (!count) return 'This channel is still connected.';
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  revalidatePath('/brands', 'layout');
  return '';
}
