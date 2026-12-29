'use server';

import { z } from 'zod';
import { read } from '../../../lib/data';
import { publishPosts, type PublishRequest, type Result } from '../../../lib/publish';
import { rewrite, type Rewritten } from '../../../lib/rewrite';
import { can, requireWrite } from '../../../lib/studio';

export type Published = { ok: true; results: (Result & { requestId: string })[] } | { ok: false; message: string };

const Batch = z.array(z.looseObject({ requestId: z.uuid() })).min(1).max(25);

/** Adds many videos, each on its own: one that is refused doesn't hold back the rest. From a contributor, they become drafts that wait for approval. */
export async function publishAll(inputs: PublishRequest[]): Promise<Published> {
  let approval: boolean;
  try {
    await requireWrite('contributor');
    approval = !await can('editor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  if (!Batch.safeParse(inputs).success) return { ok: false, message: 'Send up to 25 videos at a time.' };
  const results = [];
  for (const input of inputs) results.push({ ...await publishPosts(input, approval), requestId: input.requestId });
  return { ok: true, results };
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
  const latest = brandId ? await read(tx => tx<{ caption: string }[]>`select left(p.caption, 300) as caption from posts p
    join channels c on c.integration_id = p.account_id where c.niche_id = ${brandId} and p.caption <> ''
    group by p.caption order by max(p.publish_at) desc limit 3`) : [];
  return rewrite({
    platform: null, text: title, how: 'custom', limit: 600, disclosure: '',
    ask: ['This caption is only the video’s title so far. Expand it into one to three short sentences that make people want to watch, without repeating the title word for word.',
      latest.length && `Match the voice of this brand’s latest captions, but none of what they say: ${JSON.stringify(latest.map(p => p.caption))}`].filter(Boolean).join(' '),
  });
}
