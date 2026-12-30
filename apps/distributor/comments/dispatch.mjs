import { randomInt } from 'node:crypto';
import { classify } from './ai.mjs';
import { budget } from './budget.mjs';

// Read only approved text, scoped to the channel's current brand. A video can replace
// a brand intent (all its variations), without replacing unrelated brand defaults.
async function bank(sql, niche, video) {
  const rows = await sql`select first_comment, replies, video_id from comment_templates
    where niche_id = ${niche} and (video_id is null or video_id = ${video}) and approved_at is not null
    order by video_id nulls last for share`;
  const specific = rows.find(r => r.video_id)?.replies ?? [];
  const defaults = rows.find(r => !r.video_id)?.replies ?? [];
  const intents = new Set(specific.map(r => r.intent));
  return {
    first: rows.find(r => r.first_comment)?.first_comment,
    replies: specific.concat(defaults.filter(r => !intents.has(r.intent))),
  };
}

// reply_id stays while another reply is on its way: it shows the comment was answered before.
async function finish(sql, job, state, error = null, replyId = null) {
  await sql`update comments set state = ${state}, error = ${error}, reply_id = coalesce(${replyId}::text, reply_id), updated_at = now()
    where id = ${job.id} and state = ${job.state}`;
}

const since = (job, start) => !!start && job.occurred_at > start;

// `own` is the first comment written for this post. It needs neither the account's switch for first comments nor its cutoff.
function eligible(s, job, own) {
  if (!s || s.mode === 'off' || +job.occurred_at < Date.now() - 30 * 86_400_000) return false;
  if (job.external_id) return job.author_id !== s.account_id;
  return since(job, s.enabled_at) && (!!own || (s.first_enabled && since(job, s.first_since)));
}

// Every viewer comment reaches the inbox. Only these may be answered without a person.
// Without an author, the limit per viewer can't be checked. A reply in a thread needs someone who read the rest of it.
const automatic = (s, job) => !!job.author_id && !job.thread_id && s.replies_enabled &&
  since(job, s.enabled_at) && since(job, s.replies_since);

async function decide(sql, channel, job, post, own) {
  if (job.manual) return { intent: null, text: job.response };
  if (own) return { intent: null, text: own };
  if (job.external_id && !(post.newest && automatic(channel, job))) return { state: 'review' };
  if (job.external_id) {
    const [answered] = await sql`select 1 from comments where channel_id = ${channel.channel_id} and thread_id = ${job.external_id} and state = 'own' limit 1`;
    // Someone already replied on the platform itself.
    if (answered) return { state: 'review' };
  }
  if (job.author_id) {
    const [frequent] = await sql`select 1 from comments where channel_id = ${channel.channel_id}
      and author_id = ${job.author_id} and state in ('replied','unknown','shadow')
      and updated_at > now() - interval '24 hours' offset 2 limit 1`;
    if (frequent) return { state: 'review', error: 'Viewer limit reached.' };
  }
  const { first, replies } = await bank(sql, channel.niche_id, job.video_id);
  if (!job.external_id) return { intent: null, text: first };
  let intent;
  try {
    intent = await classify(job.body, replies, budget(sql, channel.workspace_id));
  } catch {
    return { state: 'review', error: 'Classification unavailable. Review manually.' };
  }
  if (intent === 'QUARANTINE') return { state: 'quarantined' };
  if (intent === 'REVIEW') return { state: 'review' };
  const choices = replies.filter(r => r.intent === intent);
  if (!choices.length) return { state: 'review' };
  return { intent, text: choices[randomInt(choices.length)].text };
}

// Commit the claim BEFORE touching the platform. A crash or ambiguous response
// leaves a durable sending/unknown record, never a blind retry.
async function send(sql, channel, api, job, own) {
  let limited;
  await sql.begin(async tx => {
    const [control] = await tx`select comments_paused from publication_control
      where workspace_id = (select workspace_id from niches where id = ${channel.niche_id}) for share`;
    const [s] = await tx`select s.* from comment_settings s join channels c on c.id = s.channel_id where s.channel_id = ${channel.channel_id}
      and c.niche_id = ${channel.niche_id} and s.account_id = ${channel.account_id} for update of s for share of c`;
    if (!eligible(s, job, own) || s.mode !== 'live') return finish(tx, job, 'ignored', 'Channel settings changed.');
    if (job.external_id && !job.manual && !automatic(s, job)) return finish(tx, job, 'review');
    if (!control || control.comments_paused || s.limited_until > new Date()) {
      return finish(tx, job, job.manual ? 'ready' : 'pending');
    }
    // Whoever scheduled the post wrote its own first comment, so there is no template to approve.
    if (!job.manual && !own) {
      const { first, replies } = await bank(tx, channel.niche_id, job.video_id);
      const approved = !job.external_id ? first === job.response :
        replies.some(r => r.intent === job.intent && r.text === job.response);
      if (!approved) return finish(tx, job, 'review', 'Approval changed.');
    }
    // Serialize the limit check per channel. Unconfirmed sends, and those a person confirmed, count against the budget.
    const [limits] = await tx`select count(*) filter (where state in ('sent','unknown') or reply_id is null)::int as total,
        count(*) filter (where state <> 'sent' and author_id = ${job.author_id})::int as viewer
      from comments where channel_id = ${s.channel_id} and state in ('sent','replied','unknown')
        and updated_at > now() - interval '24 hours'`;
    // A person can keep a conversation going past the limit per viewer.
    // The inbox doesn't show first comments, so one waits for room instead of for a person.
    if (limits.total >= s.daily_limit || (!job.manual && limits.viewer >= 3)) return finish(tx, job, job.external_id ? 'review' : 'pending', 'Daily limit reached.');
    let id;
    try {
      id = await api.send(job.post_id, job.external_id, job.response, job.thread_id);
    } catch (error) {
      if (error.limited) {
        limited = error;
        if (error.rejected) return finish(tx, job, job.manual ? 'ready' : 'pending', 'Waiting for platform quota.');
      }
      if (error.rejected) return finish(tx, job, 'failed', 'Platform rejected the comment. Check permissions and quota.');
    }
    if (!id) return finish(tx, job, 'unknown', 'Check the platform before taking further action.');
    await finish(tx, job, 'replied', null, id);
    await tx`insert into comments (channel_id, post_id, video_id, external_id, thread_id, author_id, body, state)
      values (${job.channel_id}, ${job.post_id}, ${job.video_id}, ${id}, ${job.thread_id ?? job.external_id}, ${s.account_id}, ${job.response}, 'sent')
      on conflict do nothing`;
  });
  if (limited) throw limited;
}

export async function dispatch(sql, channel, api, job, recent) {
  const post = recent.get(job.post_id);
  if (!post) return finish(sql, job, 'ignored', 'The post is more than 30 days old or was removed.');
  if (!job.external_id && !post.newest) return finish(sql, job, 'ignored', 'Outside the five most recent posts.');
  const own = job.external_id ? null : post.firstComment;
  if (job.external_id) {
    const current = await api.comment(job.post_id, job.external_id, job.thread_id);
    if (!current || current.id !== job.external_id || current.postId !== job.post_id ||
        current.authorId === channel.account_id || !current.text?.trim()) {
      return finish(sql, job, 'ignored');
    }
    const when = new Date(current.publishedAt);
    if (!Number.isFinite(+when)) return finish(sql, job, 'ignored');
    const body = current.text.replaceAll('\0', '').slice(0, 10000);
    const changed = job.body && job.body !== body; // empty until the first check
    job.author_id = current.authorId;
    job.occurred_at = when;
    if (!eligible(channel, job)) return finish(sql, job, 'ignored');
    job.body = body;
    job.video_id = post.videoId;
    await sql`update comments set post_id = ${job.post_id}, body = ${body}, author_id = ${job.author_id}, occurred_at = ${when},
      video_id = ${job.video_id} where id = ${job.id} and state = ${job.state}`;
    if (changed) return finish(sql, job, 'review', 'Viewer edited the comment. Review again.');
  }
  if (!eligible(channel, job, own)) return finish(sql, job, 'ignored');
  const choice = await decide(sql, channel, job, post, own);
  if (choice.state) return finish(sql, job, choice.state, choice.error);
  if (!choice.text?.trim()) return finish(sql, job, 'review', 'No approved response.');
  if (channel.mode === 'live') {
    // A long classification or queue can outlive the post's window: 30 days for a person, the newest five otherwise.
    const latest = await api.recent();
    if (!latest.slice(0, job.manual ? undefined : 5).some(p => p.id === job.post_id)) {
      return finish(sql, job, job.external_id ? 'review' : 'ignored', 'Post aged out.');
    }
    if (job.external_id && !job.manual) {
      const fresh = await api.comment(job.post_id, job.external_id, job.thread_id);
      if (!fresh || fresh.authorId !== job.author_id || fresh.text !== job.body) {
        return finish(sql, job, 'review', 'Viewer edited or removed the comment.');
      }
    }
    if (!await api.stillConnected()) throw new Error('Account sign-in changed before send');
  }
  const [claimed] = await sql`update comments set intent = ${choice.intent}, response = ${choice.text},
      state = ${channel.mode === 'shadow' ? 'shadow' : 'sending'}, updated_at = now(), error = null
    where id = ${job.id} and state = ${job.state} and response is not distinct from ${job.response} returning *`;
  if (!claimed || claimed.state === 'shadow') return;
  await send(sql, channel, api, claimed, own);
}
