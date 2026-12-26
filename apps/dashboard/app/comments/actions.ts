'use server';

import { revalidatePath } from 'next/cache';
import postgres from 'postgres';
import { z } from 'zod';
import { BankContent, isId, type Mode, type Reply, type State } from '../../lib/comments';
import { write } from '../../lib/data';
import { requireWrite } from '../../lib/studio';

export type Result = { ok: boolean; text: string; version?: string } | null;

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const SAVE_FAILED = 'Could not save. Check the dashboard database permissions and migrations.';

async function guarded(run: () => Promise<Result>): Promise<Result> {
  try { await requireWrite(); } catch (error) { return { ok: false, text: message(error) }; }
  try {
    return await run();
  } catch (error) {
    if (error instanceof postgres.PostgresError && error.constraint_name === 'comment_settings_active') {
      return { ok: false, text: 'Someone else on Glacier already handles comments for this account. They have to turn it off or disconnect it first.' };
    }
    console.error(error);
    return { ok: false, text: SAVE_FAILED };
  } finally {
    revalidatePath('/comments');
    revalidatePath('/settings');
  }
}

/** Stops (or resumes) loading and sending comments. */
export async function setCommentsPaused(_: Result, form: FormData): Promise<Result> {
  return guarded(async () => {
    const choice = form.get('paused');
    if (choice !== 'true' && choice !== 'false') return { ok: false, text: 'Reload the page and try again.' };
    await write(tx => tx`update publication_control set comments_paused = ${choice === 'true'}`);
    return { ok: true, text: choice === 'true' ? 'Comments paused.' : 'Comments resumed.' };
  });
}

const MODES = ['off', 'shadow', 'live'] as const;
const flag = z.enum(['true', 'false']).transform(v => v === 'true');
const Settings = z.object({
  channel: z.uuid(),
  mode: z.enum(MODES),
  first: z.literal('on').optional(),
  replies: z.literal('on').optional(),
  limit: z.coerce.number().int('Use a whole number for the daily limit.').min(1, 'Allow at least 1 reply a day.').max(500, 'The daily limit is at most 500.'),
  authorize: z.string().optional(),
  // What the operator saw; any change since then is refused so nobody overwrites a newer setting.
  seen_account: z.string(),
  seen_mode: z.enum(MODES),
  seen_first: flag,
  seen_replies: flag,
  seen_limit: z.coerce.number().int(),
});

/**
 * Saves one account's comment automation under a row lock. Going live needs explicit authorization of this exact native
 * account. Turning automation on, or shadow to live, moves the activation cutoff so nothing earlier (shadow included) is
 * ever answered automatically; enabling a feature moves its own cutoff. Comments load whenever the mode isn't off.
 */
export async function saveSettings(_: Result, form: FormData): Promise<Result> {
  return guarded(async () => {
    const parsed = Settings.safeParse(Object.fromEntries(form));
    if (!parsed.success) return { ok: false, text: parsed.error.issues[0].message };
    const s = parsed.data;
    const first = !!s.first;
    const replies = !!s.replies;
    return write(async tx => {
      const [row] = await tx<{ account_id: string; mode: Mode; first_enabled: boolean; replies_enabled: boolean; daily_limit: number }[]>`
        select account_id, mode, first_enabled, replies_enabled, daily_limit from comment_settings where channel_id = ${s.channel} for update`;
      if (!row) return { ok: false, text: 'This account is no longer registered. Reload the page.' };
      if (row.account_id !== s.seen_account || row.mode !== s.seen_mode || row.first_enabled !== s.seen_first
        || row.replies_enabled !== s.seen_replies || row.daily_limit !== s.seen_limit) {
        return { ok: false, text: 'These settings changed since you opened them. Reload and check them again.' };
      }
      if (s.mode === 'live' && row.mode !== 'live' && s.authorize !== row.account_id) {
        return { ok: false, text: 'Authorize live replies for this account before going live.' };
      }
      const activate = (row.mode === 'off' && s.mode !== 'off') || (row.mode === 'shadow' && s.mode === 'live');
      const firstOn = activate || !row.first_enabled;
      const repliesOn = activate || !row.replies_enabled;
      await tx`update comment_settings set mode = ${s.mode}, first_enabled = ${first}, replies_enabled = ${replies}, daily_limit = ${s.limit},
          enabled_at = case when ${activate} or (enabled_at is null and ${s.mode !== 'off'}) then now() else enabled_at end,
          first_since = case when not ${first} then null when ${firstOn} then now() else coalesce(first_since, now()) end,
          replies_since = case when not ${replies} then null when ${repliesOn} then now() else coalesce(replies_since, now()) end,
          updated_at = now()
        where channel_id = ${s.channel}`;
      return { ok: true, text: s.mode === 'live' && row.mode !== 'live' ? 'Live. New comments from now on can get approved replies.' : 'Settings saved.' };
    });
  });
}

const parseBank = (form: FormData) => {
  let replies: unknown;
  try { replies = JSON.parse(String(form.get('replies') ?? '[]')); } catch { return null; }
  return BankContent.safeParse({ first_comment: form.get('first_comment') ?? '', replies });
};

/**
 * Creates or edits a reply bank. Any edit removes approval: approval only ever covers content the operator saw saved.
 * Edits are refused when the bank changed since it was opened (a new draft, another editor or an approval).
 */
export async function saveBank(form: FormData): Promise<Result> {
  return guarded(async () => {
    const parsed = parseBank(form);
    if (!parsed) return { ok: false, text: 'Reload the page and try again.' };
    if (!parsed.success) return { ok: false, text: parsed.error.issues[0].message };
    const { first_comment, replies } = parsed.data;
    const id = form.get('id');
    if (id) {
      const version = form.get('version');
      if (!isId(id) || typeof version !== 'string') return { ok: false, text: 'Reload the page and try again.' };
      const { count } = await write(tx => tx`update comment_templates set first_comment = ${first_comment}, replies = ${tx.json(replies)},
        approved_at = null, updated_at = now() where id = ${id} and xmin::text = ${version}`);
      if (!count) return { ok: false, text: 'This set changed since you opened it. Reload and review it again.' };
      return { ok: true, text: 'Saved as a draft. Review it, then approve.' };
    }
    const video = form.get('video');
    const brand = form.get('brand');
    // A video bank belongs to the video's brand; a brand default has no video.
    const [created] = await write(async tx => video
      ? isId(video) ? await tx`insert into comment_templates (niche_id, video_id, first_comment, replies)
          select t.niche_id, v.id, ${first_comment}, ${tx.json(replies)} from videos v join tips t on t.id = v.tip_id where v.id = ${video}
          on conflict do nothing returning id` : []
      : isId(brand) ? await tx`insert into comment_templates (niche_id, first_comment, replies)
          select id, ${first_comment}, ${tx.json(replies)} from niches where id = ${brand}
          on conflict do nothing returning id` : []);
    if (!created) return { ok: false, text: 'A set was created in the meantime, or this video or brand no longer exists. Reload to review it.' };
    return { ok: true, text: 'Saved as a draft. Review it, then approve.' };
  });
}

/** Approves exactly the saved version the operator reviewed, after re-checking its content. */
export async function approveBank(_: Result, form: FormData): Promise<Result> {
  return guarded(async () => {
    const id = form.get('id');
    const version = form.get('version');
    if (!isId(id) || typeof version !== 'string') return { ok: false, text: 'Reload the page and try again.' };
    return write(async tx => {
      const [bank] = await tx<{ first_comment: string; replies: unknown }[]>`
        select first_comment, replies from comment_templates where id = ${id} and xmin::text = ${version} for update`;
      if (!bank) return { ok: false, text: 'This set changed since you opened it. Reload and review it again.' };
      const checked = BankContent.safeParse(bank);
      if (!checked.success) return { ok: false, text: `Fix this set before approving: ${checked.error.issues[0].message}` };
      if (!checked.data.first_comment && !checked.data.replies.length) return { ok: false, text: 'Add a first comment or a reply before approving.' };
      // Approval binds the saved text as-is, so it must already be in the trimmed form the checks ran on.
      const fields = (replies: Reply[]) => JSON.stringify(replies.map(r => [r.intent, r.description, r.keyword, r.text]));
      if (checked.data.first_comment !== bank.first_comment || fields(checked.data.replies) !== fields(bank.replies as Reply[])) {
        return { ok: false, text: 'Save this set once (it trims extra spaces), then approve it.' };
      }
      await tx`update comment_templates set approved_at = now() where id = ${id}`;
      return { ok: true, text: 'Approved. Only this saved version is used.' };
    });
  });
}

export async function revokeBank(_: Result, form: FormData): Promise<Result> {
  return guarded(async () => {
    const id = form.get('id');
    const version = form.get('version');
    if (!isId(id) || typeof version !== 'string') return { ok: false, text: 'Reload the page and try again.' };
    const { count } = await write(tx => tx`update comment_templates set approved_at = null where id = ${id} and xmin::text = ${version}`);
    if (!count) return { ok: false, text: 'This set changed. Reload and review it again.' };
    return { ok: true, text: 'Approval revoked. Nothing from this set is sent until it is approved again.' };
  });
}

// Every move names the only states it may start from, so a decision made on a stale view never applies.
const MOVES: Record<string, { from: State[]; to: State; done: string }> = {
  reply: { from: ['review', 'replied'], to: 'ready', done: 'Reply queued.' },
  ignore: { from: ['review', 'quarantined'], to: 'ignored', done: 'Nothing will be sent.' },
  cancel: { from: ['ready'], to: 'review', done: 'Back in review. Nothing was sent.' },
  review: { from: ['failed'], to: 'review', done: 'Back in review.' },
  sent: { from: ['unknown'], to: 'replied', done: 'Marked as sent.' },
  unsent: { from: ['unknown'], to: 'failed', done: 'Marked as not sent. Move it back to review to answer it.' },
};

export async function moderate(form: FormData): Promise<Result> {
  return guarded(async () => {
    const id = form.get('id');
    const name = String(form.get('move'));
    const move = name === 'undo' ? MOVES.cancel : Object.hasOwn(MOVES, name) ? MOVES[name] : null;
    if (!isId(id) || !move) return { ok: false, text: 'Reload the page and try again.' };
    const stale = { ok: false, text: 'This comment changed since you opened it. Reload and check it again.' };
    if (move.to !== 'ready') {
      // Dropping another reply to a comment that already got one leaves it as it was: replied.
      const { count } = await write(tx => tx`update comments c set updated_at = now(),
          state = case when ${name === 'ignore'} and reply_id is not null then 'replied' else ${move.to} end,
          response = case when ${name === 'ignore'} and reply_id is not null
            then (select s.body from comments s where s.channel_id = c.channel_id and s.external_id = c.reply_id) else response end,
          manual = case when ${move.to === 'review'} then false else manual end,
          error = case when ${move.to === 'failed'} then 'Marked not sent by an operator' when ${name === 'ignore'} and reply_id is not null then null else error end
        where id = ${id} and state in ${tx(move.from)}
          ${name === 'undo' ? tx`and manual and xmin::text = ${String(form.get('version'))}` : tx``}`);
      return count ? { ok: true, text: move.done } : stale;
    }
    // Answering again has to be asked for: a page still showing the comment as unanswered must not send a second reply.
    const seen: State = form.get('seen') === 'replied' ? 'replied' : 'review';
    const text = String(form.get('text') ?? '').trim();
    if (!text) return { ok: false, text: 'Write the reply first.' };
    if (text.length > 500) return { ok: false, text: 'Keep replies to 500 characters.' };
    return write(async tx => {
      // Settings and pause are read under lock: a manual reply is only queued while this account is live and nothing is paused.
      const [row] = await tx<{ mode: Mode; paused: boolean; active: boolean }[]>`
        select s.mode, p.comments_paused as paused, n.status = 'active' as active
        from comments c join comment_settings s on s.channel_id = c.channel_id
        join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id cross join publication_control p
        where c.id = ${id} and c.state = ${seen} for update of c, s for share of p, n`;
      if (!row) return stale;
      if (row.mode !== 'live') return { ok: false, text: 'This account isn’t live. Turn on live replies in Settings first.' };
      if (row.paused) return { ok: false, text: 'Comments are paused. Resume them before replying.' };
      if (!row.active) return { ok: false, text: 'Replies are paused for this brand. Turn them on in Channels first.' };
      const [queued] = await tx<{ version: string }[]>`update comments set state = 'ready', manual = true, response = ${text},
        error = null, updated_at = now() where id = ${id} returning xmin::text as version`;
      return { ok: true, text: move.done, version: queued.version };
    });
  });
}
