import 'server-only';
import { createHash } from 'node:crypto';
import { and, eq, inArray, sql, type Tx } from '@glacier/database';
import { posts, tips, videos } from '@glacier/database/schema';
import { z } from 'zod';
import { MAX_CHANNELS, MAX_FIRST_COMMENT, occurrences, REPEATS, type PublishInput } from '../app/publishing/new/types';
import { currentLinks } from './channel-mapping';
import { write } from './data';
import { count, platform, zoneLabel } from './format';
import { asset } from './media-assets';
import { scheduleLimit } from './plan';
import { platformOptions, PostOptions } from './post-options';
import { currentChannels } from './posts';
import { expireDue, keepUploads, syncVideo } from './queue';
import { can, requireWrite } from './studio';
import { setTags } from './tags';
import { knownZone, zone } from './zone';

export type Result = { message: string; ok: boolean; /** Refused because an earlier copy of this request already did it. */ already?: true };
type VideoRow = { status: string; pipeline_niche_id: string | null; preview_url: string | null; niche_id: string };

const PLATFORMS = ['youtube', 'facebook', 'instagram', 'tiktok'];

// Strict objects: clients never send media URLs; they are looked up here.
const Input = z.strictObject({
  requestId: z.uuid(),
  source: z.union([z.strictObject({ videoId: z.uuid() }), z.strictObject({ uploadId: z.uuid() })]),
  brandId: z.uuid().nullable(),
  // Older chat cards have neither, nor the options, first comment and repeat below.
  tags: z.array(z.uuid()).max(50, 'Use up to 50 tags.').default([]),
  cover: z.strictObject({ uploadId: z.uuid(), ms: z.int().min(0).max(86_400_000).nullable() }).nullable().default(null),
  // Chat cards from before this was asked don't have it. Every post was marked then.
  madeWithAi: z.boolean().default(true),
  type: z.enum(['draft', 'now', 'schedule']),
  date: z.iso.datetime(),
  destinations: z.array(z.strictObject({
    id: z.string().trim().min(1).max(200),
    title: z.string().trim().max(100, 'Keep titles to 100 characters.'),
    caption: z.string().trim().max(5000, 'Keep captions to 5,000 characters.'),
    hashtags: z.string().trim().max(1000, 'Keep hashtags to 1,000 characters.'),
    visibility: z.enum(['public', 'private', 'unlisted']),
    options: PostOptions.default({}),
  })).min(1, 'Choose at least one channel.').max(MAX_CHANNELS),
  firstComment: z.string().trim().max(MAX_FIRST_COMMENT, `Keep the first comment to ${MAX_FIRST_COMMENT} characters.`).default(''),
  repeat: z.strictObject({ every: z.literal([1, 7, 14, 28]), times: z.int().min(2, 'Repeat a post at least 2 times.').max(12, 'Repeat a post up to 12 times.') }).nullable().default(null),
}) satisfies z.ZodType<PublishInput>;
export type PublishRequest = z.input<typeof Input>;

/**
 * `from` + `where` for the library videos publishPosts() accepts (aliases v, t, d), shared by the composer and the video page; append
 * `and ...` to narrow. Not in new/types.ts, which the browser loads.
 */
export const publishableRenders = sql`videos v join tips t on t.id = v.tip_id
  left join lateral (select array_agg(p.account_id) as "postedTo" from posts p where p.video_id = v.id or p.id = any(v.post_ids)) d on true
  where v.pipeline_niche_id is null and v.preview_url is not null and v.status in ('rendered', 'drafted', 'scheduled', 'published')`;

// A video may go to more accounts later; the queue itself refuses a second post on the same one.
function videoProblem(row: VideoRow | undefined, brandId: string | null) {
  if (!row) return 'This video no longer exists.';
  if (row.pipeline_niche_id) return 'Automation already posted this video.';
  if (!['rendered', 'drafted', 'scheduled', 'published'].includes(row.status)) return `This video is ${row.status}, not rendered.`;
  if (!row.preview_url) return 'Glacier doesn’t have this video’s file. Upload it instead.';
  if (brandId && row.niche_id !== brandId) return 'This video belongs to another brand.';
  return null;
}

/** Rolls the transaction back with a message for the user. */
class Refuse extends Error {
  constructor(message: string, readonly already?: true) { super(message); }
}

// Each repeat is a request of its own, the same one every time it is sent. Postgres reads 32 hex digits as a uuid.
const requestOf = (id: string, i: number) => i ? createHash('sha256').update(`${id}:${i}`).digest('hex').slice(0, 32) : id;

// The dashboard, batches and MCP all enter here. Callers cannot choose an approval level.
export async function publishingAccess() {
  try {
    await requireWrite('contributor');
    const approval = !await can('editor');
    return { submit: (input: PublishRequest, shown?: string) => publishPosts(input, approval, shown) };
  } catch (error) {
    return { ok: false, message: (error as Error).message } as const;
  }
}

/**
 * Adds one post per channel to the queue, for each time it repeats, all or none. Sending the same request again adds nothing. With `approval`, whatever was
 * asked for becomes a draft that waits for it. The answer words times in `shown`, or else the workspace's zone.
 */
async function publishPosts(input: PublishRequest, approval: boolean, shown?: string): Promise<Result> {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the post details.' };
  const { destinations, repeat } = parsed.data;
  const type = approval ? 'draft' : parsed.data.type;
  if (new Set(destinations.map(d => d.id)).size !== destinations.length) return { ok: false, message: 'Each channel can be chosen once.' };
  const now = Date.now();
  const at = type === 'now' ? new Date(now) : new Date(parsed.data.date);
  if (type === 'schedule' && (at.getTime() < now + 5 * 60_000 || at.getTime() > now + 365 * 86_400_000)) {
    return { ok: false, message: 'Schedule at least 5 minutes ahead and within a year.' };
  }
  if (repeat && 'videoId' in parsed.data.source) return { ok: false, message: 'A library video goes to each channel once, so it can’t repeat. Upload the video to repeat it.' };
  if (repeat && parsed.data.type === 'now') return { ok: false, message: 'Pick a date and time to repeat this post.' };
  const home = await zone(), local = knownZone(shown) ?? home;
  const times = occurrences(at.getTime(), repeat, home).map(time => new Date(time));
  if (repeat && times.at(-1)!.getTime() > now + 365 * 86_400_000) return { ok: false, message: 'The last repeat is more than a year from now. Repeat it fewer times.' };

  try {
    await write(async tx => {
      const over = type === 'schedule' && await scheduleLimit(tx);
      await add(tx, { ...parsed.data, type }, times, approval);
      const problem = over && await over();
      if (problem) throw new Refuse(problem);
    });
  } catch (error) {
    if (error instanceof Refuse) return { ok: false, message: error.message, ...(error.already && { already: true }) };
    console.error(error);
    return { ok: false, message: 'Could not save these posts, so nothing was added. Try again.' };
  }
  expireDue();
  const channels = count(destinations.length, 'channel');
  const total = destinations.length * times.length;
  return {
    ok: true,
    message: approval ? `Sent ${count(total, 'post')} for approval.`
      : type === 'draft' ? `Saved ${count(total, 'draft')}.`
      : type === 'now' ? `Sending to ${channels} within a minute or two.`
      : `Scheduled on ${channels} ${repeat ? `${REPEATS[repeat.every].toLowerCase()}, ${repeat.times} times, starting` : 'for'} ${at.toLocaleString('en-US', { timeZone: local, dateStyle: 'medium', timeStyle: 'short' })}, ${zoneLabel(local)}.`,
  };
}

async function add(tx: Tx, { requestId, source, brandId, tags, cover, madeWithAi, type, destinations, firstComment }: z.output<typeof Input>, times: Date[], approval: boolean) {
  await keepUploads(tx);
  let media: string;
  const videoId = 'videoId' in source ? source.videoId : null;
  if ('videoId' in source) {
    const [row] = await tx.select({ status: videos.status, pipeline_niche_id: videos.pipeline_niche_id, preview_url: videos.preview_url, niche_id: tips.niche_id })
      .from(videos).innerJoin(tips, eq(tips.id, videos.tip_id)).where(eq(videos.id, source.videoId)).for('update', { of: videos });
    const problem = videoProblem(row, brandId);
    if (problem) throw new Refuse(problem);
    const library = await asset(tx, 'library', source.videoId, 'video');
    if (!library) throw new Refuse('This video is no longer available.');
    media = library.path;
  } else {
    const upload = await asset(tx, 'upload', source.uploadId, 'video');
    if (!upload) throw new Refuse('This upload is no longer available. Upload the video again.');
    media = upload.path;
  }
  const image = cover && await asset(tx, 'upload', cover.uploadId, 'cover');
  if (cover && !image) throw new Refuse('This cover is no longer available. Choose it again.');

  const channels = await currentChannels(tx);
  const links = await currentLinks(tx, channels);
  const once = destinations.map(d => {
    const channel = channels.find(c => c.id === d.id);
    if (!channel || channel.disabled) throw new Refuse(`${channel?.name ?? 'A channel'} is disconnected or turned off.`);
    if (channel.reconnect) throw new Refuse(`${channel.name} is signed out. Reconnect it in Brands first.`);
    const key = platform(channel.identifier).key;
    if (!PLATFORMS.includes(key)) throw new Refuse(`${channel.name} (${key}) is not supported.`);
    const route = links.get(d.id);
    if ((route?.brandId ?? null) !== brandId) throw new Refuse(`${channel.name} belongs to ${route ? 'another brand' : 'no brand'}.`);
    if (route?.platform && route.platform !== key) throw new Refuse(`${channel.name} is ${key} but registered as ${route.platform}.`);
    if (key === 'youtube' && !d.title) throw new Refuse(`Add a YouTube title for ${channel.name}.`);
    const hashtags = d.hashtags.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ');
    return {
      account_id: d.id, video_id: videoId, state: type === 'draft' ? 'draft' : 'queued',
      title: d.title, caption: [d.caption, hashtags].filter(Boolean).join('\n\n'), visibility: key === 'youtube' ? d.visibility : 'public',
      upload_id: 'uploadId' in source ? source.uploadId : null, cover_upload_id: cover?.uploadId ?? null,
      made_with_ai: madeWithAi, media_url: media, cover_url: image?.path ?? null, cover_ms: cover?.ms ?? null, needs_approval: approval,
      options: platformOptions(key, d.options), first_comment: firstComment,
    };
  });
  const rows = times.flatMap((publish_at, i) => once.map(row => ({ ...row, publish_at, request_id: requestOf(requestId, i) })));
  // Waits for a copy of this request that is still saving, then skips what it added.
  const added = await tx.insert(posts).values(rows).onConflictDoNothing().returning({ id: posts.id, account_id: posts.account_id });
  if (added.length !== rows.length) {
    const [sent] = await tx.select({ id: posts.id }).from(posts).where(and(eq(posts.request_id, requestId), inArray(posts.account_id, once.map(r => r.account_id)))).limit(1);
    if (sent && !added.length) throw new Refuse('This was already saved. Check Publishing.', true);
    const taken = once.filter(r => added.filter(a => a.account_id === r.account_id).length < times.length).map(r => channels.find(c => c.id === r.account_id)!.name);
    throw new Refuse(`This video already has a post on ${taken.join(', ')}. Nothing was added.`);
  }
  if (tags.length) await setTags(tx, added.map(a => a.id), tags);
  if (videoId) await syncVideo(tx, videoId, type === 'draft' ? 'Drafted' : 'Scheduled');
}
