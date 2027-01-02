import 'server-only';
import { and, eq, sql } from '@glacier/database';
import { comment_settings, comments, manual_uploads, posts, publication_control } from '@glacier/database/schema';
import { z } from 'zod';
import type { BrandFields } from '../app/brands/actions';
import type { CommentFields } from '../app/comments/actions';
import type { SaveInput } from '../app/publishing/actions';
import { MAX_CHANNELS, MAX_FIRST_COMMENT, REPEATS, type PublishInput } from '../app/publishing/new/types';
import { ALERTS, type AlertSettings } from './alerts';
import { brandOf, NO_COMMENTS, onlyPosts, state, text, tool, type Directory } from './assistant-tools';
import { brandSettings, type Brand } from './brands';
import { MAX_REPLY, type ChangeView, type Upload } from './chat';
import { accounts, commentControl, seenSettings, sharedSettings, type Mode } from './comments';
import { alertSettings, read } from './data';
import { hasTitle, platform, postsOnly, zoneLabel } from './format';
import { captionLimit, postCopy, tagList } from './hashtags';
import { PostOptions } from './post-options';
import { LEAD_MS, mayChange, postProblem, tiktokDraft, type Operation } from './post-rules';
import { postingTimes } from './posting-times';
import { publishableRenders, type PublishRequest } from './publish';
import { channels, postsById, type Post } from './posts';
import { instant, nextTimes } from './slots';
import { can } from './studio';
import { tags as allTags } from './tags';
import { zone } from './zone';

type AlertKey = (typeof ALERTS)[number]['key'];
/** `T` with its optional fields named too. A field added to a page's action then doesn't compile until the tool here or in mcp-tools.ts takes it, or leaves it out with `undefined`. */
type Complete<T> = { [K in keyof Required<T>]: T[K] extends (infer Item extends object)[] ? Complete<Item>[] : T[K] };
/** What a card, or a change offered over /mcp, does when it's confirmed. Stored in chat_changes, run by app/chat-actions.ts through each page's own action. */
export type Action =
  | { type: 'posts'; operation: Operation; posts: { id: string; date: string; at?: string; platform: string; title: string; said: string; done?: boolean }[] }
  | { type: 'comment'; id: string; move: 'reply' | 'ignore' | 'cancel' | 'review' | 'sent' | 'unsent'; /** The reply it already got, for another one. */ seen?: 'replied'; text?: string; version?: string }
  | { type: 'publish'; input: Complete<PublishRequest>; title: string }
  | { type: 'pause'; paused: boolean }
  | { type: 'brand'; id: string; name: string; /** For saveBrand(). */ fields?: Complete<BrandFields>; /** For saveComments(). */ comments?: Complete<CommentFields> }
  | { type: 'alerts'; rules: Partial<Record<AlertKey, boolean>> }
  // Only offered over /mcp; see mcp-tools.ts. `fields` are for the page's own action.
  | { type: 'edit'; input: Complete<SaveInput>; title: string }
  | { type: 'replies'; what: 'save' | 'approve' | 'revoke'; fields: Record<string, string>; name: string; brandId: string }
  | { type: 'tag'; what: 'create' | 'change' | 'delete'; tag: { id: string; name: string; color: number } }
  | { type: 'setup'; what: 'create' | 'rename' | 'delete' | 'move'; fields: Record<string, string>; name: string };
export type Offer = { targets: string[]; action: Action; view: ChangeView };

const DAY = 86_400_000;
const MAX_POSTS = 20;
export const OFFERED = { card: 'Shown below your reply. Nothing has changed yet.' };
const LOCAL = /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/;
export const TIME = text('In the workspace’s time zone, YYYY-MM-DDTHH:MM.');
export const PLATFORMS = z.array(z.enum(['YouTube', 'Facebook', 'Instagram', 'TikTok'])).nullable().describe('Only these platforms. Null for all.');
/** What a card says about a post that TikTok gets as a draft. */
export const TO_TIKTOK = { label: 'TikTok', to: 'Goes to the TikTok app as a draft, to finish there' };
/** For both descriptions of post_video. */
export const TIKTOK_RULE = 'TikTok only gets the video as a draft in its app, where the operator finishes and posts it.';

/** Reads and writes times on the workspace's clock, which `label` names. */
export async function clocks() {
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
export const onPlatform = (wanted: string[] | null, identifier: string) => !wanted || wanted.includes(platform(identifier).name);

const POST_CARDS = {
  move: { operation: 'schedule', button: 'Move', dismiss: "Don't move" },
  approve: { operation: 'schedule', button: 'Schedule', dismiss: 'Not now' },
  draft: { operation: 'draft', button: 'Move to drafts', dismiss: 'Keep as is' },
  cancel: { operation: 'cancel', button: 'Cancel', dismiss: 'Keep as is' },
  publish_now: { operation: 'publish', button: 'Publish now', dismiss: 'Not now' },
  retry: { operation: 'retry', button: 'Post again', dismiss: 'Not now' },
  restart: { operation: 'restart', button: 'Start over', dismiss: 'Not now' },
} as const satisfies Record<string, { operation: Operation; button: string; dismiss: string }>;

/** The big "9:00 AM → 12:00 PM" line, and what the receipt says afterwards. */
function step(action: keyof typeof POST_CARDS, post: Post, at: Date | null, { clock, date, longDate, label }: Clocks) {
  const was = new Date(post.publishDate);
  const from = state(post) === 'Scheduled' ? clock.format(was) : state(post);
  if (action === 'draft') return { from, to: 'Draft', day: longDate.format(was), said: 'Moved to drafts' };
  if (action === 'cancel') return { from, to: 'Cancelled', day: longDate.format(was), said: 'Cancelled' };
  if (action !== 'move' && action !== 'approve') return { from, to: 'Now', said: action === 'publish_now' ? 'Publishing now' : 'Posting again' };
  const next = at ?? was;
  const moved = date.format(was) !== date.format(next);
  return {
    from: moved && from !== 'Draft' ? `${date.format(was)}, ${from}` : from, to: moved ? `${date.format(next)}, ${clock.format(next)}` : clock.format(next),
    day: moved ? label : `${longDate.format(next)}, ${label}`,
    said: `${action === 'move' ? 'Moved to' : 'Scheduled for'} ${date.format(next)}, ${clock.format(next)}`,
  };
}

const commentRow = (id: string) => read(async tx => (await tx.select({
  state: comments.state, response: comments.response, live: sql<boolean>`${comment_settings.mode} = 'live'`, paused: publication_control.comments_paused,
}).from(comments).innerJoin(comment_settings, eq(comment_settings.channel_id, comments.channel_id)).crossJoin(publication_control).where(eq(comments.id, id)))[0]);

type Render = {
  title: string; caption: string; brandId: string; preview: string; postedTo: string[];
};
const renderFor = (id: string) => read(async tx => (await tx.execute<Render>(sql`
  select coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title, coalesce(v.script->>'caption', v.narration->>'caption', '') as caption,
    t.niche_id as "brandId", v.preview_url as preview,
    coalesce(d."postedTo", '{}') as "postedTo"
  from ${publishableRenders} and v.id = ${id}`))[0]);

/** An uploaded file in the shape of a render. It belongs to no brand, and only its own posts count against it. */
async function uploadFor({ url }: Upload, brandId: string): Promise<Render> {
  const sent = await read(async tx => tx.select({ id: posts.account_id }).from(posts).where(eq(posts.media_url, url)));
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

export const names = (brands: Directory) => brands.map(b => b.name).join(', ');

/** What Compose offers beyond the chat's own fields. Only /mcp has these; the chat leaves them out. Null keeps the default, or what a saved post has. */
export const EXTRAS = {
  tags: z.array(z.string()).nullable().describe('Names of existing tags, only used inside Glacier. Replaces the ones a saved post has. Null leaves them.'),
  first_comment: text(`Posted under the video once it is out, up to ${MAX_FIRST_COMMENT} characters. Empty uses the brand's approved one. Not on TikTok.`),
  cover: z.object({
    ref: z.string().describe('upload:... from upload_file.'), at_ms: z.number().int().min(0).nullable().describe('The moment in the video this picture shows. Instagram uses it. Null for a picture that is not in the video.'),
  }).nullable().describe('Null leaves the cover as it is.'),
  visibility: z.enum(['public', 'unlisted', 'private']).nullable().describe('YouTube only.'),
  youtube_tags: z.array(z.string()).nullable().describe('YouTube search tags. Viewers do not see them.'),
  notify_subscribers: z.boolean().nullable().describe('YouTube only. On unless turned off.'),
  made_for_kids: z.boolean().nullable().describe('YouTube only. Off unless turned on.'),
  collaborators: z.array(z.string()).nullable().describe('Instagram only. Up to 3 usernames to invite.'),
  share_to_feed: z.boolean().nullable().describe('Instagram only. On unless turned off.'),
};
export type Extras = z.infer<z.ZodObject<typeof EXTRAS>>;

/** Only for new posts. */
export const NEW_EXTRAS = {
  ...EXTRAS,
  per_platform: z.array(z.object({ platform: z.enum(['YouTube', 'Facebook', 'Instagram', 'TikTok']), title: text('Null for the shared one.'), caption: text('Null for the shared one.'), hashtags: text('Null for the shared ones.') }))
    .nullable().describe('Different words on some platforms.'),
  repeat: z.object({ every_days: z.literal([1, 7, 14, 28]), times: z.number().int().min(2).max(12).describe('How many posts in all, with the first.') }).nullable()
    .describe('Posts an uploaded video again at the same time of day. Not for library videos.'),
};
type NewExtras = z.infer<z.ZodObject<typeof NEW_EXTRAS>>;

/** A post's platform settings with these changes. A setting at the platform's default is left out. What a person chose for TikTok stays, and nothing here can choose it. */
export function mergeOptions(now: PostOptions, { youtube_tags, notify_subscribers, made_for_kids, collaborators, share_to_feed }: Partial<Extras>) {
  const some = (list: string[]) => list.length ? list : undefined;
  const next: Complete<PostOptions> = {
    keywords: youtube_tags ? some(youtube_tags) : now.keywords,
    notify: notify_subscribers == null ? now.notify : notify_subscribers ? undefined : false,
    kids: made_for_kids == null ? now.kids : made_for_kids || undefined,
    collaborators: collaborators ? some(collaborators.map(name => name.trim().replace(/^@/, ''))) : now.collaborators,
    feed: share_to_feed == null ? now.feed : share_to_feed ? undefined : false,
    tiktok: now.tiktok,
  };
  const { data, error } = PostOptions.safeParse(next);
  return data ? { options: data } : { error: error!.issues[0].message };
}

/** What `extras` change, in words. */
export const extraRows = ({ tags, first_comment, cover, visibility, youtube_tags, notify_subscribers, made_for_kids, collaborators, share_to_feed }: Partial<Extras>) => {
  const yes = (on: boolean) => on ? 'Yes' : 'No', list = (all: string[]) => all.join(', ') || 'None';
  return [
    tags && { label: 'Tags', to: list(tags) }, first_comment != null && { label: 'First comment', to: first_comment.trim() || 'The brand’s own' }, cover && { label: 'Cover', to: 'New picture' },
    visibility && { label: 'YouTube visibility', to: visibility }, youtube_tags && { label: 'YouTube tags', to: list(youtube_tags) },
    notify_subscribers != null && { label: 'Tell YouTube subscribers', to: yes(notify_subscribers) }, made_for_kids != null && { label: 'Made for kids', to: yes(made_for_kids) },
    collaborators && { label: 'Instagram collaborators', to: list(collaborators) }, share_to_feed != null && { label: 'Share to Instagram feed', to: yes(share_to_feed) },
  ].filter(row => !!row);
};

/** The ids behind `extras`, or why they can't be used. Tags are left out when none were given. */
export async function resolveExtras({ tags: wanted, cover, first_comment }: Partial<Extras>): Promise<{ tags?: string[]; cover?: PublishInput['cover'] } | { error: string }> {
  if ((first_comment?.trim().length ?? 0) > MAX_FIRST_COMMENT) return { error: `Keep the first comment to ${MAX_FIRST_COMMENT} characters.` };
  const known = wanted?.length ? await allTags() : [];
  const found = wanted?.map(name => ({ name, id: known.find(t => t.name.toLowerCase() === name.trim().toLowerCase())?.id }));
  const missing = found?.filter(t => !t.id).map(t => t.name);
  if (missing?.length) return { error: `No tag called ${missing.join(', ')}. Tags: ${known.map(t => t.name).join(', ') || 'none yet'}. Make one with change_tag first.` };
  const picture = cover && await uploaded(cover.ref, 'cover');
  if (cover && !picture) return { error: `Unknown cover ${cover.ref}. Upload it with upload_file first.` };
  return { ...(found && { tags: found.map(t => t.id!) }), ...(picture && { cover: { uploadId: picture.id, ms: cover!.at_ms } }) };
}

/** The file behind an upload:... ref, as long as it is still stored. */
export async function uploaded(ref: string, kind: 'video' | 'cover'): Promise<Upload | null> {
  const { data: id } = z.uuid().safeParse(/^upload:(\S+)$/.exec(ref.trim())?.[1]);
  if (!id) return null;
  const [row] = await read(async tx => tx.select({ id: manual_uploads.id, url: manual_uploads.path, name: manual_uploads.name, at: manual_uploads.created_at })
    .from(manual_uploads).where(and(eq(manual_uploads.id, id), eq(manual_uploads.kind, kind))));
  if (!row) return null;
  const { clock, date } = await clocks();
  return { id: row.id, url: row.url, name: `${row.name ?? 'Unnamed file'}, uploaded ${date.format(row.at)}, ${clock.format(row.at)}` };
}

const MODES = { off: 'off', preview: 'shadow', live: 'live' } as const satisfies Record<string, Mode>;
const SENDING: Record<Mode, string> = { off: 'Off', shadow: 'Preview', live: 'Live' };
/** The rest of a brand's comment settings. Only /mcp has these. */
export const COMMENT_EXTRAS = {
  sending: z.enum(['off', 'preview', 'live']).nullable().describe('off does not load comments. preview shows what would be sent and sends nothing. live sends approved replies publicly.'),
  first_comments: z.boolean().nullable().describe("Whether the brand's approved first comment goes under each new post."),
  daily_limit: z.number().int().min(1).max(500).nullable().describe('The most comments a channel sends a day.'),
};
type CommentExtras = z.infer<z.ZodObject<typeof COMMENT_EXTRAS>>;

/** Tools that offer a change. Each checks it's possible, then shows a card; none of them changes anything. */
export const CHANGE_TOOLS = {
  change_posts: tool({
    doing: 'Checking the posts', did: 'Checked the posts',
    needs: 'editor',
    about: `Offers to change scheduled, draft or failed posts from list_posts. move sets a new time; approve schedules a draft, keeping its time when time is null; draft takes a scheduled post off the schedule; cancel deletes it; publish_now is for drafts and scheduled posts; retry is for failed posts and first checks whether they went out; restart uploads a failed post from the start, only when retrying keeps failing. Put every post for the same action in one call.`,
    input: z.object({
      action: z.enum(['move', 'approve', 'draft', 'cancel', 'publish_now', 'retry', 'restart']),
      posts: z.array(z.object({ ref: z.string().describe('A post ref from list_posts.'), time: TIME })), platforms: PLATFORMS,
    }),
    async run({ action, posts: wanted, platforms }, { refs, offer }) {
      if (!wanted.length) return { error: 'Name at least one post.' };
      const { operation, button, dismiss } = POST_CARDS[action];
      const all = await Promise.all(wanted.map(({ ref }) => refs.find(ref)));
      const [data, local, editor] = await Promise.all([postsById(all.flatMap(f => f && 'channels' in f.item ? f.item.channels.map(c => c.id) : [])), clocks(), can('editor')]);
      const live = new Map(data.map(p => [p.id, p]));
      const items: NonNullable<ChangeView['items']> = [];
      const changes: (Action & { type: 'posts' })['posts'] = [];
      const skipped: string[] = [];
      let drafts = false, youtube = false;
      for (const [i, { ref, time }] of wanted.entries()) {
        const found = all[i];
        if (found?.kind !== 'posts' || !('channels' in found.item)) return { error: `Unknown post ${ref}. Use list_posts first.` };
        const { item } = found;
        const at = time && (action === 'move' || action === 'approve') ? local.parse(time) : null;
        if (action === 'move' && !at) return { error: 'Give each post a new time as YYYY-MM-DDTHH:MM.' };
        if (at && (at.getTime() < Date.now() + LEAD_MS || at.getTime() > Date.now() + 365 * DAY)) return { error: 'Times must be at least 2 minutes ahead and within a year.' };
        const picked: Post[] = [];
        for (const channel of item.channels.filter(c => onPlatform(platforms, c.platform))) {
          const post = live.get(channel.id);
          const why = !post ? 'This post changed. Use list_posts again.'
            : !editor && (action !== 'cancel' || !mayChange(editor, post)) ? 'Contributors can only cancel their own drafts, until they’re approved.'
            // The card can't show everything a contributor wrote.
            : post.needsApproval && action !== 'cancel' ? 'A teammate wrote this. Look at it in Publishing to approve it.' : postProblem(operation, post, at?.toISOString());
          if (post && !why) picked.push(post);
          else skipped.push(`${item.title}, ${platform(channel.platform).name}: ${why}`);
        }
        if (!picked.length) continue;
        drafts ||= picked.some(tiktokDraft);
        youtube ||= !['draft', 'cancel'].includes(action) && picked.some(p => platform(p.integration.providerIdentifier).key === 'youtube');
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
          items, dismiss, danger: action === 'cancel', youtube,
          confirm: many ? ['move', 'approve', 'cancel'].includes(action) ? `${button} ${items.length} posts` : `${button} (${items.length})`
            : action === 'move' ? `Move to ${first.to}` : action === 'cancel' ? 'Cancel post' : button,
          note: action === 'cancel' ? "This deletes the post. It can't be undone." : action === 'draft' ? "It won't go out until you approve it again."
            : action === 'restart' ? 'If the first try did reach the platform, this posts it twice. Check there first.'
            : drafts && action !== 'move' ? 'TikTok gets it as a draft, to finish in the TikTok app.' : undefined,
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
    about: `Offers to post a finished video from list_videos that isn't scheduled yet, or a video the operator attached. For a contributor it is always a draft for approval. ${TIKTOK_RULE} Null time picks the brand's next free time. Null title, caption and hashtags use the video's own with the brand's defaults. Call once per video.`,
    input: z.object({
      ref: z.string().describe('A video ref from list_videos, or an attached one, such as u1.'), brand: text('Brand or channel name for an attached video, which needs one. Null for the others.'), when: z.enum(['schedule', 'now', 'draft']), time: TIME, platforms: PLATFORMS,
      title: text('Up to 100 characters. An attached video needs one.'), caption: text('Without hashtags.'), hashtags: text('Separated by spaces.'),
      made_with_ai: z.boolean().nullable().describe("Whether AI made the video, which Instagram, YouTube and TikTok may label. Only set it when the operator says so. Null repeats the brand's last Instagram post."),
    }),
    async run({ ref, brand: wanted, when: asked, time, platforms, title, caption, hashtags, made_with_ai, ...rest }, { refs, uploads, slots, brands, offer }) {
      const extras: Partial<NewExtras> = rest, { per_platform, repeat, visibility, first_comment } = extras;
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
      if (repeat && !upload) return { error: 'A library video goes to each channel once, so it can’t repeat. Upload the video to repeat it.' };
      if (repeat && when === 'now') return { error: 'Pick a date and time to repeat this post.' };
      const set = mergeOptions({}, extras), more = await resolveExtras(extras);
      if ('error' in set) return set;
      if ('error' in more) return more;
      const [render, setup, live] = await Promise.all([upload ? uploadFor(upload, owner!.id) : renderFor(id), brandSettings(), channels()]);
      const brand = setup.find(b => b.id === render?.brandId);
      if (!render || !brand) return { error: "This video can't be posted from here, or it was already posted." };
      const accounts = brands.find(b => b.id === brand.id)?.accounts.map(a => a.id) ?? [];
      const targets = live.filter(c => accounts.includes(c.id) && ['youtube', 'facebook', 'instagram', 'tiktok'].includes(platform(c.identifier).key)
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
      const destinations = targets.map(c => {
        const { key, name: network } = platform(c.identifier), own = per_platform?.find(p => p.platform === network);
        const words = own?.caption?.trim() ?? body;
        return { id: c.id, network, limit: captionLimit(key), title: hasTitle(key) ? (own?.title ?? name).trim() : '', caption: words,
          hashtags: own ? tagList(own.hashtags ?? hashtags ?? copy.hashtags, words).join(' ') : tags, visibility: visibility ?? 'public' as const, options: set.options };
      });
      const whole = (d: { caption: string; hashtags: string }) => [d.caption, d.hashtags].filter(Boolean).join('\n\n');
      const long = destinations.find(d => whole(d).length > d.limit || d.caption.length > 5000 || d.hashtags.length > 1000);
      if (long) return { error: `The caption is too long for ${long.network}.` };
      const untitled = destinations.find(d => d.title.length > 100 || (d.network === 'YouTube' && !d.title));
      if (untitled) return { error: `The title for ${untitled.network} has to be 1 to 100 characters.` };
      const madeWithAi = made_with_ai ?? brand.made_with_ai;
      // YouTube is only told when AI made it.
      const told = ['instagram', ...(madeWithAi ? ['youtube'] : [])].filter(key => targets.some(c => platform(c.identifier).key === key)).map(key => platform(key).name);
      const drafts = targets.filter(c => postsOnly(c.identifier)).length, direct = drafts < targets.length;
      // Someone who attached a video in the chat sees it on the card. An app only names an upload, so the approval has to say which file it is.
      const rows = [...(upload && ref.trim().startsWith('upload:') ? [{ label: 'File', to: upload.name }] : []), ...(repeat ? [{ label: 'Repeats', to: `${REPEATS[repeat.every_days]}, ${repeat.times} times` }] : []), ...(drafts ? [TO_TIKTOK] : []), ...extraRows(extras)];
      offer({
        targets: [`video:${id}`],
        action: { type: 'publish', title: name, input: {
          requestId: crypto.randomUUID(), source: upload ? { uploadId: id } : { videoId: id }, brandId: brand.id, madeWithAi, type: when, date: at.toISOString(),
          destinations: destinations.map(({ network: _, limit: __, ...d }) => d),
          tags: more.tags ?? [], cover: more.cover ?? null, firstComment: first_comment || undefined, repeat: repeat ? { every: repeat.every_days, times: repeat.times } : undefined,
        } },
        view: {
          items: [{ title: name, detail: [...new Set(targets.map(c => c.name))].join(', '), preview: render.preview, platforms: targets.map(c => c.identifier),
            ...when === 'now' ? { to: 'Now' } : when === 'draft' ? { to: 'Draft', day: `${longDate.format(at)}, ${clock.format(at)}` } : { to: clock.format(at), day: `${longDate.format(at)}, ${label}` } }],
          text: per_platform?.length ? destinations.map(d => `${d.network}: ${[d.title, whole(d)].filter(Boolean).join('\n')}`).join('\n\n') : full,
          youtube: destinations.some(d => d.network === 'YouTube'), ...(rows.length && { rows }), confirm: editor ? { now: direct ? 'Publish now' : 'Send now', draft: 'Save draft', schedule: 'Schedule' }[when] : 'Save for approval', dismiss: 'Not now',
          note: [when === 'now' && direct && `It goes out publicly right away${drafts ? ', except on TikTok' : ''}.`, !editor && 'It goes out once an editor or the owner approves it.',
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
    async run({ brand: name, automatic_replies: replies, ...rest }, { brands, offer }) {
      const { sending = null, first_comments: first = null, daily_limit: limit = null, ...next }: typeof rest & Partial<CommentExtras> = rest;
      const asked = [sending, first, replies, limit].filter(value => value !== null).length;
      const match = brandOf(brands, name);
      const brand = (await brandSettings()).find(b => b.id === match?.id);
      if (!match || !brand) return { error: `No brand called ${name}. Brands: ${names(brands)}.` };
      if (next.times?.some(t => !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || (next.times?.length ?? 0) > 24) return { error: 'Use up to 24 times, each as HH:MM.' };
      if ((next.default_caption?.length ?? 0) > 1000 || (next.hashtags?.length ?? 0) > 300) return { error: 'The default caption or hashtags are too long.' };
      const times = next.times && [...new Set(next.times)].sort();
      const rows = brandRows(brand, { ...next, times });
      const settings = asked ? await accounts(brand.id) : [], shared = sharedSettings(settings);
      if (asked && !shared) return { error: onlyPosts(brand) ? NO_COMMENTS : 'This brand has no channel with comment settings yet. They appear within 15 minutes of connecting one.' };
      // All four together say what every channel should have, whatever each has now.
      if (asked && asked < 4 && !shared!.same) return { error: `The channels of ${brand.name} still have different comment settings. The operator has to save them once on [its page](/brands/${brand.id}).` };
      const fields = rows.length > 0;
      const word = (on: boolean) => on ? 'On' : 'Off';
      const now = shared && { mode: shared.mode, first: shared.first, replies: shared.replies, limit: shared.limit };
      const then = now && { mode: sending ? MODES[sending] : now.mode, first: first ?? now.first, replies: replies ?? now.replies, limit: limit ?? now.limit };
      const describe = (s: NonNullable<typeof now>) => [['Sending', SENDING[s.mode]], ['First comments', word(s.first)], ['Automatic replies', word(s.replies)], ['Daily limit', String(s.limit)]];
      const before = now && describe(now);
      const changed = then ? describe(then).flatMap(([label, to], i) => !shared!.same ? { label, from: 'Differs by channel', to } : before![i][1] === to ? [] : { label, from: before![i][1], to }) : [];
      const switched = changed.length > 0, goesLive = then?.mode === 'live' && settings.some(s => s.mode !== 'live');
      rows.unshift(...changed);
      if (!rows.length) return { error: 'It is already set that way.' };
      offer({
        targets: [`brand:${brand.id}`],
        action: { type: 'brand', id: brand.id, name: brand.name,
          ...(fields && { fields: { niche: brand.id, version: brand.version, times: (times ?? brand.times).join(','),
            default_caption: next.default_caption ?? brand.default_caption, hashtags: next.hashtags ?? brand.hashtags } }),
          ...(switched && { comments: { brand: brand.id, seen: seenSettings(settings), mode: then!.mode, limit: String(then!.limit), first: then!.first ? 'on' : undefined, replies: then!.replies ? 'on' : undefined, authorize: goesLive ? 'on' : undefined } }),
        },
        view: { items: [{ title: brand.name, detail: [...new Set(match.accounts.map(a => a.name))].filter(n => n !== brand.name).join(', ') }], rows, confirm: 'Save changes', dismiss: 'Keep as is',
          note: !switched ? undefined : goesLive ? 'From now on, approved first comments and replies go out publicly on all of its channels.'
            : replies === false ? 'New comments wait in the inbox. First comments still go out where they are on.'
            : then!.mode !== 'live' ? 'Nothing is sent until Sending is set to Live on the brand’s page.' : undefined },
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
