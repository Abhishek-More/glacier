'use server';

import type postgres from 'postgres';
import { z } from 'zod';
import { write } from '../../lib/data';
import { platform } from '../../lib/format';
import { editProblem, LEAD_MS, mayChange, postProblem, same, textProblem, titleFor, type Operation } from '../../lib/post-rules';
import { postRows, toPost, type Post } from '../../lib/posts';
import { expireDue, syncVideo } from '../../lib/queue';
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
const Edit = z.object({
  ...Seen.shape,
  tags: z.array(z.uuid()).max(50, 'Use up to 50 tags.'),
  /** Everything but the tags. Left out when only those change. */
  words: z.object({
    title: z.string().trim(),
    caption: z.string().trim(),
    visibility: z.enum(['public', 'private', 'unlisted']),
    madeWithAi: z.boolean(),
    /** Left out to keep the one it has. */
    cover: z.object({ uploadId: z.uuid(), ms: z.number().int().min(0).nullable() }).nullable().optional(),
    /** Other posts that get the same title and caption. */
    also: z.array(Seen).max(MAX_CHANNELS),
  }).optional(),
});
export type EditInput = z.input<typeof Edit>;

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
async function lock(tx: postgres.TransactionSql, ids: string[]) {
  await tx`select 1 from posts where id in ${tx(ids)} order by id for update`;
  const rows = await tx<Parameters<typeof toPost>[0][]>`${postRows(tx)} where p.id in ${tx(ids)}`;
  return new Map(rows.map(row => [row.id, toPost(row)]));
}

function apply(tx: postgres.TransactionSql, id: string, operation: Operation, at: Date) {
  switch (operation) {
    case 'cancel': return tx`delete from posts where id = ${id}`;
    case 'draft': return tx`update posts set state = 'draft', updated_at = now() where id = ${id}`;
    // The saved upload stays, so the publisher asks the platform about it before sending anything. Only starting over drops it.
    default: return tx`update posts set state = 'queued', publish_at = ${at}, attempts = 0, next_at = null, error = null, needs_approval = false, updated_at = now()
      ${operation === 'restart' ? tx`, upload = null, upload_started_at = null` : tx``} where id = ${id}`;
  }
}

async function change(tx: postgres.TransactionSql, { id, version, date, operation, at }: z.output<typeof Input>, editor: boolean): Promise<Result> {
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

/** Changes one post. `date` and `version` are what the page showed; `at` (schedule only) is the new UTC time. */
export async function changePost(input: { id: string; version?: string; date: string; operation: Operation; at?: string }): Promise<Result> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Sign in to make changes.');
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return fail('Choose a valid post and time.');
  const { operation, at } = parsed.data;
  if (at && operation !== 'schedule') return fail('Only scheduling takes a new time.');
  if (at && !(Date.parse(at) >= Date.now() + LEAD_MS && Date.parse(at) <= Date.now() + 365 * 86_400_000)) {
    return fail('Pick a time at least 2 minutes ahead and within a year.');
  }

  let result: Result;
  try {
    const editor = await can('editor');
    result = await write(tx => change(tx, parsed.data, editor));
  } catch (error) {
    console.error(error);
    return fail(UNSURE);
  }
  if (result.ok) expireDue();
  return result;
}

/** Saves everything or nothing. The state, the time and whether it needs approval stay as they are. */
async function edit(tx: postgres.TransactionSql, { id, version, tags, words }: z.output<typeof Edit>, editor: boolean): Promise<Result> {
  const seen = [{ id, version }, ...words?.also ?? []];
  const posts = await lock(tx, seen.map(p => p.id));
  for (const { id, version } of seen) {
    const post = posts.get(id);
    if (!post) return fail(GONE);
    const why = editProblem(post, !!words);
    if (why) return fail(why);
    if (post.version !== version) return fail(CHANGED);
    if (!mayChange(editor, post)) return fail(NOT_YOURS);
  }

  // Alerts take the last change to a failed post as when it failed. Any update gives the row a new version.
  const touch = tx`updated_at = case when state = 'failed' then updated_at else now() end`;
  if (!words) await tx`update posts set ${touch} where id = ${id}`;
  else {
    const { title, caption, visibility, madeWithAi, cover } = words;
    const from = posts.get(id)!.integration.providerIdentifier;
    const titleOf = (p: Post) => titleFor(p.integration.providerIdentifier, from, p.title, title);
    for (const post of posts.values()) {
      const why = textProblem(post.integration.providerIdentifier, post.integration.name, titleOf(post), caption);
      if (why) return fail(why);
    }
    const [upload] = cover ? await tx<{ path: string }[]>`select path from manual_uploads where id = ${cover.uploadId} and kind = 'cover'` : [];
    if (cover && !upload) return fail('This cover is no longer available. Add it again.');
    for (const post of posts.values()) await tx`update posts set title = ${titleOf(post)}, caption = ${caption}, ${touch} where id = ${post.id}`;
    const { key } = platform(from);
    await tx`update posts set visibility = ${key === 'youtube' ? visibility : 'public'}
      ${key === 'instagram' ? tx`, made_with_ai = ${madeWithAi}` : tx``}
      ${cover === undefined ? tx`` : tx`, cover_url = ${upload?.path ?? null}, cover_ms = ${cover?.ms ?? null}`} where id = ${id}`;
  }
  await setTags(tx, [id], tags);
  return { ok: true, message: posts.size > 1 ? `${posts.size} posts updated.` : 'Post updated.' };
}

/** Edits a post that hasn't gone out, or only the tags of one that has. */
export async function editPost(input: EditInput): Promise<Result> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Sign in to make changes.');
  }
  const parsed = Edit.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Check the post details.');
  try {
    const editor = await can('editor');
    return await write(tx => edit(tx, parsed.data, editor));
  } catch (error) {
    console.error(error);
    return fail(UNSURE);
  }
}
