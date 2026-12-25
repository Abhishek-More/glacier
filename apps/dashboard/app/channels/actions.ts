'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { moveToBrand } from '../../lib/brands';
import { write } from '../../lib/data';
import { expireDue, syncVideo } from '../../lib/queue';
import { requireWrite } from '../../lib/studio';

const DB_ERROR = 'Could not update the channel. Nothing was changed. Try again.';

/** requireWrite as a form message: empty when allowed. */
async function denied() {
  try {
    await requireWrite();
    return '';
  } catch (error) {
    return error instanceof Error ? error.message : 'Sign in to make changes.';
  }
}

/** Signs the account out of Glacier, with every post that hasn't gone out and its brand mapping. Published posts stay. */
export async function disconnect(_: string, form: FormData) {
  const refused = await denied();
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
      await tx`delete from channels where postiz_integration_id = ${id}`;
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
  const refused = await denied();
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

/** Cleans up a saved route whose account is gone. */
export async function forget(_: string, form: FormData) {
  const refused = await denied();
  if (refused) return refused;
  const id = String(form.get('id') ?? '');
  try {
    const { count } = await write(tx => tx`delete from channels where postiz_integration_id = ${id}
      and not exists (select 1 from accounts where id = ${id} and disconnected_at is null)`);
    if (!count) return 'This channel is still connected.';
  } catch (error) {
    console.error(error);
    return DB_ERROR;
  }
  revalidatePath('/channels');
  revalidatePath('/automation');
  return '';
}
