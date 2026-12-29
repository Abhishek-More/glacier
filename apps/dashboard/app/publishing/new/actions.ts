'use server';

import type postgres from 'postgres';
import { z } from 'zod';
import { currentLinks } from '../../../lib/channel-mapping';
import { read, write } from '../../../lib/data';
import { platform, zoneLabel } from '../../../lib/format';
import { currentChannels } from '../../../lib/posts';
import { expireDue, syncVideo } from '../../../lib/queue';
import { rewrite, type Rewrite, type Rewritten } from '../../../lib/rewrite';
import { can, requireWrite } from '../../../lib/studio';
import { setTags } from '../../../lib/tags';
import { zone } from '../../../lib/zone';
import { MAX_CHANNELS, type PublishInput } from './types';

export type Result = { message: string; ok: boolean };
type VideoRow = { status: string; pipeline_niche_id: string | null; preview_url: string | null; niche_id: string };

const PLATFORMS = ['youtube', 'facebook', 'instagram'];

// Strict objects: clients never send media URLs; they are looked up here.
const Input = z.strictObject({
  requestId: z.uuid(),
  source: z.union([z.strictObject({ videoId: z.uuid() }), z.strictObject({ uploadId: z.uuid() })]),
  brandId: z.uuid().nullable(),
  // Older chat cards have neither.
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
  })).min(1, 'Choose at least one channel.').max(MAX_CHANNELS),
}) satisfies z.ZodType<PublishInput>;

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
class Refuse extends Error {}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * Adds one post per channel to the queue, all or none. Sending the same request again adds nothing. From a contributor, whatever
 * they asked for becomes a draft that waits for approval.
 */
export async function publish(input: z.input<typeof Input>): Promise<Result> {
  let approval: boolean;
  try {
    await requireWrite('contributor');
    approval = !await can('editor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the post details.' };
  const { destinations } = parsed.data;
  const type = approval ? 'draft' : parsed.data.type;
  if (new Set(destinations.map(d => d.id)).size !== destinations.length) return { ok: false, message: 'Each channel can be chosen once.' };
  const now = Date.now();
  const at = type === 'now' ? new Date(now) : new Date(parsed.data.date);
  if (type === 'schedule' && (at.getTime() < now + 5 * 60_000 || at.getTime() > now + 365 * 86_400_000)) {
    return { ok: false, message: 'Schedule at least 5 minutes ahead and within a year.' };
  }

  try {
    await write(tx => add(tx, { ...parsed.data, type }, at, approval));
  } catch (error) {
    if (error instanceof Refuse) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: 'Could not save these posts, so nothing was added. Try again.' };
  }
  expireDue();
  const channels = count(destinations.length, 'channel');
  return {
    ok: true,
    message: approval ? `Sent ${count(destinations.length, 'post')} for approval.`
      : type === 'draft' ? `Saved ${count(destinations.length, 'draft')}.`
      : type === 'now' ? `Publishing to ${channels} within a minute or two.`
      : `Scheduled on ${channels} for ${at.toLocaleString('en-US', { timeZone: await zone(), dateStyle: 'medium', timeStyle: 'short' })}, ${zoneLabel(await zone())}.`,
  };
}

async function add(tx: postgres.TransactionSql, { requestId, source, brandId, tags, cover, madeWithAi, type, destinations }: PublishInput, at: Date, approval: boolean) {
  let media: string;
  const videoId = 'videoId' in source ? source.videoId : null;
  if ('videoId' in source) {
    const [row] = await tx<VideoRow[]>`select v.status, v.pipeline_niche_id, v.preview_url, t.niche_id
      from videos v join tips t on t.id = v.tip_id where v.id = ${source.videoId} for update of v`;
    const problem = videoProblem(row, brandId);
    if (problem) throw new Refuse(problem);
    media = row.preview_url!;
  } else {
    const [upload] = await tx<{ path: string }[]>`select path from manual_uploads where id = ${source.uploadId} and kind = 'video'`;
    if (!upload) throw new Refuse('This upload is no longer available. Upload the video again.');
    media = upload.path;
  }
  const [image] = cover ? await tx<{ path: string }[]>`select path from manual_uploads where id = ${cover.uploadId} and kind = 'cover'` : [];
  if (cover && !image) throw new Refuse('This cover is no longer available. Choose it again.');

  const channels = await currentChannels(tx);
  const links = await currentLinks(tx, channels);
  const rows = destinations.map(d => {
    const channel = channels.find(c => c.id === d.id);
    if (!channel || channel.disabled) throw new Refuse(`${channel?.name ?? 'A channel'} is disconnected or turned off.`);
    if (channel.reconnect) throw new Refuse(`${channel.name} is signed out. Reconnect it in Channels first.`);
    const key = platform(channel.identifier).key;
    if (!PLATFORMS.includes(key)) throw new Refuse(`${channel.name} (${key}) is not supported.`);
    const route = links.get(d.id);
    if ((route?.brandId ?? null) !== brandId) throw new Refuse(`${channel.name} belongs to ${route ? 'another brand' : 'no brand'}.`);
    if (route?.platform && route.platform !== key) throw new Refuse(`${channel.name} is ${key} but registered as ${route.platform}.`);
    if (key === 'youtube' && !d.title) throw new Refuse(`Add a YouTube title for ${channel.name}.`);
    const hashtags = d.hashtags.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ');
    return {
      account_id: d.id, video_id: videoId, request_id: requestId, state: type === 'draft' ? 'draft' : 'queued', publish_at: at,
      title: d.title, caption: [d.caption, hashtags].filter(Boolean).join('\n\n'), visibility: key === 'youtube' ? d.visibility : 'public',
      made_with_ai: madeWithAi, media_url: media, cover_url: image?.path ?? null, cover_ms: cover?.ms ?? null, needs_approval: approval,
    };
  });
  // Waits for a copy of this request that is still saving, then skips what it added.
  const added = await tx<{ id: string; account_id: string }[]>`insert into posts ${tx(rows)} on conflict do nothing returning id, account_id`;
  if (added.length !== rows.length) {
    const [sent] = await tx`select 1 from posts where request_id = ${requestId} and account_id in ${tx(rows.map(r => r.account_id))} limit 1`;
    if (sent && !added.length) throw new Refuse('This was already saved. Check Publishing.');
    const taken = rows.filter(r => !added.some(a => a.account_id === r.account_id)).map(r => channels.find(c => c.id === r.account_id)!.name);
    throw new Refuse(`This video already has a post on ${taken.join(', ')}. Nothing was added.`);
  }
  if (tags.length) await setTags(tx, added.map(a => a.id), tags);
  if (videoId) await syncVideo(tx, videoId, type === 'draft' ? 'Drafted' : 'Scheduled');
}

/** Which of these uploads still exist, for an unfinished post kept in the browser. */
export async function storedUploads(ids: string[]): Promise<string[]> {
  await requireWrite('contributor');
  const wanted = z.array(z.uuid()).max(2).parse(ids);
  return read(async tx => (await tx<{ id: string }[]>`select id from manual_uploads where id = any(${wanted}::uuid[])`).map(row => row.id));
}

const Edit = z.strictObject({
  platform: z.string().max(20).nullable(),
  text: z.string().trim().min(1, 'Write a caption first.').max(5000, 'Shorten the caption to 5,000 characters first.'),
  how: z.enum(['shorter', 'opening', 'spelling', 'custom']),
  ask: z.string().trim().max(300, 'Keep it to 300 characters.'),
  limit: z.int().positive(),
  disclosure: z.string().max(5000),
}).refine(e => e.how !== 'custom' || e.ask, 'Say what to change.') satisfies z.ZodType<Rewrite>;

/** Rewrites one caption with AI. Saves nothing but what it cost. */
export async function rewriteCaption(input: z.input<typeof Edit>): Promise<Rewritten> {
  try {
    await requireWrite('contributor');
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  const parsed = Edit.safeParse(input);
  return parsed.success ? rewrite(parsed.data) : { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the caption.' };
}
