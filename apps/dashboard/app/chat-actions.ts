'use server';

import { and, eq, inArray, reason, sql } from '@glacier/database';
import { chat_changes } from '@glacier/database/schema';
import { z } from 'zod';
import { currentAlerts, DECISION_COLUMNS, type Action } from '../lib/assistant-changes';
import { MAX_REPLY, type ChangeResult, type Decision } from '../lib/chat';
import { alertSettings, read, write } from '../lib/data';
import { platform } from '../lib/format';
import { requireWrite } from '../lib/studio';
import { createBrand, deleteBrand, moveChannel, renameBrand, saveBrand } from './brands/actions';
import { approveBank, moderate, revokeBank, saveBank, saveComments, setCommentsPaused } from './comments/actions';
import { changePost, saveVideo } from './publishing/actions';
import { publish } from './publishing/new/actions';
import { changeTag, createTag, deleteTag } from './publishing/tags/actions';
import { changeAlerts } from './settings/actions';

/** `action` comes back changed when a second try should do less, or an undo becomes possible. */
type Outcome = { results: ChangeResult[]; action: Action };

const form = (fields: object) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) data.set(key, value);
  return data;
};

/** Fits a page's message to a card: nothing to refresh. */
const plain = (message: string) => message
  .replace('since the page loaded. Refresh and try again.', 'after this card was made. Ask again to get a new one.').trim();

async function changePosts(action: Action & { type: 'posts' }): Promise<Outcome> {
  const posts: (typeof action.posts[number] & { done: boolean; message: string })[] = [];
  for (const post of action.posts) {
    // Trying again leaves alone what already went through.
    const { ok, message } = post.done ? { ok: true, message: '' }
      : await changePost({ id: post.id, date: post.date, operation: action.operation, at: post.at });
    posts.push({ ...post, done: ok, message });
  }
  // One line per video when all of it worked, otherwise one per platform.
  const results = [...Map.groupBy(posts, p => `${p.title} ${p.date} ${p.at}`).values()].flatMap((group): ChangeResult[] => {
    const row = (list: typeof posts, ok: boolean): ChangeResult => ({
      ok, platforms: list.map(p => p.platform), text: ok ? list[0].said : `${platform(list[0].platform).name} didn't change`,
      detail: ok ? list[0].title : `${list[0].title}: ${plain(list[0].message)}`,
      ...(action.operation !== 'cancel' && { href: `/publishing?post=${encodeURIComponent(list[0].id)}` }),
    });
    return group.every(p => p.done) ? [row(group, true)] : group.map(p => row([p], p.done));
  });
  return { results, action: { ...action, posts: posts.map(({ message: _, ...post }) => post) } };
}

/** Runs a confirmed change through the same action its page uses, so every check there applies here. */
async function run(action: Action): Promise<Outcome> {
  const one = (ok: boolean, text: string, detail?: string, href?: string, next = action): Outcome => ({ results: [{ ok, text, detail, href }], action: next });
  switch (action.type) {
    case 'posts': return changePosts(action);
    case 'comment': {
      const result = await moderate(form({ id: action.id, move: action.move, text: action.text ?? '', seen: action.seen ?? '' }));
      if (!result?.ok) return one(false, action.move === 'reply' ? 'Reply not sent' : action.move === 'ignore' ? 'Not ignored' : 'Nothing changed', result?.text);
      return action.move === 'reply' ? one(true, 'Reply queued', action.text, undefined, { ...action, version: result.version }) : one(true, action.move === 'ignore' ? 'Comment ignored' : result.text);
    }
    case 'publish': {
      const { ok, message } = await publish(action.input);
      return one(ok, ok ? message : 'Not posted', ok ? action.title : plain(message), '/publishing');
    }
    case 'pause': {
      const result = await setCommentsPaused(null, form({ paused: String(action.paused) }));
      return one(!!result?.ok, result?.ok ? result.text : 'This needs another look', result?.ok ? undefined : result?.text, '/comments');
    }
    case 'brand': {
      const { fields, comments, ...rest } = action, href = `/brands/${action.id}`;
      const problem = fields ? await saveBrand(form(fields)) : '';
      if (problem) return one(false, 'This needs another look', problem, href);
      const result = comments ? await saveComments(null, form(comments)) : null;
      // Trying again leaves alone what already went through.
      if (comments && !result?.ok) return one(false, fields ? 'Comment settings didn’t change' : 'This needs another look', result?.text, href, { ...rest, comments });
      return one(true, `${action.name} updated`, undefined, href);
    }
    case 'alerts': {
      const rules = { ...currentAlerts(await alertSettings()), ...action.rules };
      const result = await changeAlerts(null, form(Object.fromEntries(Object.entries(rules).filter(([, on]) => on).map(([key]) => [key, 'on']))));
      return one(!!result?.ok, result?.ok ? 'Alerts saved' : 'Alerts not saved', result?.ok ? undefined : result?.text, '/settings');
    }
    case 'edit': {
      const { ok, message } = await saveVideo(action.input);
      return one(ok, ok ? message : 'Not saved', ok ? action.title : plain(message), `/publishing?post=${encodeURIComponent(action.input.posts[0].id)}`);
    }
    case 'replies': {
      const fields = form(action.fields);
      const result = action.what === 'save' ? await saveBank(fields) : await (action.what === 'approve' ? approveBank : revokeBank)(null, fields);
      return one(!!result?.ok, result?.ok ? result.text : 'Nothing changed', result?.ok ? action.name : result?.text, `/brands/${action.brandId}/replies`);
    }
    case 'tag': {
      const result = await { create: createTag, change: changeTag, delete: deleteTag }[action.what](action.tag);
      return one(result.ok, result.ok ? `Tag ${action.what}d` : 'Tag not saved', result.ok ? result.tag.name : result.message);
    }
    case 'setup': {
      const fields = form(action.fields);
      if (action.what === 'create') {
        const made = await createBrand(fields);
        return 'id' in made ? one(true, 'Brand made', action.name, `/brands/${made.id}`) : one(false, 'Brand not made', made.problem);
      }
      const { problem, href = '/brands' } = action.what === 'delete' ? await deleteBrand(action.fields.brand)
        : { problem: await (action.what === 'rename' ? renameBrand : moveChannel)(fields), href: undefined };
      return one(!problem, problem ? 'Nothing changed' : { rename: 'Brand renamed', move: 'Channel moved', delete: 'Brand deleted' }[action.what], problem || action.name, href);
    }
  }
}

const Input = z.object({ id: z.uuid(), choice: z.enum(['confirm', 'dismiss', 'undo']), reply: z.string().trim().optional() });

/**
 * Decides one card. The browser sends only which card, plus an edited comment reply: what the card does was saved when it was
 * offered. Claiming the row first means a double click, or two tabs, run it once. The role asked for here is the least any
 * card needs: the action behind the card checks its own.
 */
export async function decide(input: z.input<typeof Input>): Promise<Decision | { error: string }> {
  try { await requireWrite('contributor'); } catch (error) { return { error: reason(error) }; }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { error: 'Reload the page and try again.' };
  const { id, choice, reply } = parsed.data;
  if (reply !== undefined && (!reply || reply.length > MAX_REPLY)) return { error: reply ? `Keep the reply to ${MAX_REPLY} characters.` : 'Write the reply first.' };
  const current = async (): Promise<Decision | { error: string }> => {
    const [row] = await read(tx => tx.execute<Decision>(sql`select ${sql.raw(DECISION_COLUMNS)} from chat_changes where id = ${id}`));
    return row ?? { error: 'This card no longer exists. Ask again.' };
  };
  const finish = async (state: Decision['state'], { results, action }: { results: ChangeResult[] | null; action: Action }) => {
    await write(async tx => tx.update(chat_changes).set({ state, results, action }).where(eq(chat_changes.id, id)));
    return current();
  };
  try {
    if (choice === 'dismiss') {
      await write(async tx => tx.update(chat_changes).set({ state: 'dismissed', decided_at: sql`now()` })
        .where(and(eq(chat_changes.id, id), inArray(chat_changes.state, ['waiting', 'failed']))));
      return await current();
    }
    const [claimed] = await write(async tx => tx.update(chat_changes).set({ state: 'working', decided_at: sql`now()` }).where(and(eq(chat_changes.id, id), choice === 'undo'
      ? sql`state = 'done' and action->>'version' is not null` : sql`(state in ('waiting', 'failed') or (state = 'working' and decided_at < now() - interval '6 minutes'))`))
      .returning({ action: sql<Action>`${chat_changes.action}` }));
    if (!claimed) return await current();
    const { action } = claimed;
    if (choice === 'undo' && action.type === 'comment') {
      const { version, ...rest } = action;
      const result = await moderate(form({ id: action.id, move: 'undo', version: version! }));
      return result?.ok ? await finish('waiting', { results: null, action: rest })
        : await finish('done', { results: [{ ok: true, text: 'Too late to undo', detail: 'This reply already went out, or is on its way.' }], action: rest });
    }
    const wanted = action.type === 'comment' && action.move === 'reply' && reply ? { ...action, text: reply } : action;
    const outcome = await run(wanted).catch((error): Outcome => {
      console.error(error);
      return { results: [{ ok: false, text: 'Not confirmed', detail: 'This may have gone through. Check before trying again.' }], action: wanted };
    });
    return await finish(outcome.results.every(r => r.ok) ? 'done' : 'failed', outcome);
  } catch (error) {
    console.error(error);
    return { error: 'Glacier lost track of this change. Reload the page to see what happened.' };
  }
}
