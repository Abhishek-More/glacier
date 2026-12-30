'use server';

import { eq, refusal, sql, type Tx } from '@glacier/database';
import { tags } from '@glacier/database/schema';
import { z } from 'zod';
import { UUID, write } from '../../../lib/data';
import type { Role } from '../../../lib/session';
import { requireWrite } from '../../../lib/studio';
import type { Tag } from '../../../lib/tags';

export type TagResult = { ok: true; tag: Tag } | { ok: false; message: string };

const MAX_TAGS = 250;
const Name = z.string().transform(name => name.trim().replace(/\s+/g, ' ')).pipe(z.string().min(1, 'Give the tag a name.').max(40, 'Keep tag names to 40 characters.'));
const TAG = { id: tags.id, name: tags.name, color: tags.color };
const Change = z.object({ id: z.string().regex(UUID), name: Name, color: z.number().int().min(1).max(6) });

/** Runs one change to the tags. `fn` returns no tag when there is nothing to change, and `none` says why. */
async function save(needs: Role, name: string, none: string, fn: (tx: Tx) => Promise<Tag[]>): Promise<TagResult> {
  try {
    await requireWrite(needs);
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  try {
    const [tag] = await write(fn);
    return tag ? { ok: true, tag } : { ok: false, message: none };
  } catch (error) {
    // The database compares names without case, per workspace.
    if (refusal(error)?.code === '23505') return { ok: false, message: `There’s already a tag called “${name}”.` };
    console.error(error);
    return { ok: false, message: 'Could not save the tag. Try again.' };
  }
}

/** New tags take the colors in turn. The browser makes the id, so it can use the tag before this answers. */
export async function createTag(input: { id: string; name: string }): Promise<TagResult> {
  const parsed = Change.omit({ color: true }).safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { id, name } = parsed.data;
  // ponytail: two people adding the last tag at once can end up with one over the limit.
  return save('contributor', name, `A workspace can have ${MAX_TAGS} tags. Delete one you don’t use first.`, async tx => tx.execute<Tag>(sql`
    insert into tags (id, name, color) select ${id}::uuid, ${name}, 1 + count(*) % 6 from tags having count(*) < ${MAX_TAGS} returning id, name, color`));
}

export async function changeTag(input: { id: string; name: string; color: number }): Promise<TagResult> {
  const parsed = Change.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message };
  const { id, name, color } = parsed.data;
  return save('editor', name, 'This tag no longer exists. Refresh to see what changed.', async tx =>
    tx.update(tags).set({ name, color }).where(eq(tags.id, id)).returning(TAG));
}

/** Takes the tag off every post that has it. */
export async function deleteTag(input: { id: string }): Promise<TagResult> {
  const parsed = Change.shape.id.safeParse(input?.id);
  if (!parsed.success) return { ok: false, message: 'Choose a tag.' };
  return save('editor', '', 'This tag is already gone.', async tx => tx.delete(tags).where(eq(tags.id, parsed.data)).returning(TAG));
}
