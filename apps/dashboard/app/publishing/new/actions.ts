'use server';

import { and, desc, eq, inArray, max, ne, sql } from '@glacier/database';
import { channels, manual_uploads, posts } from '@glacier/database/schema';
import { revalidatePath } from 'next/cache';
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

export type Published = { ok: true; results: (Result & { requestId: string })[] } | { ok: false; message: string };

const Batch = z.array(z.looseObject({ requestId: z.uuid() })).min(1).max(25);

/** Adds many videos, each on its own: one that is refused doesn't hold back the rest. From a contributor, they become drafts that wait for approval. */
export async function publishAll(inputs: PublishRequest[], shown?: string): Promise<Published> {
  let approval: boolean;
  try {
    await requireWrite('contributor');
    approval = !await can('editor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  if (!Batch.safeParse(inputs).success) return { ok: false, message: 'Send up to 25 videos at a time.' };
  const results = [];
  for (const input of inputs) results.push({ ...await publishPosts(input, approval, shown), requestId: input.requestId });
  // The browser may keep a calendar without these.
  revalidatePath('/publishing');
  return { ok: true, results };
}

/** Which of these uploads still exist, for an unfinished post kept in the browser. */
export async function storedUploads(ids: string[]): Promise<string[]> {
  await requireWrite('contributor');
  const wanted = z.array(z.uuid()).max(2).parse(ids);
  return read(async tx => (await tx.select({ id: manual_uploads.id }).from(manual_uploads).where(inArray(manual_uploads.id, wanted))).map(row => row.id));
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

const Wanted = z.strictObject({ brandId: z.uuid().nullable(), title: z.string().trim().min(1, 'Give the video a title first.').max(200, 'Shorten the title first.') });

/** Writes a caption from a video's title, in the voice of the brand's latest ones. Saves nothing but what it cost. */
export async function writeCaption(input: z.input<typeof Wanted>): Promise<Rewritten> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  const parsed = Wanted.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the title.' };
  const { brandId, title } = parsed.data;
  const latest = brandId ? await read(async tx => tx.select({ caption: sql<string>`left(${posts.caption}, 300)` }).from(posts)
    .innerJoin(channels, eq(channels.integration_id, posts.account_id)).where(and(eq(channels.niche_id, brandId), ne(posts.caption, '')))
    .groupBy(posts.caption).orderBy(desc(max(posts.publish_at))).limit(3)) : [];
  return rewrite({
    platform: null, text: title, how: 'custom', limit: 600, disclosure: '',
    ask: ['This caption is only the video’s title so far. Expand it into one to three short sentences that make people want to watch, without repeating the title word for word.',
      latest.length && `Match the voice of this brand’s latest captions, but none of what they say: ${JSON.stringify(latest.map(p => p.caption))}`].filter(Boolean).join(' '),
  });
}
