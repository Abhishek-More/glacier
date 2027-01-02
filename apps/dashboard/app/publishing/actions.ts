'use server';

import { eq, inArray, refusal, sql, type Tx } from '@glacier/database';
import { posts } from '@glacier/database/schema';
import { z } from 'zod';
import { write } from '../../lib/data';
import { hasTitle, platform } from '../../lib/format';
import { asset } from '../../lib/media-assets';
import { platformOptions, PostOptions } from '../../lib/post-options';
import { scheduleLimit } from '../../lib/plan';
import { editProblem, LEAD_MS, mayChange, postProblem, same, textProblem, type Operation } from '../../lib/post-rules';
import { postRows, toPost } from '../../lib/posts';
import { expireDue, keepUploads, syncVideo } from '../../lib/queue';
import { can, requireWrite } from '../../lib/studio';
import { setTags } from '../../lib/tags';
import { MAX_CHANNELS } from './new/types';

type Result = { ok: boolean; message: string };

const iso = z.iso.datetime({ offset: true });
/** `version` is the one the page showed. */
const Seen = z.object({ id: z.string().regex(/^[\w-]{1,64}$/), version: z.string().regex(/^\d{1,20}$/) });
const Input = z.object({
  ...Seen.shape,
  // Chat cards only know the time, so they can't approve what a contributor wrote.
  version: Seen.shape.version.optional(),
  date: iso,
  operation: z.enum(['publish', 'schedule', 'draft', 'cancel', 'retry', 'restart']),
  at: iso.optional(),
});
const Save = z.object({
  /** The posts of one video. `words` is left out for one that is out already, where only the tags can change. */
  posts: z.array(z.object({
    ...Seen.shape,
    words: z.object({
      title: z.string().trim(),
      caption: z.string().trim(),
      visibility: z.enum(['public', 'private', 'unlisted']),
      madeWithAi: z.boolean(),
      options: PostOptions,
    }).optional(),
  })).min(1).max(MAX_CHANNELS),
  /** Left out to keep each post's own. */
  tags: z.array(z.uuid()).max(50, 'Use up to 50 tags.').optional(),
  /** The rest is for every post that has `words`, and left out to keep what it has. */
  firstComment: z.string().trim().max(500, 'Keep the first comment to 500 characters.').optional(),
  cover: z.object({ uploadId: z.uuid(), ms: z.number().int().min(0).nullable() }).nullable().optional(),
  at: iso.optional(),
  /** Drafts go out at their time from now on. An editor's yes, where one was needed. */
  schedule: z.boolean().optional(),
  /** Another uploaded file to post instead. */
  uploadId: z.uuid().optional(),
});
export type SaveInput = z.input<typeof Save>;
const Changes = z.object({
  posts: z.array(z.object({ ...Seen.shape, date: iso })).min(1).max(200),
  operation: Input.shape.operation,
  at: iso.optional(),
});

const LABEL: Record<Operation, string> = {
  draft: 'Moved to draft', schedule: 'Scheduled', publish: 'Publishing now', cancel: 'Cancelled', retry: 'Retrying', restart: 'Starting over',
};

const GONE = 'This post no longer exists. Refresh to see what changed.';
const CHANGED = 'This post changed since the page loaded. Refresh and try again.';
const NOT_YOURS = 'You can only change your own drafts, until they’re approved. Ask an editor.';
const UNSURE = 'Could not save the change. Refresh and check this post before trying again.';
const fail = (message: string): Result => ({ ok: false, message });

/**
 * Locked against the publisher: it skips a post being changed, and a post it already took shows as publishing here. Read in a
 * second query, because one that waited for the lock would return the post as it was before the wait.
 */
async function lock(tx: Tx, ids: string[]) {
  await tx.select({ id: posts.id }).from(posts).where(inArray(posts.id, ids)).orderBy(posts.id).for('update');
  const rows = await tx.execute<Parameters<typeof toPost>[0]>(sql`${postRows} where p.id = any(${sql.param(ids)}::text[])`);
  return new Map(rows.map(row => [row.id, toPost(row)]));
}

async function apply(tx: Tx, id: string, operation: Operation, at: Date) {
  const mine = eq(posts.id, id), updated_at = sql`now()`;
  switch (operation) {
    case 'cancel': return void await tx.delete(posts).where(mine);
    case 'draft': return void await tx.update(posts).set({ state: 'draft', updated_at }).where(mine);
    // The saved upload stays, so the publisher asks the platform about it before sending anything. Only starting over drops it.
    default: await tx.update(posts).set({
      state: 'queued', publish_at: at, attempts: 0, next_at: null, error: null, needs_approval: false, updated_at,
      ...(operation === 'restart' && { upload: null, upload_started_at: null }),
    }).where(mine);
  }
}

async function change(tx: Tx, { id, version, date, operation, at }: z.output<typeof Input>, editor: boolean): Promise<Result> {
  const post = (await lock(tx, [id])).get(id);
  if (!post) return fail(GONE);
  if (!same(post.publishDate, date) || (version && version !== post.version)) return fail(CHANGED);
  if (post.needsApproval && !version && operation !== 'cancel') return fail('Look at this draft in Publishing to approve it.');
  if (!editor && (operation !== 'cancel' || !mayChange(editor, post))) return fail(NOT_YOURS);
  const why = postProblem(operation, post, at);
  if (why) return fail(why);
  await apply(tx, id, operation, operation === 'schedule' ? new Date(at ?? post.publishDate) : new Date());
  if (post.videoId) await syncVideo(tx, post.videoId, `${LABEL[operation]} \u00b7 ${post.integration.name} on ${platform(post.integration.providerIdentifier).name}`);
  return { ok: true, message: operation === 'cancel' ? 'Post cancelled.' : 'Post updated.' };
}

/** Rolls back what the transaction did so far, with a message for the user. */
class Refuse extends Error {}

/** Runs a change for whoever is signed in, all of it or none. */
async function run<T>(schema: z.ZodType<T>, input: unknown, fallback: string, work: (tx: Tx, input: T, editor: boolean) => Promise<string>): Promise<Result> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Sign in to make changes.');
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues.find(issue => issue.code !== 'invalid_type' && issue.code !== 'invalid_format')?.message ?? fallback);
  let message: string;
  try {
    const editor = await can('editor');
    message = await write(async tx => {
      const over = await scheduleLimit(tx), done = await work(tx, parsed.data, editor);
      const problem = await over();
      if (problem) throw new Refuse(problem);
      return done;
    });
  } catch (error) {
    if (refusal(error)?.code === 'P0601') return fail('This video expired. Replace it before scheduling or retrying.');
    if (error instanceof Refuse) return fail(error.message);
    console.error(error);
    return fail(UNSURE);
  }
  expireDue();
  return { ok: true, message };
}

const early = (at: string) => !(Date.parse(at) >= Date.now() + LEAD_MS && Date.parse(at) <= Date.now() + 365 * 86_400_000);
const TOO_EARLY = 'Pick a time at least 2 minutes ahead and within a year.';

/** Changes one post. `date` and `version` are what the page showed; `at` (schedule only) is the new UTC time. */
export async function changePost(input: { id: string; version?: string; date: string; operation: Operation; at?: string }): Promise<Result> {
  return run(Input, input, 'Choose a valid post and time.', async (tx, input, editor) => {
    if (input.at && input.operation !== 'schedule') throw new Refuse('Only scheduling takes a new time.');
    if (input.at && early(input.at)) throw new Refuse(TOO_EARLY);
    const result = await change(tx, input, editor);
    if (!result.ok) throw new Refuse(result.message);
    return result.message;
  });
}

/** The same change to several posts, all or none. */
export async function changePosts(input: z.input<typeof Changes>): Promise<Result> {
  return run(Changes, input, 'Choose valid posts and a time.', async (tx, { posts, operation, at }, editor) => {
    if (at && (operation !== 'schedule' || early(at))) throw new Refuse(TOO_EARLY);
    // Always in the same order, so two people changing the same posts can't wait for each other.
    for (const post of posts.toSorted((a, b) => (a.id < b.id ? -1 : 1))) {
      const result = await change(tx, { ...post, operation, at }, editor);
      if (!result.ok) throw new Refuse(result.message);
    }
    const n = posts.length === 1 ? 'Post' : `${posts.length} posts`;
    return { draft: `${n} moved to drafts.`, schedule: `${n} scheduled.`, publish: `${n} on the way.`, cancel: `${n} deleted.`, retry: `Trying ${posts.length === 1 ? 'it' : 'them'} again.`, restart: 'Starting over.' }[operation];
  });
}

/** Saves a video's posts, all or none. Their states stay as they are, except that a failed post with a new time is scheduled again. */
export async function saveVideo(input: SaveInput): Promise<Result> {
  return run(Save, input, 'Check the post details.', async (tx, { posts: seen, tags, firstComment, cover, at, schedule, uploadId }, editor) => {
    if (uploadId || cover) await keepUploads(tx);
    const current = await lock(tx, seen.map(p => p.id));
    const file = async (id: string, kind: 'video' | 'cover') => {
      const row = await asset(tx, 'upload', id, kind);
      if (!row) throw new Refuse(`This ${kind} is no longer available. Add it again.`);
      return row.path;
    };
    const media = uploadId && await file(uploadId, 'video');
    const image = cover && await file(cover.uploadId, 'cover');
    for (const { id, version, words } of seen) {
      const post = current.get(id);
      if (!post) throw new Refuse(GONE);
      const why = editProblem(post, !!words);
      if (why) throw new Refuse(why);
      if (post.version !== version) throw new Refuse(CHANGED);
      if (!mayChange(editor, post)) throw new Refuse(NOT_YOURS);
      const { providerIdentifier: identifier, name } = post.integration;
      // Alerts take the last change to a failed post as when it failed. Any update gives the row a new version.
      const updated_at = sql`case when ${posts.state} = 'failed' then ${posts.updated_at} else now() end`;
      if (!words) {
        await tx.update(posts).set({ updated_at }).where(eq(posts.id, id));
        continue;
      }
      const { key } = platform(identifier);
      const title = hasTitle(key) ? words.title : post.title;
      const wrong = textProblem(identifier, name, title, words.caption);
      if (wrong) throw new Refuse(wrong);
      if (media && post.videoId) throw new Refuse('A library video can’t be swapped for another one. Delete this post and make a new one.');
      // What is undefined keeps what the post has.
      await tx.update(posts).set({
        title, caption: words.caption, visibility: key === 'youtube' ? words.visibility : 'public', options: platformOptions(key, words.options), updated_at,
        made_with_ai: key === 'facebook' ? undefined : words.madeWithAi, first_comment: firstComment, media_url: media, upload_id: uploadId,
        ...(cover !== undefined && { cover_upload_id: cover?.uploadId ?? null, cover_url: image ?? null, cover_ms: cover?.ms ?? null }),
      }).where(eq(posts.id, id));
      const approve = schedule && post.state === 'DRAFT';
      const moved = at && !same(at, post.publishDate);
      if (!approve && !moved) continue;
      if (approve && !editor) throw new Refuse(NOT_YOURS);
      const when = at ?? post.publishDate;
      if (early(when)) throw new Refuse(TOO_EARLY);
      if (approve || post.state === 'ERROR') await apply(tx, id, 'schedule', new Date(when));
      else await tx.update(posts).set({ publish_at: new Date(when) }).where(eq(posts.id, id));
      if (post.videoId) await syncVideo(tx, post.videoId, `${LABEL.schedule} \u00b7 ${name} on ${platform(identifier).name}`);
    }
    if (tags) await setTags(tx, seen.map(p => p.id), tags);
    return schedule ? 'Scheduled.' : 'Saved.';
  });
}
