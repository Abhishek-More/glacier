'use server';

import { z } from 'zod';
import { currentAlerts, DECISION_COLUMNS, type Action } from '../lib/assistant-changes';
import { MAX_REPLY, type ChangeResult, type Decision } from '../lib/chat';
import { alertSettings } from '../lib/data';
import { platform } from '../lib/format';
import { requireWrite, writeDb } from '../lib/studio';
import { saveAutomation, setPaused } from './automation/actions';
import { moderate, setCommentsPaused } from './comments/actions';
import { changePost } from './publishing/actions';
import { publish } from './publishing/new/actions';
import { changeAlerts } from './settings/actions';
import { createScript, generateVideo, retryScript, retryVideo } from './videos/new/actions';

/** `action` comes back changed when a second try should do less, or an undo becomes possible. */
type Outcome = { results: ChangeResult[]; action: Action };

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

/** Fits a page's message to a card: no request names such as "Postiz POST posts failed (400): ", and nothing to refresh. */
const plain = (message: string) => message.replace(/Postiz (GET|POST|PUT|DELETE) \S+ failed \(\d+\)(: )?/, '')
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

const SCRIPT = {
  write: { run: createScript, said: 'Writing the script' }, rewrite: { run: retryScript, said: 'Writing the script again' },
  render: { run: generateVideo, said: 'Making the video' }, retry: { run: retryVideo, said: 'Making the video again' },
};

/** Runs a confirmed change through the same action its page uses, so every check there applies here. */
async function run(action: Action): Promise<Outcome> {
  const one = (ok: boolean, text: string, detail?: string, href?: string, next = action): Outcome => ({ results: [{ ok, text, detail, href }], action: next });
  switch (action.type) {
    case 'posts': return changePosts(action);
    case 'comment': {
      const result = await moderate(form({ id: action.id, move: action.move, text: action.text ?? '' }));
      if (!result?.ok) return one(false, action.move === 'reply' ? 'Reply not sent' : 'Not ignored', result?.text);
      return action.move === 'reply' ? one(true, 'Reply queued', action.text, undefined, { ...action, version: result.version }) : one(true, 'Comment ignored');
    }
    case 'publish': {
      const { ok, message } = await publish(action.input);
      return one(ok, ok ? message : 'Not posted', ok ? action.title : plain(message), '/publishing');
    }
    case 'script': {
      const { run: start, said } = SCRIPT[action.operation];
      const problem = await start('', form({ [action.operation === 'write' ? 'tipId' : 'id']: action.id, brief: action.brief }));
      return one(!problem, problem ? 'Not started' : said, problem || action.title, '/videos/new');
    }
    case 'pause': {
      const result = await (action.what === 'posting' ? setPaused : setCommentsPaused)(null, form({ paused: String(action.paused) }));
      return one(!!result?.ok, result?.ok ? result.text : 'This needs another look', result?.ok ? undefined : result?.text, action.what === 'posting' ? '/automation' : '/comments');
    }
    case 'brand': {
      const result = await saveAutomation(form(action.fields));
      return one(result!.ok, result!.ok ? `${action.name} updated` : 'This needs another look', result!.text, '/automation');
    }
    case 'alerts': {
      const rules = { ...currentAlerts(await alertSettings()), ...action.rules };
      const result = await changeAlerts(null, form(Object.fromEntries(Object.entries(rules).filter(([, on]) => on).map(([key]) => [key, 'on']))));
      return one(!!result?.ok, result?.ok ? 'Alerts saved' : 'Alerts not saved', result?.ok ? undefined : result?.text, '/settings');
    }
  }
}

const Input = z.object({ id: z.uuid(), choice: z.enum(['confirm', 'dismiss', 'undo']), reply: z.string().trim().optional() });

/**
 * Decides one card. The browser sends only which card, plus an edited comment reply: what the card does was saved when it was
 * offered. Claiming the row first means a double click, or two tabs, run it once.
 */
export async function decide(input: z.input<typeof Input>): Promise<Decision | { error: string }> {
  try { await requireWrite(); } catch (error) { return { error: (error as Error).message }; }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { error: 'Reload the page and try again.' };
  const { id, choice, reply } = parsed.data;
  if (reply !== undefined && (!reply || reply.length > MAX_REPLY)) return { error: reply ? `Keep the reply to ${MAX_REPLY} characters.` : 'Write the reply first.' };
  const sql = writeDb();
  const current = async (): Promise<Decision | { error: string }> => {
    const [row] = await sql<Decision[]>`select ${sql.unsafe(DECISION_COLUMNS)} from chat_changes where id = ${id}`;
    return row ?? { error: 'This card no longer exists. Ask again.' };
  };
  const finish = async (state: Decision['state'], { results, action }: { results: ChangeResult[] | null; action: Action }) => {
    await sql`update chat_changes set state = ${state}, results = ${results && sql.json(results as never)}, action = ${sql.json(action as never)} where id = ${id}`;
    return current();
  };
  try {
    if (choice === 'dismiss') {
      await sql`update chat_changes set state = 'dismissed', decided_at = now() where id = ${id} and state in ('waiting', 'failed')`;
      return await current();
    }
    const [claimed] = await sql<{ action: Action }[]>`update chat_changes set state = 'working', decided_at = now() where id = ${id} and ${choice === 'undo'
      ? sql`state = 'done' and action->>'version' is not null` : sql`(state in ('waiting', 'failed') or (state = 'working' and decided_at < now() - interval '6 minutes'))`} returning action`;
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
