'use server';

import { z } from 'zod';
import { read } from '../../../lib/data';
import { publishPosts, type PublishRequest, type Result } from '../../../lib/publish';
import { rewrite, type Rewrite, type Rewritten } from '../../../lib/rewrite';
import { can, requireWrite } from '../../../lib/studio';

/** Adds one post per channel. From a contributor, whatever they asked for becomes a draft that waits for approval. `shown` is the zone to word times in. */
export async function publish(input: PublishRequest, shown?: string): Promise<Result> {
  let approval: boolean;
  try {
    await requireWrite('contributor');
    approval = !await can('editor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  return publishPosts(input, approval, shown);
}

/** Which of these uploads still exist, for an unfinished post kept in the browser. */
export async function storedUploads(ids: string[]): Promise<string[]> {
  await requireWrite('contributor');
  const wanted = z.array(z.uuid()).max(2).parse(ids);
  return read(async tx => (await tx<{ id: string }[]>`select id from manual_uploads where id = any(${wanted}::uuid[])`).map(row => row.id));
}

const Edit = z.strictObject({
  platform: z.string().max(20).nullable(),
  text: z.string().trim().min(1, 'Write a caption first.').max(5000, 'Shorten the caption to 5,000 characters first.'),
  how: z.enum(['shorter', 'opening', 'spelling', 'custom']),
  ask: z.string().trim().max(300, 'Keep it to 300 characters.'),
  limit: z.int().positive(),
  disclosure: z.string().max(5000),
}).refine(e => e.how !== 'custom' || e.ask, 'Say what to change.') satisfies z.ZodType<Rewrite>;

/** Rewrites one caption with AI. Saves nothing but what it cost. */
export async function rewriteCaption(input: z.input<typeof Edit>): Promise<Rewritten> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  const parsed = Edit.safeParse(input);
  return parsed.success ? rewrite(parsed.data) : { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the caption.' };
}
