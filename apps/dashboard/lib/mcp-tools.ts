import 'server-only';
import { desc, eq, sql } from '@glacier/database';
import { manual_uploads, niches, products } from '@glacier/database/schema';
import { z } from 'zod';
import { FILES } from '../app/analytics/export/files';
import { loadPosts } from '../app/analytics/report';
import { CHUNK_BYTES, MAX_COVER_BYTES, MAX_UPLOAD_BYTES } from '../app/publishing/new/upload';
import {
  CHANGE_TOOLS, clocks, COMMENT_EXTRAS, EXTRAS, extraRows, mergeOptions, names, NEW_EXTRAS, OFFERED, onPlatform, PLATFORMS, resolveExtras, TIKTOK_RULE, TIME, TO_TIKTOK, uploaded, type Action,
} from './assistant-changes';
import { apart, brandOf, dates, REPORT, reportFor, state, text, TOOLS, type Context, type Tool } from './assistant-tools';
import { MAX_REPLY } from './chat';
import { BankContent, bankFor, commentUrl, conversation, inbox, replyVideos, savedReplies, STATES, type Reply, type State } from './comments';
import { read } from './data';
import { hasTitle, platform, postsOnly } from './format';
import { uploadKey } from './mcp-access';
import { editProblem, LEAD_MS, mayChange, textProblem, tiktokDraft } from './post-rules';
import { channels, postsById, released } from './posts';
import { viaMcp } from './session';
import { can } from './studio';
import { postTags, tagUse } from './tags';

// What apps on /mcp can do beyond the chat, so they cover everything the pages do. Left out on purpose: connecting channels, the
// team, the time zone and connected apps, which stay with a person. The chat keeps its shorter list: each tool costs it tokens.

const mcp = <T extends z.ZodObject>(definition: Omit<Tool<T>, 'doing' | 'did'>) => definition;
const YEAR = 365 * 86_400_000;
const POST_REF = z.string().describe('A post ref from list_posts.');

async function postOf({ refs }: Context, ref: string) {
  const found = await refs.find(ref);
  return found && 'channels' in found.item ? found.item : null;
}
async function commentOf({ refs }: Context, ref: string) {
  const found = await refs.find(ref);
  return found?.kind === 'comments' ? (await inbox({ states: STATES, id: found.item.id, page: 1 })).rows[0] : undefined;
}

const SET = { brand: text('Brand name, for the set all of its videos share.'), video: text('A video ref from list_videos, for a set of its own that comes first under that video.') };
/** The first comment and replies of a brand or one video. */
async function setOf({ refs, brands }: Context, { brand, video }: { brand: string | null; video: string | null }) {
  const found = video ? await refs.find(video) : undefined;
  if (video && found?.kind !== 'videos') return { error: `Unknown video ${video}. Use list_videos first.` };
  const match = brandOf(brands, brand);
  if (!found && !match) return { error: `Name a brand or a video. Brands: ${names(brands)}.` };
  const set = await bankFor(found ? { video: found.item.id } : { brand: match!.id });
  return set ? { set } : { error: 'This brand or video no longer exists.' };
}

export const READS = {
  ...TOOLS,
  read_post: mcp({
    about: 'One post in full on each of its platforms: words, settings, tags, cover, who wrote it, its video file, and once it is out its link and all-time numbers. Null means the platform has not reported it, not zero. percent_still_watching has 41 equal steps from the start of the video to its end. On TikTok, goes_out says whether it is posted directly, as a person chose in options, or sent to the app as a draft. Read a draft that needs approval here before approving it.',
    input: z.object({ ref: POST_REF }),
    async run({ ref }, context) {
      const item = await postOf(context, ref);
      if (!item) return { error: `Unknown post ${ref}. Use list_posts first.` };
      const ids = item.channels.map(c => c.id);
      const [posts, tags, editor, { when }, numbers] = await Promise.all([postsById(ids), postTags(ids), can('editor'), dates(), loadPosts(ids)]);
      return { title: item.title, link: item.href, posts: posts.map(p => {
        const n = numbers.find(row => row.id === p.id);
        return {
          platform: platform(p.integration.providerIdentifier).name, account: p.integration.name, state: state(p), time: when(p.publishDate), needs_approval: p.needsApproval, written_by: p.author,
          can_edit: mayChange(editor, p) && !editProblem(p, true), title: p.title, caption: p.content, visibility: p.visibility, made_with_ai: p.madeWithAi, options: p.options,
          ...(postsOnly(p.integration.providerIdentifier) ? { goes_out: tiktokDraft(p) ? 'as a draft in the TikTok app' : 'directly' } : { first_comment: p.firstComment || 'the brand’s own' }), cover: p.cover?.url ?? null, tags: tags.get(p.id)?.map(t => t.name) ?? [], video_file: p.media, error: p.error, url: p.releaseURL,
          ...(released(p) && n && !postsOnly(p.integration.providerIdentifier) && {
            views: n.views, likes: n.likes, comments: n.comments, shares: n.shares, saves: n.saves, reach: n.reach, follows: n.follows, engagement_percent: n.engagement, watch_seconds: n.watch,
            average_watch_seconds: n.average, average_percent_viewed: n.percent, skip_rate_percent: n.skip, percent_still_watching: n.curve,
          }),
        };
      }) };
    },
  }),
  read_comment: mcp({
    about: 'One comment with the whole conversation it is in, a link to it, and the approved replies that could answer it.',
    input: z.object({ ref: z.string().describe('A comment ref from list_comments.') }),
    async run({ ref }, context) {
      const row = await commentOf(context, ref);
      if (!row) return { error: `Unknown comment ${ref}. Use list_comments first.` };
      const [messages, saved, url, { when }] = await Promise.all([conversation(row), savedReplies(row), commentUrl(row), dates()]);
      return { status: row.state, error: row.error, brand: row.brand, platform: platform(row.platform).name, video: row.title, url, suggested_reply: row.response, sending: row.mode,
        conversation: messages.map(m => ({ from: m.ours ? 'us' : 'viewer', this_comment: m.id === row.id, text: m.body, time: when(m.at), ...(m.state && { status: m.state }) })), approved_replies: saved };
    },
  }),
  read_replies: mcp({
    about: 'The first comment and automatic replies written for a brand, or for one video, and whether they are approved. Only approved ones are ever sent. For a brand it also names the videos with a set of their own.',
    input: z.object(SET),
    async run(input, context) {
      const { set, error } = await setOf(context, input);
      if (!set) return { error };
      const own = set.video ? [] : (await replyVideos(set.brandId)).filter(v => v.has_bank);
      return { brand: set.brand, video: set.video?.title, status: !set.bank ? 'nothing written yet' : set.bank.approved_at ? 'approved' : 'draft', first_comment: set.bank?.first_comment ?? '',
        replies: set.bank?.replies.map(r => ({ topic: r.intent, when: r.description, keyword: r.keyword, text: r.text })) ?? [], videos_with_their_own: own.map(v => ({ ref: `video:${v.id}`, title: v.title })) };
    },
  }),
  list_tags: mcp({
    about: 'Every tag and how many posts have it. Tags only organize posts inside Glacier.',
    input: z.object({}),
    run: async () => ({ tags: (await tagUse()).map(t => ({ name: t.name, color: t.color, posts: t.posts })) }),
  }),
  list_products: mcp({
    about: 'The products a brand links to in captions, and the disclosure to put in the caption before any affiliate link.',
    input: z.object({ brand: z.string() }),
    async run({ brand }, { brands }) {
      const match = brandOf(brands, brand);
      if (!match) return { error: `No brand called ${brand}. Brands: ${names(brands)}.` };
      return read(async tx => {
        const [{ disclosure }] = await tx.select({ disclosure: niches.disclosure }).from(niches).where(eq(niches.id, match.id));
        const link = sql`nullif(btrim(${products.affiliate_url}), '')`;
        return { disclosure, products: await tx.select({
          name: products.name, category: products.category, url: sql<string>`coalesce(${link}, ${products.url})`, affiliate: sql<boolean>`${link} is not null`,
        }).from(products).where(eq(products.niche_id, match.id)).orderBy(products.name) };
      });
    },
  }),
  export_analytics: mcp({
    about: 'The full numbers behind read_analytics as a file: every channel, post or day as CSV, or a written summary in Markdown. Use it when the top posts are not enough. YouTube comes in a file of its own, because its numbers may not be added to another platform’s.',
    input: z.object({ file: z.enum(['summary', 'channels', 'posts', 'daily']), ...REPORT }),
    async run({ file, ...filter }, { brands }) {
      const { reports, error } = await reportFor(filter, brands);
      return reports ? apart(reports, async report => ({ period: report.period, content: FILES.get(file)!.make(report) })) : { error };
    },
  }),
  list_uploads: mcp({
    about: 'Videos that were uploaded to Glacier, newest first, and whether they were posted. Look here when the operator names a video or says they uploaded one, then give its ref to post_video. Only use one whose file name matches what they said. Never guess from the size or time, and never take one without a name unless they confirm it. If theirs is not here, it has not been uploaded: call upload_file.',
    input: z.object({}),
    async run() {
      const [rows, { when }] = await Promise.all([read(async tx => tx.select({
        id: manual_uploads.id, name: manual_uploads.name, size: manual_uploads.size, at: manual_uploads.created_at,
        posts: sql<number>`(select count(*)::int from posts p where p.media_url = manual_uploads.path)`,
      }).from(manual_uploads).where(eq(manual_uploads.kind, 'video')).orderBy(desc(manual_uploads.created_at)).limit(40)), dates()]);
      return { uploads: rows.map(u => ({ ref: `upload:${u.id}`, file: u.name ?? 'no name saved, ask before using it', megabytes: u.size && Math.round(u.size / 1024 ** 2 * 10) / 10, uploaded: when(u.at), has_posts: u.posts > 0 })) };
    },
  }),
  upload_file: mcp({
    needs: 'contributor',
    about: `How to get a finished video into Glacier, in any app. If you can run commands on the computer that has the file, give its path and run the command you get: it prints an id, and upload:<id> is the ref for post_video or edit_post. Otherwise, such as in Claude on the web, desktop or a phone, or when a video is attached to the chat, leave path null and give the operator the link. They upload it there, then you find it with list_uploads. Videos are MP4s of up to ${MAX_UPLOAD_BYTES / 1024 ** 2} MB. JPEG covers of up to ${MAX_COVER_BYTES / 1024 ** 2} MB need a path. A command holds a key that works for an hour, so don't share or save it. Uploads nobody posts are deleted after a week.`,
    input: z.object({ kind: z.enum(['video', 'cover']), path: text('Where the file is on the computer you can run commands on. Null when you can’t.') }),
    async run({ kind, path }) {
      const page = { link: '/publishing/upload', next: 'Give the operator this link to upload the video in their browser. When they say it is done, call list_uploads, then post_video.' };
      if (!path) return kind === 'video' ? page : { error: 'A cover can only be sent from a computer you can run commands on. The operator can choose one in Compose.' };
      const { connection, origin } = viaMcp.getStore()!;
      return { run_with_bash: uploadCommand(kind, path, `${origin}/mcp/upload`, uploadKey(connection)), ...(kind === 'video' && { if_that_fails: page }) };
    },
  }),
};

/** Sends a file the way uploadVideo() in upload.ts does: in chunks, then a still if the computer can make one. */
function uploadCommand(kind: 'video' | 'cover', path: string, url: string, key: string) {
  const start = `set -eu
file='${path.replaceAll("'", `'\\''`)}'
url='${url}'
size=$(wc -c < "$file" | tr -d ' ')
send() { curl -sS --fail-with-body -H 'Authorization: Bearer ${key}' "$@"; }`;
  if (kind === 'cover') return `${start}
send -H 'Content-Type: image/jpeg' --data-binary "@$file" "$url?cover=$size"`;
  // The route only keeps these characters too, and turns down anything that isn't an .mp4.
  const name = path.slice(path.lastIndexOf('/') + 1).replace(/[^\w.\- ]+/g, '_');
  return `${start}
started=$(send -H 'Content-Type: application/json' -d "{\\"name\\":\\"${name}\\",\\"size\\":$size}" "$url") || { echo "$started" >&2; exit 1; }
id=$(printf %s "$started" | sed 's/.*"id":"\\([^"]*\\)".*/\\1/')
parts=$(mktemp -d); trap 'rm -r "$parts"' EXIT
split -a 3 -b ${CHUNK_BYTES} "$file" "$parts/part."
seq=0
for part in "$parts"/part.*; do
  send --retry 3 -X PUT -H 'Content-Type: application/octet-stream' --data-binary "@$part" "$url?id=$id&seq=$seq" >&2
  seq=$((seq + 1))
done
ffmpeg -v error -ss 0.5 -i "$file" -frames:v 1 -vf scale=360:-2 "$parts/still.jpg" < /dev/null || : > "$parts/still.jpg"
send -X POST -H 'Content-Type: image/jpeg' --data-binary "@$parts/still.jpg" "$url?id=$id"`;
}

const COMMENT_MOVES = {
  reply_again: { from: 'replied', move: 'reply', confirm: 'Send another reply' },
  take_back: { from: 'ready', move: 'cancel', confirm: 'Take back the reply' },
  reopen: { from: 'failed', move: 'review', confirm: 'Move back to review' },
  mark_sent: { from: 'unknown', move: 'sent', confirm: 'Mark as sent' },
  mark_not_sent: { from: 'unknown', move: 'unsent', confirm: 'Mark as not sent' },
} as const satisfies Record<string, { from: State; move: (Action & { type: 'comment' })['move']; confirm: string }>;

export const CHANGES = {
  ...CHANGE_TOOLS,
  // The page lets contributors cancel their own drafts too. The tool checks which posts those are.
  change_posts: { ...CHANGE_TOOLS.change_posts, needs: 'contributor' as const },
  post_video: {
    ...CHANGE_TOOLS.post_video,
    about: `Prepares posting a finished video: one from list_videos that isn't scheduled yet, or one from list_uploads. If the video isn't in Glacier yet, start with upload_file, which works in every app. Never post a different video than the one they named. For a contributor it is always a draft for approval. ${TIKTOK_RULE} Null time picks the brand's next free time. Null title, caption and hashtags use a library video's own with the brand's defaults. Call once per video.`,
    input: CHANGE_TOOLS.post_video.input.extend({
      ref: z.string().describe('A video ref from list_videos, or upload:<id> from list_uploads or upload_file.'), brand: text('Brand or channel name. An uploaded video needs one. Null for the others.'),
      title: text('Up to 100 characters. An uploaded video needs one.'), ...NEW_EXTRAS,
    }),
  },
  change_brand: {
    ...CHANGE_TOOLS.change_brand,
    about: "Prepares changes to one brand's settings: how its comments are handled, its usual posting times in the workspace’s time zone, default caption and hashtags. The times are only suggested when scheduling; nothing posts by itself. Null leaves a setting as it is. If its channels still have different comment settings, give all four: sending, first_comments, automatic_replies and daily_limit.",
    input: CHANGE_TOOLS.change_brand.input.extend(COMMENT_EXTRAS),
  },
  edit_post: mcp({
    needs: 'contributor',
    about: "Prepares changes to a saved post's words, settings, tags, cover, time or video file, on all of its platforms or some. approve also schedules it, which is how an editor accepts a contributor's draft: read it with read_post first. Once a post is out only its tags can change. Contributors can only edit their own drafts. Null leaves things as they are.",
    input: z.object({
      ref: POST_REF, platforms: PLATFORMS, title: text('Up to 100 characters. Instagram and TikTok have none.'), caption: text('The whole caption, hashtags included.'), time: TIME,
      approve: z.boolean().nullable().describe('Schedules a draft for its time, or for the new one.'), made_with_ai: z.boolean().nullable().describe('Whether AI made the video, which Instagram, YouTube and TikTok may label. Only set it when the operator says so.'),
      video: text('upload:<id> from upload_file, to post that file instead. Not for library videos.'), remove_cover: z.boolean().nullable(), ...EXTRAS,
    }),
    async run({ ref, platforms, title, caption, time, approve, made_with_ai, video, remove_cover, ...extras }, context) {
      const item = await postOf(context, ref);
      if (!item) return { error: `Unknown post ${ref}. Use list_posts first.` };
      const [found, more, file, local, editor] = await Promise.all([postsById(item.channels.map(c => c.id)), resolveExtras(extras), video ? uploaded(video, 'video') : null, clocks(), can('editor')]);
      if ('error' in more) return more;
      if (video && !file) return { error: `Unknown video ${video}. Upload it with upload_file first.` };
      if (approve && !editor) return { error: 'Only an editor or the owner can approve a draft.' };
      const at = time ? local.parse(time) : null;
      if (time && !at) return { error: 'Write the time as YYYY-MM-DDTHH:MM.' };
      const { tags, ...settings } = extras;
      const edits = [title, caption, time, approve, made_with_ai, video, remove_cover, ...Object.values(settings)].some(value => value !== null);

      const posts: (Action & { type: 'edit' })['input']['posts'] = [], changed: typeof found = [], shown: string[] = [], skipped: string[] = [];
      for (const post of found.filter(p => onPlatform(platforms, p.integration.providerIdentifier))) {
        const { providerIdentifier: identifier, name } = post.integration, network = platform(identifier).name;
        const why = !mayChange(editor, post) ? 'Contributors can only change their own drafts, until they’re approved.' : editProblem(post, edits)
          ?? (file && post.videoId ? 'A library video can’t be swapped for another one.' : null);
        if (why) skipped.push(`${network}: ${why}`);
        if (why && !(tags && mayChange(editor, post) && !editProblem(post, false))) continue;
        changed.push(post);
        if (why || !edits) {
          posts.push({ id: post.id, version: post.version, words: undefined });
          continue;
        }
        const when = at ?? new Date(post.publishDate), scheduling = approve && post.state === 'DRAFT';
        if ((at || scheduling) && (when.getTime() < Date.now() + LEAD_MS || when.getTime() > Date.now() + YEAR)) return { error: 'The time must be at least 2 minutes ahead and within a year. Give a new one.' };
        const words = { title: (title ?? post.title).trim(), caption: (caption ?? post.content).trim() };
        const wrong = textProblem(identifier, name, words.title, words.caption), set = mergeOptions(post.options, settings);
        if (wrong || set.error) return { error: wrong ?? set.error };
        posts.push({ id: post.id, version: post.version, words: { ...words, visibility: settings.visibility ?? post.visibility, madeWithAi: made_with_ai ?? post.madeWithAi, options: set.options! } });
        shown.push(`${network}: ${[hasTitle(identifier) && words.title, words.caption].filter(Boolean).join('\n')}`);
      }
      // Otherwise the preview would promise words that only the tags of these posts can go with.
      if (!posts.length || (edits && !shown.length)) return { error: 'This post can’t be changed that way.', reasons: skipped };
      if (approve && !changed.some(p => p.state === 'DRAFT')) return { error: 'Only drafts can be approved. This is already scheduled or out.' };

      const moment = (date: Date) => `${local.date.format(date)}, ${local.clock.format(date)}, ${local.label}`;
      const rows = [
        ...(title !== null ? [{ label: 'Title', to: title }] : []), ...(caption !== null ? [{ label: 'Caption', to: caption.length > 100 ? `${caption.slice(0, 100)}…` : caption || 'None' }] : []),
        ...(at || approve ? [{ label: approve ? 'Goes out' : 'Time', from: at ? moment(new Date(changed[0].publishDate)) : undefined, to: moment(at ?? new Date(changed[0].publishDate)) }] : []),
        ...(made_with_ai !== null ? [{ label: 'Made with AI', to: made_with_ai ? 'Yes' : 'No' }] : []), ...(file ? [{ label: 'Video', to: file.name }] : []),
        ...(remove_cover ? [{ label: 'Cover', to: 'None' }] : []), ...extraRows(extras),
        // Whoever approves a draft approves the comment already written for it too, and how it goes out on TikTok.
        ...(approve && settings.first_comment === null ? [...new Set(changed.filter(p => !postsOnly(p.integration.providerIdentifier)).map(p => p.firstComment).filter(Boolean))].map(to => ({ label: 'First comment', to })) : []),
        ...(approve ? changed.filter(p => postsOnly(p.integration.providerIdentifier)).map(p => tiktokDraft(p) ? TO_TIKTOK : { ...TO_TIKTOK, to: 'Posts directly, as chosen in Glacier' }) : []),
      ];
      if (!rows.length) return { error: 'Say what to change.' };
      context.offer({
        targets: posts.map(p => `post:${p.id}`),
        action: { type: 'edit', title: item.title, input: {
          posts, tags: more.tags, firstComment: settings.first_comment ?? undefined, cover: remove_cover ? null : more.cover, at: at?.toISOString(), schedule: approve || undefined, uploadId: file?.id,
        } },
        view: {
          items: [{ title: item.title, detail: changed.map(p => `${p.integration.name} on ${platform(p.integration.providerIdentifier).name}`).join(', ') }], rows, text: shown.join('\n\n') || undefined,
          youtube: changed.some(p => platform(p.integration.providerIdentifier).key === 'youtube'), confirm: approve ? 'Approve and schedule' : 'Save changes', dismiss: 'Keep as is',
        },
      });
      return { ...OFFERED, ...(skipped.length && { left_out: skipped }) };
    },
  }),
  update_comment: mcp({
    needs: 'editor',
    about: 'Prepares what answer_comment can’t do. reply_again answers a comment that already got a reply. take_back stops a queued reply and puts the comment back in review. reopen puts a failed one back in review. mark_sent and mark_not_sent settle one whose delivery is unconfirmed (status unknown): look at the post on the platform first.',
    input: z.object({ ref: z.string().describe('A comment ref from list_comments.'), action: z.enum(['reply_again', 'take_back', 'reopen', 'mark_sent', 'mark_not_sent']), text: text(`The reply for reply_again, up to ${MAX_REPLY} characters.`) }),
    async run({ ref, action, text: words }, context) {
      const row = await commentOf(context, ref);
      if (!row) return { error: `Unknown comment ${ref}. Use list_comments first.` };
      const { from, move, confirm } = COMMENT_MOVES[action];
      if (row.state !== from) return { error: `This comment's status is ${row.state}. ${action} is for ones that are ${from}.` };
      const reply = words?.trim();
      if (action === 'reply_again' && (!reply || reply.length > MAX_REPLY)) return { error: `Write a reply of up to ${MAX_REPLY} characters.` };
      context.offer({
        targets: [`comment:${row.id}`], action: { type: 'comment', id: row.id, move, ...(action === 'reply_again' && { seen: 'replied', text: reply }) },
        view: { comment: { platform: row.platform, title: row.title ?? 'Untitled post', body: row.body }, ...(action === 'reply_again' && { reply }), confirm, dismiss: 'Keep as is' },
      });
      return OFFERED;
    },
  }),
  change_replies: mcp({
    needs: 'editor',
    about: 'Prepares changes to the first comment and automatic replies of a brand or one video. save writes a draft and takes back any approval. approve lets Glacier send exactly the saved version publicly, where sending is live. revoke stops that. Save and confirm before approving, and read the saved set with read_replies first.',
    input: z.object({
      ...SET, action: z.enum(['save', 'approve', 'revoke']), first_comment: text('Posted once under each new video, up to 500 characters. Empty for none. Null keeps it.'),
      replies: z.array(z.object({
        topic: z.string().describe('Up to 40 letters, digits and spaces. Repeat a topic, with the same when and keyword, for other ways to say it.'), when: z.string().describe('Which comments it answers, such as: Asks why their heel comes off.'),
        keyword: z.string().describe('One word that always gets this reply, or empty.'), text: z.string().describe('The exact public reply, up to 500 characters.'),
      })).nullable().describe('Every reply, up to 40. Replaces the current list. Null keeps it.'),
    }),
    async run({ action, first_comment, replies, ...target }, context) {
      const { set, error } = await setOf(context, target);
      if (!set) return { error };
      const { bank, brand, brandId, video } = set, name = video?.title ?? brand;
      if (action !== 'save' && !bank) return { error: 'Nothing is written yet. Save something first.' };
      if (action === 'approve' && bank!.approved_at) return { error: 'It is already approved.' };
      if (action === 'revoke' && !bank!.approved_at) return { error: 'It isn’t approved.' };
      if (action === 'save' && first_comment === null && replies === null) return { error: 'Give a first comment, replies or both.' };
      const { data: next, error: wrong } = BankContent.safeParse(action !== 'save' ? bank : {
        first_comment: first_comment ?? bank?.first_comment ?? '',
        replies: replies?.map((r): Reply => ({ intent: r.topic.trim().toUpperCase().replaceAll(' ', '_'), description: r.when, keyword: r.keyword, text: r.text })) ?? bank?.replies ?? [],
      });
      if (!next) return { error: wrong.issues[0].message };
      context.offer({
        targets: [`replies:${video?.id ?? brandId}`],
        action: { type: 'replies', what: action, name, brandId, fields: {
          ...(bank ? { id: bank.id, version: bank.version } : video ? { video: video.id } : { brand: brandId }),
          ...(action === 'save' && { first_comment: next.first_comment, replies: JSON.stringify(next.replies) }),
        } },
        view: {
          items: [{ title: name, detail: video ? brand : undefined }], rows: [{ label: 'First comment', to: next.first_comment || 'None' }, { label: 'Replies', to: String(next.replies.length) }],
          text: next.replies.map(r => `${r.intent}${r.keyword && ` (${r.keyword})`}: ${r.text}`).join('\n') || undefined,
          confirm: { save: 'Save draft', approve: 'Approve replies', revoke: 'Revoke approval' }[action], dismiss: 'Keep as is',
          note: { save: 'Nothing from this set is sent until it is approved.', approve: 'Glacier may send these publicly by itself where sending is live.', revoke: 'Nothing from this set is sent until it is approved again.' }[action],
        },
      });
      return OFFERED;
    },
  }),
  change_tag: mcp({
    needs: 'contributor',
    about: 'Prepares making, renaming, recoloring or deleting a tag. Deleting takes it off every post. Contributors can only make them. To tag a post, use edit_post or post_video.',
    input: z.object({ action: z.enum(['create', 'change', 'delete']), tag: z.string().describe('The name of the tag, or of the new one.'), new_name: text('For change. Up to 40 characters.'), color: z.number().int().min(1).max(6).nullable().describe('For change. New tags take the colors in turn.') }),
    async run({ action, tag: name, new_name, color }, { offer }) {
      if (action !== 'create' && !await can('editor')) return { error: 'Only an editor or the owner can change or delete tags.' };
      const known = await tagUse(), tag = known.find(t => t.name.toLowerCase() === name.trim().toLowerCase());
      if (action === 'create' && tag) return { error: `There’s already a tag called ${tag.name}.` };
      if (action !== 'create' && !tag) return { error: `No tag called ${name}. Tags: ${known.map(t => t.name).join(', ') || 'none yet'}.` };
      if (action === 'change' && new_name === null && color === null) return { error: 'Give a new name or color.' };
      const next = { id: tag?.id ?? crypto.randomUUID(), name: (new_name ?? tag?.name ?? name).trim(), color: color ?? tag?.color ?? 1 };
      offer({
        targets: [`tag:${tag?.id ?? next.name.toLowerCase()}`], action: { type: 'tag', what: action, tag: action === 'change' ? next : { ...next, name: tag?.name ?? next.name } },
        view: {
          rows: action === 'change' ? [{ label: 'Tag', from: tag!.name, to: next.name }, ...(color ? [{ label: 'Color', from: String(tag!.color), to: String(color) }] : [])] : [{ label: 'Tag', to: tag?.name ?? next.name }],
          confirm: { create: 'Make tag', change: 'Save tag', delete: 'Delete tag' }[action], dismiss: 'Keep as is', danger: action === 'delete',
          note: action === 'delete' && tag!.posts ? `Comes off ${tag!.posts} posts.` : undefined,
        },
      });
      return OFFERED;
    },
  }),
  manage_brand: mcp({
    needs: 'editor',
    about: 'Prepares making, renaming or deleting a brand. Only a brand without channels, videos or products can be deleted, and its settings and saved replies go with it. The owner connects channels on the brand’s page.',
    input: z.object({ action: z.enum(['create', 'rename', 'delete']), brand: z.string().describe('Its exact name, or the name of the new one.'), new_name: text('For rename. Up to 80 characters.') }),
    async run({ action, brand: name, new_name }, { brands, offer }) {
      // Exact, because a near match must not be deleted.
      const brand = brands.find(b => b.name.toLowerCase() === name.trim().toLowerCase());
      if (action === 'create' && brand) return { error: `You already have a brand called ${brand.name}.` };
      if (action !== 'create' && !brand) return { error: `No brand called ${name}. Brands: ${names(brands)}.` };
      if (action === 'rename' && !new_name?.trim()) return { error: 'Give the new name.' };
      const next = (action === 'rename' ? new_name! : name).trim();
      offer({
        targets: [`brand:${brand?.id ?? next.toLowerCase()}`],
        action: { type: 'setup', what: action, name: action === 'delete' ? brand!.name : next, fields: { ...(brand && { brand: brand.id }), ...(action !== 'delete' && { name: next }) } },
        view: {
          rows: [{ label: 'Brand', from: action === 'rename' ? brand!.name : undefined, to: action === 'delete' ? brand!.name : next }],
          confirm: { create: 'Make brand', rename: 'Rename brand', delete: 'Delete brand' }[action], dismiss: 'Keep as is', danger: action === 'delete',
          note: action === 'delete' ? "Its settings and saved replies are deleted too. It can't be undone." : undefined,
        },
      });
      return OFFERED;
    },
  }),
  move_channel: mcp({
    needs: 'editor',
    about: 'Prepares moving a connected channel to another brand. Its posts and comments go with it, and it takes that brand’s comment settings. A brand has at most one channel on each platform.',
    input: z.object({ channel: z.string().describe('Its name or handle, from read_health or read_brands.'), platform: z.enum(['YouTube', 'Facebook', 'Instagram', 'TikTok']), to_brand: z.string().describe('The exact name of the brand.'), make_brand: z.boolean().nullable().describe('Makes a new brand with that name.') }),
    async run({ channel: wanted, platform: network, to_brand, make_brand }, { brands, offer }) {
      const plain = (name: string) => name.trim().replace(/^@/, '').toLowerCase();
      const live = (await channels()).filter(c => platform(c.identifier).name === network), found = live.filter(c => [c.name, c.profile].some(name => plain(name) === plain(wanted)));
      if (found.length !== 1) return { error: `${found.length ? 'More than one channel is' : 'No channel is'} called ${wanted} on ${network}. Channels there: ${live.map(c => `${c.name}${c.profile && ` (${c.profile})`}`).join(', ') || 'none'}.` };
      const [channel] = found, brand = brands.find(b => b.name.toLowerCase() === to_brand.trim().toLowerCase());
      if (!make_brand && !brand) return { error: `No brand called ${to_brand}. Brands: ${names(brands)}.` };
      if (make_brand && brand) return { error: `You already have a brand called ${brand.name}.` };
      const from = brands.find(b => b.accounts.some(a => a.id === channel.id))?.name, to = brand?.name ?? to_brand.trim();
      if (from === to) return { error: `It is already in ${to}.` };
      offer({
        targets: [`channel:${channel.id}`], action: { type: 'setup', what: 'move', name: `${channel.name} to ${to}`, fields: { id: channel.id, brand: brand?.id ?? 'new', name: to } },
        view: { items: [{ title: channel.name, detail: network }], rows: [{ label: 'Brand', from: from ?? 'None', to: brand ? to : `${to} (new)` }], confirm: 'Move channel', dismiss: 'Keep as is', note: 'Its scheduled posts go with it.' },
      });
      return OFFERED;
    },
  }),
};
