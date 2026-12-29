import 'server-only';
import { z } from 'zod';
import { MAX_CHANNELS, publishableRenders, type PublishInput } from '../app/publishing/new/types';
import { ALERTS, type AlertSettings } from './alerts';
import { brandOf, state, text, tool, type Directory } from './assistant-tools';
import { brandSettings, type Brand } from './brands';
import { MAX_REPLY, type ChangeView, type Upload } from './chat';
import { accounts, commentControl, seenSettings, sharedSettings } from './comments';
import { alertSettings, read } from './data';
import { platform, today, zoneLabel } from './format';
import { captionLimit, postCopy, tagList } from './hashtags';
import { LEAD_MS, postProblem, type Operation } from './post-rules';
import { postingTimes } from './posting-times';
import { channels, posts, type Post } from './posts';
import { instant, nextTimes } from './slots';
import { can } from './studio';
import { zone } from './zone';

type AlertKey = (typeof ALERTS)[number]['key'];
/** What a card, or a change offered over /mcp, does when it's confirmed. Stored in chat_changes, run by app/chat-actions.ts through each page's own action. */
export type Action =
  | { type: 'posts'; operation: Operation; posts: { id: string; date: string; at?: string; platform: string; title: string; said: string; done?: boolean }[] }
  | { type: 'comment'; id: string; move: 'reply' | 'ignore'; text?: string; version?: string }
  | { type: 'publish'; input: PublishInput; title: string }
  | { type: 'pause'; paused: boolean }
  | { type: 'brand'; id: string; name: string; /** For saveBrand(). */ fields?: Record<string, string>; /** For saveComments(). */ comments?: Record<string, string> }
  | { type: 'alerts'; rules: Partial<Record<AlertKey, boolean>> };
export type Offer = { targets: string[]; action: Action; view: ChangeView };

const DAY = 86_400_000;
const MAX_POSTS = 20;
const OFFERED = { card: 'Shown below your reply. Nothing has changed yet.' };
const LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
const TIME = text('In the workspace’s time zone, YYYY-MM-DDTHH:MM.');
const PLATFORMS = z.array(z.enum(['YouTube', 'Facebook', 'Instagram'])).nullable().describe('Only these platforms. Null for all.');

/** Reads and writes times on the workspace's clock, which `label` names. */
async function clocks() {
  const timeZone = await zone();
  return {
    timeZone, label: zoneLabel(timeZone),
    clock: new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }),
    date: new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }),
    longDate: new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }),
    parse: (time: string) => LOCAL.test(time) ? new Date(instant(time.slice(0, 10), time.slice(11), timeZone)) : null,
  };
}
type Clocks = Awaited<ReturnType<typeof clocks>>;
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
function step(action: keyof typeof POST_CARDS, post: Post, at: Date | null, { clock, date, longDate, label }: Clocks) {
  const was = new Date(post.publishDate);
  const from = state(post) === 'Scheduled' ? clock.format(was) : state(post);
  if (action === 'draft') return { from, to: 'Draft', day: longDate.format(was), said: 'Moved to drafts' };
  if (action === 'cancel') return { from, to: 'Cancelled', day: longDate.format(was), said: 'Cancelled' };
  if (action !== 'move' && action !== 'approve') return { from, to: 'Now', said: action === 'retry' ? 'Posting again' : 'Publishing now' };
  const next = at ?? was;
  const moved = date.format(was) !== date.format(next);
  return {
    from: moved && from !== 'Draft' ? `${date.format(was)}, ${from}` : from, to: moved ? `${date.format(next)}, ${clock.format(next)}` : clock.format(next),
    day: moved ? label : `${longDate.format(next)}, ${label}`,
    said: `${action === 'move' ? 'Moved to' : 'Scheduled for'} ${date.format(next)}, ${clock.format(next)}`,
  };
}

const commentRow = (id: string) => read(async tx => (await tx<{ state: string; response: string | null; live: boolean; paused: boolean }[]>`
  select c.state, c.response, s.mode = 'live' as live, p.comments_paused as paused
  from comments c join comment_settings s on s.channel_id = c.channel_id cross join publication_control p where c.id = ${id}`)[0]);

type Render = {
  title: string; caption: string; brandId: string; preview: string; postedTo: string[];
};
const renderFor = (id: string) => read(async tx => (await tx<Render[]>`
  select coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, coalesce(v.script->>'caption', v.narration->>'caption', '') as caption,
    t.niche_id as "brandId", v.preview_url as preview,
    coalesce(d."postedTo", '{}') as "postedTo"
  from ${publishableRenders(tx)} and v.id = ${id}`)[0]);

/** An uploaded file in the shape of a render. It belongs to no brand, and only its own posts count against it. */
async function uploadFor({ url }: Upload, brandId: string): Promise<Render> {
  const sent = await read(async tx => tx<{ id: string }[]>`select account_id as id from posts where media_url = ${url}`);
  return { title: '', caption: '', brandId, preview: url, postedTo: sent.map(d => d.id) };
}

/** The brand's next usual time without a post, as Compose fills it in. */
async function nextSlot(brand: Brand, offered: Set<string>, zone: string) {
  const { times, taken } = (await postingTimes())[brand.id] ?? { times: [], taken: [] };
  const given = [...offered].filter(o => o.startsWith(`${brand.id} `)).map(o => Date.parse(o.slice(brand.id.length + 1)));
  const [at] = nextTimes({ times, taken: [...taken, ...given], now: Date.now(), zone });
  if (!at) return null;
  offered.add(`${brand.id} ${at}`);
  return new Date(at);
}

function brandRows(brand: Brand, next: { times: string[] | null; default_caption: string | null; hashtags: string | null }) {
  const times = (list: string[]) => list.map(daily).join(', ') || 'None';
  return [
    { label: 'Posting times', from: times(brand.times), to: next.times && times(next.times) },
    { label: 'Default caption', from: brand.default_caption || 'None', to: next.default_caption === null ? null : next.default_caption || 'None' },
    { label: 'Hashtags', from: brand.hashtags || 'None', to: next.hashtags === null ? null : next.hashtags || 'None' },
  ].filter((row): row is { label: string; from: string; to: string } => row.to !== null && row.to !== row.from);
}

const names = (brands: Directory) => brands.map(b => b.name).join(', ');

/** Tools that offer a change. Each checks it's possible, then shows a card; none of them changes anything. */
export const CHANGE_TOOLS = {
  change_posts: tool({
    doing: 'Checking the posts', did: 'Checked the posts',
    needs: 'editor',
    about: `Offers to change scheduled, draft or failed posts from list_posts. move sets a new time; approve schedules a draft, keeping its time when time is null; draft takes a scheduled post off the schedule; cancel deletes it; publish_now is for drafts; retry is for failed posts. Put every post for the same action in one call.`,
    input: z.object({
      action: z.enum(['move', 'approve', 'draft', 'cancel', 'publish_now', 'retry']),
      posts: z.array(z.object({ ref: z.string().describe('A post ref from list_posts.'), time: TIME })), platforms: PLATFORMS,
    }),
    async run({ action, posts: wanted, platforms }, { refs, offer }) {
      if (!wanted.length) return { error: 'Name at least one post.' };
      const { operation, button, dismiss } = POST_CARDS[action];
      const [data, local] = await Promise.all([posts(today()), clocks()]);
      const live = new Map(data.map(p => [p.id, p]));
      const items: NonNullable<ChangeView['items']> = [];
      const changes: (Action & { type: 'posts' })['posts'] = [];
      const skipped: string[] = [];
      for (const { ref, time } of wanted) {
        const found = await refs.find(ref);
        if (found?.kind !== 'posts' || !('channels' in found.item)) return { error: `Unknown post ${ref}. Use list_posts first.` };
        const { item } = found;
        const at = time && (action === 'move' || action === 'approve') ? local.parse(time) : null;
        if (action === 'move' && !at) return { error: 'Give each post a new time as YYYY-MM-DDTHH:MM.' };
        if (at && (at.getTime() < Date.now() + LEAD_MS || at.getTime() > Date.now() + 365 * DAY)) return { error: 'Times must be at least 2 minutes ahead and within a year.' };
        const picked: Post[] = [];
        for (const channel of item.channels.filter(c => onPlatform(platforms, c.platform))) {
          const post = live.get(channel.id);
          const why = !post ? 'This post changed. Use list_posts again.'
            // The card can't show everything a contributor wrote.
            : post.needsApproval && action !== 'cancel' ? 'A teammate wrote this. Look at it in Publishing to approve it.' : postProblem(operation, post, at?.toISOString());
          if (post && !why) picked.push(post);
          else skipped.push(`${item.title}, ${platform(channel.platform).name}: ${why}`);
        }
        if (!picked.length) continue;
        const { said, ...change } = step(action, picked[0], at, local);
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
    needs: 'editor',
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
      if (!row.live) return { error: "Comments aren't live for this brand. The operator can set Sending to Live on the brand's page, from [Brands](/brands)." };
      if (row.paused) return { error: 'Comments are paused. Offer to resume them with pause first.' };
      const reply = (words ?? row.response ?? '').trim();
      if (!reply) return { error: 'There is no suggested reply. Write one.' };
      if (reply.length > MAX_REPLY) return { error: `Keep the reply to ${MAX_REPLY} characters.` };
      offer({ targets, action: { type: 'comment', id: item.id, move: 'reply', text: reply }, view: { comment, reply, confirm: 'Send reply', dismiss: 'Skip' } });
      return OFFERED;
    },
  }),
  post_video: tool({
    doing: 'Preparing the post', did: 'Prepared the post',
    needs: 'contributor',
    about: "Offers to post a finished video from list_videos that isn't scheduled yet, or a video the operator attached. For a contributor it is always a draft for approval. Null time picks the brand's next free time. Null title, caption and hashtags use the video's own with the brand's defaults. Call once per video.",
    input: z.object({
      ref: z.string().describe('A video ref from list_videos, or an attached one, such as u1.'), brand: text('Brand or channel name for an attached video, which needs one. Null for the others.'), when: z.enum(['schedule', 'now', 'draft']), time: TIME, platforms: PLATFORMS,
      title: text('Up to 100 characters. An attached video needs one.'), caption: text('Without hashtags.'), hashtags: text('Separated by spaces.'),
      made_with_ai: z.boolean().nullable().describe("Whether AI made the video, which Instagram and YouTube may label. Only set it when the operator says so. Null repeats the brand's last Instagram post."),
    }),
    async run({ ref, brand: wanted, when: asked, time, platforms, title, caption, hashtags, made_with_ai }, { refs, uploads, slots, brands, offer }) {
      const [editor, { timeZone, label, clock, date, longDate, parse }] = await Promise.all([can('editor'), clocks()]);
      // publish() saves a contributor's post this way whatever is asked, so the card has to say it.
      const when = editor ? asked : 'draft';
      const upload = uploads.get(ref.trim());
      const found = await refs.find(ref);
      if (!upload && found?.kind !== 'videos') return { error: `Unknown video ${ref}. Use list_videos first.` };
      const id = upload?.id ?? found!.item.id;
      const owner = brandOf(brands, wanted);
      if (upload && !owner) return { error: `Which brand is this for? Brands: ${names(brands)}.` };
      if (upload && !title?.trim()) return { error: 'Give this video a title. Ask what it is about if you do not know.' };
      const [render, setup, live] = await Promise.all([upload ? uploadFor(upload, owner!.id) : renderFor(id), brandSettings(), channels()]);
      const brand = setup.find(b => b.id === render?.brandId);
      if (!render || !brand) return { error: "This video can't be posted from here, or it was already posted." };
      const accounts = brands.find(b => b.id === brand.id)?.accounts.map(a => a.id) ?? [];
      const targets = live.filter(c => accounts.includes(c.id) && ['youtube', 'facebook', 'instagram'].includes(platform(c.identifier).key)
        && !c.disabled && !c.reconnect && !render.postedTo.includes(c.id) && onPlatform(platforms, c.identifier)).slice(0, MAX_CHANNELS);
      if (!targets.length) {
        const posted = live.filter(c => accounts.includes(c.id) && render.postedTo.includes(c.id) && onPlatform(platforms, c.identifier));
        return { error: posted.length ? `This video already has a post on ${posted.map(c => `${c.name}, ${platform(c.identifier).name}`).join(' and ')}. A video goes to each channel once.`
          : 'No connected channel can take this video. It may need reconnecting in [Brands](/brands).' };
      }
      const at = when === 'now' ? new Date() : time ? parse(time) : await nextSlot(brand, slots, timeZone);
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
      const madeWithAi = made_with_ai ?? brand.made_with_ai;
      // YouTube is only told when AI made it.
      const told = ['instagram', ...(madeWithAi ? ['youtube'] : [])].filter(key => targets.some(c => platform(c.identifier).key === key)).map(key => platform(key).name);
      offer({
        targets: [`video:${id}`],
        action: { type: 'publish', title: name, input: {
          requestId: crypto.randomUUID(), source: upload ? { uploadId: id } : { videoId: id }, brandId: brand.id, madeWithAi, type: when, date: at.toISOString(),
          destinations: targets.map(c => ({ id: c.id, title: platform(c.identifier).key === 'instagram' ? '' : name, caption: body, hashtags: tags, visibility: 'public' })),
          tags: [], cover: null,
        } },
        view: {
          items: [{ title: name, detail: [...new Set(targets.map(c => c.name))].join(', '), preview: render.preview, platforms: targets.map(c => c.identifier),
            ...when === 'now' ? { to: 'Now' } : when === 'draft' ? { to: 'Draft', day: `${longDate.format(at)}, ${clock.format(at)}` } : { to: clock.format(at), day: `${longDate.format(at)}, ${label}` } }],
          text: full, confirm: editor ? { now: 'Publish now', draft: 'Save draft', schedule: 'Schedule' }[when] : 'Save for approval', dismiss: 'Not now',
          note: [when === 'now' && 'It goes out publicly right away.', !editor && 'It goes out once an editor or the owner approves it.',
            told.length > 0 && `${told.join(' and ')} ${told.length > 1 ? 'are' : 'is'} told it was ${madeWithAi ? '' : 'not '}made with AI.`].filter(Boolean).join(' ') || undefined,
        },
      });
      return { ...OFFERED, ...(!editor && { saves_as: 'a draft that an editor or the owner has to approve' }), time: when === 'now' ? 'now' : `${date.format(at)}, ${clock.format(at)}`, accounts: targets.map(c => `${c.name} on ${platform(c.identifier).name}`), title: name };
    },
  }),
  pause: tool({
    doing: 'Checking comments', did: 'Checked comments',
    needs: 'editor',
    about: 'Offers to pause or resume comments for every brand. While paused, new comments are not loaded and nothing is sent. For one brand use change_brand. Posts can only be held one by one, by moving them to drafts with change_posts.',
    input: z.object({ paused: z.boolean() }),
    async run({ paused }, { offer }) {
      const control = await commentControl();
      if (control.paused === paused) return { error: `That is already ${paused ? 'paused' : 'running'}.` };
      const [on, off] = ['On', 'Paused'];
      offer({
        targets: ['pause:comments'], action: { type: 'pause', paused },
        view: {
          rows: [{ label: 'Comments', from: paused ? on : off, to: paused ? off : on }],
          confirm: `${paused ? 'Pause' : 'Resume'} comments`, dismiss: 'Keep as is',
          note: paused ? 'New comments aren’t loaded and nothing is sent until you resume. Replies you already queued wait.' : undefined,
        },
      });
      return OFFERED;
    },
  }),
  change_brand: tool({
    doing: 'Checking the brand', did: 'Checked the brand',
    needs: 'editor',
    about: "Offers to change one brand's settings: whether approved replies to comments go out automatically, its usual posting times in the workspace’s time zone, default caption and hashtags. The times are only suggested when scheduling; nothing posts by itself. Null leaves a setting as it is.",
    input: z.object({
      brand: z.string(), automatic_replies: z.boolean().nullable().describe('When off, comments wait for a person.'), times: z.array(z.string()).nullable().describe('Every time, HH:MM in 24 hours. Replaces the current list.'),
      default_caption: text('Up to 1,000 characters. Empty clears it.'), hashtags: text('Up to 300 characters. Empty clears them.'),
    }),
    async run({ brand: name, automatic_replies: replies, ...next }, { brands, offer }) {
      const match = brandOf(brands, name);
      const brand = (await brandSettings()).find(b => b.id === match?.id);
      if (!match || !brand) return { error: `No brand called ${name}. Brands: ${names(brands)}.` };
      if (next.times?.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || (next.times?.length ?? 0) > 24) return { error: 'Use up to 24 times, each as HH:MM.' };
      if ((next.default_caption?.length ?? 0) > 1000 || (next.hashtags?.length ?? 0) > 300) return { error: 'The default caption or hashtags are too long.' };
      const times = next.times && [...new Set(next.times)].sort();
      const rows = brandRows(brand, { ...next, times });
      const settings = replies === null ? [] : await accounts(brand.id), shared = sharedSettings(settings);
      if (replies !== null && !shared) return { error: 'This brand has no channel with comment settings yet. They appear within 15 minutes of connecting one.' };
      if (replies !== null && !shared!.same) return { error: `The channels of ${brand.name} still have different comment settings. The operator has to save them once on [its page](/brands/${brand.id}).` };
      const switched = replies !== null && shared!.replies !== replies;
      const fields = rows.length > 0;
      const word = (on: boolean) => on ? 'On' : 'Off';
      if (switched) rows.unshift({ label: 'Automatic replies', from: word(!replies), to: word(replies) });
      if (!rows.length) return { error: 'It is already set that way.' };
      offer({
        targets: [`brand:${brand.id}`],
        action: { type: 'brand', id: brand.id, name: brand.name,
          ...(fields && { fields: { niche: brand.id, version: brand.version, times: (times ?? brand.times).join(','),
            default_caption: next.default_caption ?? brand.default_caption, hashtags: next.hashtags ?? brand.hashtags } }),
          ...(switched && { comments: { brand: brand.id, seen: seenSettings(settings), mode: shared!.mode, limit: String(shared!.limit), ...(shared!.first && { first: 'on' }), ...(replies && { replies: 'on' }) } }),
        },
        view: { items: [{ title: brand.name, detail: [...new Set(match.accounts.map(a => a.name))].filter(n => n !== brand.name).join(', ') }], rows, confirm: 'Save changes', dismiss: 'Keep as is',
          note: switched && !replies ? 'New comments wait in the inbox. First comments still go out where they are on.'
            : switched && shared!.mode !== 'live' ? 'Nothing is sent until Sending is set to Live on the brand’s page.' : undefined },
      });
      return OFFERED;
    },
  }),
  change_alerts: tool({
    doing: 'Checking your alerts', did: 'Checked your alerts', needs: 'owner', about: `Offers to turn email alerts on or off: ${ALERTS.map(a => `${a.key} (${a.label})`).join(', ')}.`,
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
