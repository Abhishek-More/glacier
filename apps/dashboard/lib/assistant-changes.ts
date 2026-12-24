import 'server-only';
import { z } from 'zod';
import { MAX_CHANNELS, publishableRenders, type PublishInput } from '../app/publishing/new/types';
import { ALERTS, type AlertSettings } from './alerts';
import { brandOf, state, text, tool, type Directory } from './assistant-tools';
import { automation, type Brand } from './automation';
import { MAX_REPLY, type ChangeView, type Upload } from './chat';
import { commentControl } from './comments';
import { alertSettings, read } from './data';
import { platform, today, ZONE } from './format';
import { captionLimit, postCopy, tagList } from './hashtags';
import { LEAD_MS, postProblem, rewrites, type Operation } from './post-rules';
import { channels, posts, type Post } from './postiz';
import { instant, openSlots } from './slots';
import { studioData } from './studio';

type AlertKey = (typeof ALERTS)[number]['key'];
/** What a card, or a change offered over /mcp, does when it's confirmed. Stored in chat_changes, run by app/chat-actions.ts through each page's own action. */
export type Action =
  | { type: 'posts'; operation: Operation; posts: { id: string; date: string; at?: string; platform: string; title: string; said: string; done?: boolean }[] }
  | { type: 'comment'; id: string; move: 'reply' | 'ignore'; text?: string; version?: string }
  | { type: 'publish'; input: PublishInput; title: string }
  | { type: 'script'; operation: 'write' | 'rewrite' | 'render' | 'retry'; id: string; brief: string; title: string }
  | { type: 'pause'; what: 'posting' | 'comments'; paused: boolean }
  | { type: 'brand'; name: string; fields: Record<string, string> }
  | { type: 'alerts'; rules: Partial<Record<AlertKey, boolean>> };
export type Offer = { targets: string[]; action: Action; view: ChangeView };

const DAY = 86_400_000;
// Postiz accepts 30 rewritten posts an hour, shared with automatic posting.
const MAX_POSTS = 20;
const OFFERED = { card: 'Shown below your reply. Nothing has changed yet.' };
const LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const TIME = text('New York time, YYYY-MM-DDTHH:MM.');
const PLATFORMS = z.array(z.enum(['YouTube', 'Facebook', 'Instagram'])).nullable().describe('Only these platforms. Null for all.');

const clock = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, hour: 'numeric', minute: '2-digit' });
const date = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric' });
const longDate = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'long', month: 'long', day: 'numeric' });
const parseTime = (time: string) => LOCAL.test(time) ? new Date(instant(time.slice(0, 10), time.slice(11))) : null;
const daily = (time: string) => new Date(`2000-01-01T${time}:00Z`).toLocaleTimeString('en-US', { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
const onPlatform = (wanted: string[] | null, identifier: string) => !wanted || wanted.includes(platform(identifier).name);

const POST_CARDS = {
  move: { operation: 'schedule', button: 'Move', dismiss: "Don't move" },
  approve: { operation: 'schedule', button: 'Schedule', dismiss: 'Not now' },
  draft: { operation: 'draft', button: 'Move to drafts', dismiss: 'Keep as is' },
  cancel: { operation: 'cancel', button: 'Cancel', dismiss: 'Keep as is' },
  publish_now: { operation: 'publish', button: 'Publish now', dismiss: 'Not now' },
  retry: { operation: 'retry', button: 'Post again', dismiss: 'Not now' },
} as const satisfies Record<string, { operation: Operation; button: string; dismiss: string }>;

/** The big "9:00 AM → 12:00 PM" line, and what the receipt says afterwards. */
function step(action: keyof typeof POST_CARDS, post: Post, at: Date | null) {
  const was = new Date(post.publishDate);
  const from = state(post) === 'Scheduled' ? clock.format(was) : state(post);
  if (action === 'draft') return { from, to: 'Draft', day: longDate.format(was), said: 'Moved to drafts' };
  if (action === 'cancel') return { from, to: 'Cancelled', day: longDate.format(was), said: 'Cancelled' };
  if (action !== 'move' && action !== 'approve') return { from, to: 'Now', said: action === 'retry' ? 'Posting again' : 'Publishing now' };
  const next = at ?? was;
  const moved = date.format(was) !== date.format(next);
  return {
    from: moved && from !== 'Draft' ? `${date.format(was)}, ${from}` : from, to: moved ? `${date.format(next)}, ${clock.format(next)}` : clock.format(next),
    day: moved ? 'New York time' : `${longDate.format(next)}, New York time`,
    said: `${action === 'move' ? 'Moved to' : 'Scheduled for'} ${date.format(next)}, ${clock.format(next)}`,
  };
}

const commentRow = (id: string) => read(async tx => (await tx<{ state: string; response: string | null; live: boolean; active: boolean; paused: boolean }[]>`
  select c.state, c.response, s.mode = 'live' as live, n.status = 'active' as active, p.paused or p.comments_paused as paused
  from comments c join comment_settings s on s.channel_id = c.channel_id join channels ch on ch.id = c.channel_id
  join niches n on n.id = ch.niche_id cross join publication_control p where c.id = ${id}`)[0]);

type Render = {
  title: string; caption: string; brandId: string; preview: string | null; ready: boolean; postedTo: string[]; unsettled: boolean;
};
const renderFor = (id: string) => read(async tx => (await tx<Render[]>`
  select coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, coalesce(v.script->>'caption', v.narration->>'caption', '') as caption,
    t.niche_id as "brandId", v.preview_url as preview, v.preview_url is not null and v.postiz_media_id is not null as ready,
    coalesce(d."postedTo", '{}') as "postedTo", coalesce(d.unsettled, false) as unsettled
  from ${publishableRenders(tx)} and v.id = ${id}`)[0]);

/** An uploaded file in the shape of a render. It belongs to no brand, and only its own posts count against it. */
async function uploadFor({ url }: Upload, brandId: string): Promise<Render> {
  const sent = await read(async tx => tx<{ id: string; state: string }[]>`
    select integration_id as id, state from deliveries where media_path = ${url} and state in ('confirmed', 'pending', 'unknown')`);
  return { title: '', caption: '', brandId, preview: url, ready: true, postedTo: sent.map(d => d.id), unsettled: sent.some(d => d.state !== 'confirmed') };
}

/** The next free posting time for a brand, as the composer suggests it. */
async function nextSlot(brand: Brand, accounts: string[], offered: Set<string>) {
  const { data } = await posts(today());
  const ids = new Set(accounts);
  const slot = openSlots({
    times: brand.times, automated: brand.status === 'active' && brand.channels.some(c => c.automated), now: Date.now(),
    taken: data.filter(p => ids.has(p.integration.id)).map(p => Date.parse(p.publishDate)),
  }).find(at => !offered.has(`${brand.id} ${at}`));
  if (!slot) return null;
  offered.add(`${brand.id} ${slot}`);
  return new Date(slot);
}

function brandRows(brand: Brand, next: { status: string | null; times: string[] | null; needs_approval: boolean | null; default_caption: string | null; hashtags: string | null }) {
  const times = (list: string[]) => list.map(daily).join(', ') || 'None';
  const approval = (on: boolean) => on ? 'Needs your approval' : 'Goes out on its own';
  return [
    { label: 'Status', from: brand.status === 'active' ? 'Active' : 'Paused', to: next.status && (next.status === 'active' ? 'Active' : 'Paused') },
    { label: 'Posting times', from: times(brand.times), to: next.times && times(next.times) },
    { label: 'New posts', from: approval(brand.approval_required), to: next.needs_approval === null ? null : approval(next.needs_approval) },
    { label: 'Default caption', from: brand.default_caption || 'None', to: next.default_caption === null ? null : next.default_caption || 'None' },
    { label: 'Hashtags', from: brand.hashtags || 'None', to: next.hashtags === null ? null : next.hashtags || 'None' },
  ].filter((row): row is { label: string; from: string; to: string } => row.to !== null && row.to !== row.from);
}

const names = (brands: Directory) => brands.map(b => b.name).join(', ');

/** Tools that offer a change. Each checks it's possible, then shows a card; none of them changes anything. */
export const CHANGE_TOOLS = {
  change_posts: tool({
    doing: 'Checking the posts', did: 'Checked the posts',
    about: `Offers to change scheduled, draft or failed posts from list_posts. move sets a new time; approve schedules a draft, keeping its time when time is null; draft takes a scheduled post off the schedule; cancel deletes it; publish_now is for drafts; retry is for failed posts. Put every post for the same action in one call.`,
    input: z.object({
      action: z.enum(['move', 'approve', 'draft', 'cancel', 'publish_now', 'retry']),
      posts: z.array(z.object({ ref: z.string().describe('A post ref from list_posts.'), time: TIME })), platforms: PLATFORMS,
    }),
    async run({ action, posts: wanted, platforms }, { refs, offer }) {
      if (!wanted.length) return { error: 'Name at least one post.' };
      const { operation, button, dismiss } = POST_CARDS[action];
      const { data } = await posts(today());
      const live = new Map(data.map(p => [p.id, p]));
      const items: NonNullable<ChangeView['items']> = [];
      const changes: (Action & { type: 'posts' })['posts'] = [];
      const skipped: string[] = [];
      for (const { ref, time } of wanted) {
        const found = await refs.find(ref);
        if (found?.kind !== 'posts' || !('channels' in found.item)) return { error: `Unknown post ${ref}. Use list_posts first.` };
        const { item } = found;
        const at = time && (action === 'move' || action === 'approve') ? parseTime(time) : null;
        if (action === 'move' && !at) return { error: 'Give each post a new time as YYYY-MM-DDTHH:MM.' };
        if (at && (at.getTime() < Date.now() + LEAD_MS || at.getTime() > Date.now() + 365 * DAY)) return { error: 'Times must be at least 2 minutes ahead and within a year.' };
        const picked: Post[] = [];
        for (const channel of item.channels.filter(c => onPlatform(platforms, c.platform))) {
          const post = live.get(channel.id);
          const why = !post ? 'This post changed. Use list_posts again.' : postProblem(operation, post, at?.toISOString())
            ?? ((operation === 'cancel' || rewrites(operation, post, at?.toISOString())) && (!post.group || data.some(p => p.group === post.group && p.id !== post.id))
              ? 'This post is grouped with others in Postiz and can only be changed there.' : null);
          if (post && !why) picked.push(post);
          else skipped.push(`${item.title}, ${platform(channel.platform).name}: ${why}`);
        }
        if (!picked.length) continue;
        const { said, ...change } = step(action, picked[0], at);
        items.push({ title: item.title, detail: [...new Set(picked.map(p => p.integration.name))].join(', '), preview: item.preview, platforms: picked.map(p => p.integration.providerIdentifier), ...change });
        changes.push(...picked.map(p => ({ id: p.id, date: p.publishDate, ...(at && { at: at.toISOString() }), platform: p.integration.providerIdentifier, title: item.title, said })));
      }
      if (!items.length) return { error: 'None of these can be changed that way.', reasons: skipped };
      if (changes.length > MAX_POSTS) return { error: `That's ${changes.length} posts across platforms. Offer at most ${MAX_POSTS} at a time and tell the operator which are left.` };
      const [first] = items;
      const many = items.length > 1;
      offer({
        targets: changes.map(p => `post:${p.id}`), action: { type: 'posts', operation, posts: changes },
        view: {
          items, dismiss, danger: action === 'cancel',
          confirm: many ? ['move', 'approve', 'cancel'].includes(action) ? `${button} ${items.length} posts` : `${button} (${items.length})`
            : action === 'move' ? `Move to ${first.to}` : action === 'cancel' ? 'Cancel post' : button,
          note: action === 'cancel' ? "This deletes the post. It can't be undone." : action === 'draft' ? "It won't go out until you approve it again." : undefined,
        },
      });
      return { ...OFFERED, posts: items.map(({ preview: _, ...i }) => i), ...(skipped.length && { left_out: skipped }) };
    },
  }),
  answer_comment: tool({
    doing: 'Preparing a reply', did: 'Prepared replies',
    about: `Offers to reply to one viewer comment from list_comments, or to ignore it. Null text uses the suggested reply. Write replies in the brand's casual voice, up to ${MAX_REPLY} characters. Call once per comment.`,
    input: z.object({ ref: z.string().describe('A comment ref from list_comments.'), action: z.enum(['reply', 'ignore']), text: text('The reply to send.') }),
    async run({ ref, action, text: words }, { refs, offer }) {
      const found = await refs.find(ref);
      if (found?.kind !== 'comments' || !('body' in found.item)) return { error: `Unknown comment ${ref}. Use list_comments first.` };
      const { item } = found;
      const row = await commentRow(item.id);
      if (row?.state !== 'review' && !(action === 'ignore' && row?.state === 'quarantined')) return { error: `This comment isn't waiting for a reply. Its status is ${row?.state ?? 'deleted'}.` };
      const comment = { platform: item.platform, title: item.title, body: item.body };
      const targets = [`comment:${item.id}`];
      if (action === 'ignore') {
        offer({ targets, action: { type: 'comment', id: item.id, move: 'ignore' }, view: { comment, confirm: 'Ignore comment', dismiss: 'Keep it' } });
        return OFFERED;
      }
      if (!row.live) return { error: "Replies are off for this account. The operator can turn them on in [Comments](/comments)." };
      if (row.paused) return { error: 'Comment sending is paused. Offer to resume it with pause first.' };
      if (!row.active) return { error: 'This brand is paused. It has to be active before replies can go out.' };
      const reply = (words ?? row.response ?? '').trim();
      if (!reply) return { error: 'There is no suggested reply. Write one.' };
      if (reply.length > MAX_REPLY) return { error: `Keep the reply to ${MAX_REPLY} characters.` };
      offer({ targets, action: { type: 'comment', id: item.id, move: 'reply', text: reply }, view: { comment, reply, confirm: 'Send reply', dismiss: 'Skip' } });
      return OFFERED;
    },
  }),
  post_video: tool({
    doing: 'Preparing the post', did: 'Prepared the post',
    about: "Offers to post a finished video from list_videos that isn't scheduled yet, or a video the operator attached. Null time picks the brand's next free time. Null title, caption and hashtags use the video's own with the brand's defaults. Call once per video.",
    input: z.object({
      ref: z.string().describe('A video ref from list_videos, or an attached one, such as u1.'), brand: text('Brand or account name for an attached video, which needs one. Null for the others.'), when: z.enum(['schedule', 'now', 'draft']), time: TIME, platforms: PLATFORMS,
      title: text('Up to 100 characters. An attached video needs one.'), caption: text('Without hashtags.'), hashtags: text('Separated by spaces.'),
    }),
    async run({ ref, brand: wanted, when, time, platforms, title, caption, hashtags }, { refs, uploads, slots, brands, offer }) {
      const upload = uploads.get(ref.trim());
      const found = await refs.find(ref);
      if (!upload && found?.kind !== 'videos') return { error: `Unknown video ${ref}. Use list_videos first.` };
      const id = upload?.id ?? found!.item.id;
      const owner = brandOf(brands, wanted);
      if (upload && !owner) return { error: `Which brand is this for? Brands: ${names(brands)}.` };
      if (upload && !title?.trim()) return { error: 'Give this video a title. Ask what it is about if you do not know.' };
      const [render, setup, live] = await Promise.all([upload ? uploadFor(upload, owner!.id) : renderFor(id), automation(), channels()]);
      const brand = setup.brands.find(b => b.id === render?.brandId);
      if (!render || !brand) return { error: "This video can't be posted by hand. It isn't finished, automation is handling it, or it was already posted." };
      if (render.unsettled) return { error: 'An earlier post of this video was never confirmed. It has to be checked in [Publishing](/publishing) first.' };
      if (!render.ready) return { error: `This video has to be uploaded before it can be posted. The operator can do that in [the composer](/publishing/new?video=${id}).` };
      const accounts = brands.find(b => b.id === brand.id)?.accounts.map(a => a.id) ?? [];
      const targets = live.data.filter(c => accounts.includes(c.id) && ['youtube', 'facebook', 'instagram'].includes(platform(c.identifier).key)
        && !c.disabled && !c.reconnectSuggested && !render.postedTo.includes(c.id) && onPlatform(platforms, c.identifier)).slice(0, MAX_CHANNELS);
      if (!targets.length) {
        const posted = live.data.filter(c => accounts.includes(c.id) && render.postedTo.includes(c.id) && onPlatform(platforms, c.identifier));
        return { error: posted.length ? `This video already has a post on ${posted.map(c => `${c.name}, ${platform(c.identifier).name}`).join(' and ')}. A video goes to each account once.`
          : 'No connected account can take this video. The account may need reconnecting in [Channels](/channels).' };
      }
      const at = when === 'now' ? new Date() : time ? parseTime(time) : await nextSlot(brand, accounts, slots);
      if (!at) return { error: time ? 'Write the time as YYYY-MM-DDTHH:MM.' : 'There is no free time in the next two weeks. Ask for one.' };
      if (when === 'schedule' && (at.getTime() < Date.now() + 5 * 60_000 || at.getTime() > Date.now() + 365 * DAY)) return { error: 'Schedule at least 5 minutes ahead and within a year.' };
      const copy = postCopy(render.caption, { defaultCaption: brand.default_caption, hashtags: brand.hashtags });
      const name = (title ?? render.title).trim();
      const body = (caption ?? copy.body).trim();
      const tags = tagList(hashtags ?? copy.hashtags, body).join(' ');
      const full = [body, tags].filter(Boolean).join('\n\n');
      if (!name || name.length > 100) return { error: 'The title has to be 1 to 100 characters.' };
      const long = targets.find(c => full.length > captionLimit(platform(c.identifier).key) || body.length > 5000 || tags.length > 1000);
      if (long) return { error: `The caption is too long for ${platform(long.identifier).name}.` };
      offer({
        targets: [`video:${id}`],
        action: { type: 'publish', title: name, input: {
          requestId: crypto.randomUUID(), source: upload ? { uploadId: id } : { videoId: id }, brandId: brand.id, type: when, date: at.toISOString(),
          destinations: targets.map(c => ({ id: c.id, title: platform(c.identifier).key === 'instagram' ? '' : name, caption: body, hashtags: tags, visibility: 'public' })),
        } },
        view: {
          items: [{ title: name, detail: [...new Set(targets.map(c => c.name))].join(', '), preview: render.preview, platforms: targets.map(c => c.identifier),
            ...when === 'now' ? { to: 'Now' } : when === 'draft' ? { to: 'Draft', day: `${longDate.format(at)}, ${clock.format(at)}` } : { to: clock.format(at), day: `${longDate.format(at)}, New York time` } }],
          text: full, confirm: { now: 'Publish now', draft: 'Save draft', schedule: 'Schedule' }[when], dismiss: 'Not now',
          note: when === 'now' ? 'It goes out publicly right away.' : undefined,
        },
      });
      return { ...OFFERED, time: when === 'now' ? 'now' : `${date.format(at)}, ${clock.format(at)}`, accounts: targets.map(c => `${c.name} on ${platform(c.identifier).name}`), title: name };
    },
  }),
  make_video: tool({
    doing: 'Checking the topic', did: 'Checked the topic',
    about: 'Offers one step of making a video, using an id from list_topics: write_script for a topic, then generate_video once the script is ready. rewrite_script and retry_video repeat a step that failed.',
    input: z.object({ step: z.enum(['write_script', 'rewrite_script', 'generate_video', 'retry_video']), id: z.string(), brief: text('Directions for write_script, up to 500 characters.') }),
    async run({ step: wanted, id, brief }, { offer }) {
      const { tips, drafts, online } = await studioData();
      const worker = online ? undefined : "The Mac that makes videos is offline, so this waits until it's back.";
      if (wanted === 'write_script') {
        const topic = tips.find(t => t.id === id);
        if (!topic) return { error: 'Unknown topic. Use list_topics first.' };
        if (brief && brief.length > 500) return { error: 'Keep the brief to 500 characters.' };
        offer({ targets: [`topic:${id}`], action: { type: 'script', operation: 'write', id, brief: brief ?? '', title: topic.mistake },
          view: { items: [{ title: topic.mistake, detail: topic.niche }], text: brief || undefined, confirm: 'Write script', dismiss: 'Not now', note: worker } });
        return OFFERED;
      }
      const draft = drafts.find(d => d.id === id);
      if (!draft?.eligible) return { error: 'Unknown script, or its topic is no longer available. Use list_topics first.' };
      const ok = { rewrite_script: draft.error && !draft.narration && !draft.video_id, generate_video: draft.narration && !draft.video_id, retry_video: draft.video_status === 'failed' }[wanted];
      if (!ok) return { error: "This script isn't at that step. Check its status with list_topics." };
      offer({
        targets: [`script:${id}`],
        action: { type: 'script', operation: ({ rewrite_script: 'rewrite', generate_video: 'render', retry_video: 'retry' } as const)[wanted], id, brief: '', title: draft.narration?.title ?? draft.mistake },
        view: { items: [{ title: draft.narration?.title ?? draft.mistake, detail: draft.niche }], text: draft.narration?.beats.map(b => b.narration).join('\n'),
          confirm: { rewrite_script: 'Write it again', generate_video: 'Generate video', retry_video: 'Try again' }[wanted], dismiss: 'Not now', note: worker },
      });
      return OFFERED;
    },
  }),
  pause: tool({
    doing: 'Checking automation', did: 'Checked automation',
    about: 'Offers to pause or resume all automatic posting, or all comment sending, for every brand. For one brand use change_brand.',
    input: z.object({ what: z.enum(['posting', 'comments']), paused: z.boolean() }),
    async run({ what, paused }, { offer }) {
      const control = await commentControl();
      const posting = what === 'posting';
      if ((posting ? control.paused : control.comments) === paused) return { error: `That is already ${paused ? 'paused' : 'running'}.` };
      const [on, off] = ['On', 'Paused'];
      offer({
        targets: [`pause:${what}`], action: { type: 'pause', what, paused },
        view: {
          rows: [{ label: posting ? 'Automatic posting' : 'Comment sending', from: paused ? on : off, to: paused ? off : on }],
          confirm: `${paused ? 'Pause' : 'Resume'} ${posting ? 'posting' : 'comment sending'}`, dismiss: 'Keep as is',
          note: !posting ? paused ? 'Replies you already queued wait until you resume.' : control.paused ? 'Automatic posting is paused too, which also stops comments.' : undefined
            : paused ? 'Scheduled automatic posts move to drafts, and comment sending stops too.' : 'Posts already moved to drafts stay there until you approve them.',
        },
      });
      return OFFERED;
    },
  }),
  change_brand: tool({
    doing: 'Checking the brand', did: 'Checked the brand',
    about: "Offers to change one brand's automatic posting: status, daily New York times, approval, default caption, hashtags, or whether one account posts automatically. Null leaves a setting as it is.",
    input: z.object({
      brand: z.string(), status: z.enum(['active', 'paused']).nullable(), times: z.array(z.string()).nullable().describe('Every daily time, HH:MM in 24 hours. Replaces the current list.'),
      needs_approval: z.boolean().nullable(), default_caption: text('Up to 1,000 characters. Empty clears it.'), hashtags: text('Up to 300 characters. Empty clears them.'),
      account: z.object({ platform: z.enum(['YouTube', 'Facebook', 'Instagram']), automated: z.boolean() }).nullable(),
    }),
    async run({ brand: name, account, ...next }, { brands, offer }) {
      const match = brandOf(brands, name);
      const { brands: setup } = await automation();
      const brand = setup.find(b => b.id === match?.id);
      if (!match || !brand) return { error: `No brand called ${name}. Brands: ${names(brands)}.` };
      if (next.times?.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || (next.times?.length ?? 0) > 24) return { error: 'Use up to 24 times, each as HH:MM.' };
      if ((next.default_caption?.length ?? 0) > 1000 || (next.hashtags?.length ?? 0) > 300) return { error: 'The default caption or hashtags are too long.' };
      const times = next.times && [...new Set(next.times)].sort();
      const rows = brandRows(brand, { ...next, times });
      const channel = account && match.accounts.find(a => a.platform === account.platform);
      if (account && !channel) return { error: `${match.name} has no ${account.platform} account connected.` };
      const automated = !!channel && brand.channels.some(c => c.id === channel.id && c.automated);
      if (channel && automated !== account!.automated) rows.push({ label: `Automatic posts to ${channel.platform}`, from: automated ? 'On' : 'Off', to: automated ? 'Off' : 'On' });
      if (!rows.length) return { error: 'It is already set that way.' };
      const notes = [
        next.needs_approval && !brand.approval_required && 'Automatic posts already scheduled for this brand move to drafts.',
        next.status === 'paused' && brand.status === 'active' && 'No new videos are made and no comments are answered. Posts already scheduled still go out.',
      ].filter(Boolean);
      offer({
        targets: [`brand:${brand.id}`],
        action: { type: 'brand', name: brand.name, fields: {
          niche: brand.id, version: brand.version, brand_name: brand.brand_name, status: next.status ?? brand.status, times: (times ?? brand.times).join(','),
          approval: next.needs_approval ?? brand.approval_required ? 'approval' : 'automatic', default_caption: next.default_caption ?? brand.default_caption, hashtags: next.hashtags ?? brand.hashtags,
          ...(channel && { id: channel.id, ...(account!.automated && { automated: 'on' }) }),
        } },
        view: { items: [{ title: brand.name, detail: [...new Set(match.accounts.map(a => a.name))].filter(n => n !== brand.name).join(', ') }], rows, confirm: 'Save changes', dismiss: 'Keep as is', note: notes.join(' ') || undefined },
      });
      return OFFERED;
    },
  }),
  change_alerts: tool({
    doing: 'Checking your alerts', did: 'Checked your alerts', about: `Offers to turn email alerts on or off: ${ALERTS.map(a => `${a.key} (${a.label})`).join(', ')}.`,
    input: z.object({ alerts: z.array(z.object({ key: z.enum(ALERTS.map(a => a.key) as [AlertKey, ...AlertKey[]]), on: z.boolean() })) }),
    async run({ alerts }, { offer }) {
      const now = currentAlerts(await alertSettings());
      const changed = alerts.filter(a => now[a.key] !== a.on);
      if (!changed.length) return { error: 'They are already set that way.' };
      offer({
        targets: ['alerts'], action: { type: 'alerts', rules: Object.fromEntries(changed.map(a => [a.key, a.on])) },
        view: { rows: changed.map(a => ({ label: ALERTS.find(k => k.key === a.key)!.label, from: a.on ? 'Off' : 'Email', to: a.on ? 'Email' : 'Off' })), confirm: 'Save alerts', dismiss: 'Keep as is' },
      });
      return { ...OFFERED, already_set: alerts.filter(a => !changed.includes(a)) };
    },
  }),
};

/** Nothing is sent until alerts are first saved, so without a row every alert is off. */
export const currentAlerts = (saved: AlertSettings | null) => Object.fromEntries(ALERTS.map(a => [a.key, !!saved?.[a.key]])) as Record<AlertKey, boolean>;

/** Rows of `chat_changes` as the page shows them. A change nobody finished is reported instead of spinning forever. */
export const DECISION_COLUMNS = `case when state = 'working' and decided_at < now() - interval '6 minutes' then 'failed' else state end as state,
  case when state = 'working' then '[{"ok": false, "text": "Not confirmed", "detail": "This may have gone through. Check before trying again."}]'::jsonb else results end as results,
  action->>'text' as reply, action->>'version' is not null as undo`;
