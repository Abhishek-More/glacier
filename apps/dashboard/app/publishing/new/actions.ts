'use server';

import { workspaceId } from '@glacier/accounts';
import type postgres from 'postgres';
import { z } from 'zod';
import { currentLinks } from '../../../lib/channel-mapping';
import { platform, ZONE } from '../../../lib/format';
import { currentChannels } from '../../../lib/posts';
import { expireDue, syncVideo } from '../../../lib/queue';
import { requireWrite, wakeStudio, writeDb } from '../../../lib/studio';
import { MAX_CHANNELS, type PublishInput } from './types';

export type Result = { message: string; ok: boolean };
type VideoRow = {
  status: string; pipeline_niche_id: string | null; preview_url: string | null; preview_requested_at: Date | null;
  preview_error: string | null; leased: boolean; niche_id: string;
};

const PLATFORMS = ['youtube', 'facebook', 'instagram'];

// Strict objects: clients never send media URLs; they are looked up here.
const Input = z.strictObject({
  requestId: z.uuid(),
  source: z.union([z.strictObject({ videoId: z.uuid() }), z.strictObject({ uploadId: z.uuid() })]),
  brandId: z.uuid().nullable(),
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
  if (row.pipeline_niche_id) return 'This is an automated pipeline video; automation publishes it.';
  if (row.leased) return 'This video is being distributed by another process. Try again in a few minutes.';
  if (!['rendered', 'drafted', 'scheduled', 'published'].includes(row.status)) return `This video is ${row.status}, not rendered.`;
  if (!row.preview_url) {
    return row.preview_error ? `The preview upload failed: ${row.preview_error}`
      : row.preview_requested_at ? 'The preview is still uploading. Try again when it is ready.'
      : 'Upload the preview first.';
  }
  if (brandId && row.niche_id !== brandId) return 'This video belongs to another brand.';
  return null;
}

/** Rolls the transaction back with a message for the user. */
class Refuse extends Error {}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/** Adds one post per channel to the queue, all or none. Sending the same request again adds nothing. */
export async function publish(input: PublishInput): Promise<Result> {
  try {
    await requireWrite();
  } catch (error) {
    return { ok: false, message: (error as Error).message };
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the post details.' };
  const { requestId, source, brandId, type, destinations } = parsed.data;
  if (new Set(destinations.map(d => d.id)).size !== destinations.length) return { ok: false, message: 'Each channel can be chosen once.' };
  const now = Date.now();
  const at = type === 'now' ? new Date(now) : new Date(parsed.data.date);
  if (type === 'schedule' && (at.getTime() < now + 5 * 60_000 || at.getTime() > now + 365 * 86_400_000)) {
    return { ok: false, message: 'Schedule at least 5 minutes ahead and within a year.' };
  }

  try {
    await writeDb().begin(async tx => add(tx, { requestId, source, brandId, type, destinations }, at));
  } catch (error) {
    if (error instanceof Refuse) return { ok: false, message: error.message };
    console.error(error);
    return { ok: false, message: 'Could not save these posts, so nothing was added. Try again.' };
  }
  expireDue();
  const channels = count(destinations.length, 'channel');
  return {
    ok: true,
    message: type === 'draft' ? `Saved ${count(destinations.length, 'draft')}.`
      : type === 'now' ? `Publishing to ${channels} within a minute or two.`
      : `Scheduled on ${channels} for ${at.toLocaleString('en-US', { timeZone: ZONE, dateStyle: 'medium', timeStyle: 'short' })} New York time.`,
  };
}

async function add(tx: postgres.TransactionSql, { requestId, source, brandId, type, destinations }: Omit<PublishInput, 'date'>, at: Date) {
  let media: string;
  const videoId = 'videoId' in source ? source.videoId : null;
  if ('videoId' in source) {
    const [row] = await tx<VideoRow[]>`select v.status, v.pipeline_niche_id, v.preview_url, v.preview_requested_at, v.preview_error,
        coalesce(v.distribution_lease_until > now(), false) as leased, t.niche_id
      from videos v join tips t on t.id = v.tip_id where v.id = ${source.videoId} for update of v`;
    const problem = videoProblem(row, brandId);
    if (problem) throw new Refuse(problem);
    media = row.preview_url!;
  } else {
    const [upload] = await tx<{ path: string }[]>`select path from manual_uploads where id = ${source.uploadId}`;
    if (!upload) throw new Refuse('This upload is no longer available. Upload the video again.');
    media = upload.path;
  }

  const channels = await currentChannels(tx);
  const links = await currentLinks(tx, channels);
  const workspace_id = await workspaceId(tx);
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
      workspace_id, account_id: d.id, video_id: videoId, request_id: requestId, state: type === 'draft' ? 'draft' : 'queued', publish_at: at,
      title: d.title, caption: [d.caption, hashtags].filter(Boolean).join('\n\n'), visibility: key === 'youtube' ? d.visibility : 'public', media_url: media,
    };
  });
  // Waits for a copy of this request that is still saving, then skips what it added.
  const added = await tx<{ account_id: string }[]>`insert into posts ${tx(rows)} on conflict do nothing returning account_id`;
  if (added.length !== rows.length) {
    const [sent] = await tx`select 1 from posts where request_id = ${requestId} and account_id in ${tx(rows.map(r => r.account_id))} limit 1`;
    if (sent && !added.length) throw new Refuse('This was already saved. Check Publishing.');
    const taken = rows.filter(r => !added.some(a => a.account_id === r.account_id)).map(r => channels.find(c => c.id === r.account_id)!.name);
    throw new Refuse(`This video already has a post on ${taken.join(', ')}. Nothing was added.`);
  }
  if (videoId) await syncVideo(tx, videoId, type === 'draft' ? 'Drafted' : 'Scheduled');
}

/** Asks the studio worker to upload a manual render's preview. Returns '' on success. */
export async function requestPreview(videoId: string): Promise<string> {
  try {
    await requireWrite();
  } catch (error) {
    return (error as Error).message;
  }
  if (!z.uuid().safeParse(videoId).success) return 'Choose a valid video.';
  const sql = writeDb();
  try {
    // NOTIFY is delivered on commit only, and RETURNING skips ineligible rows.
    const { count } = await sql`update videos set preview_requested_at = now(), preview_error = null
      where id = ${videoId} and pipeline_niche_id is null and status = 'rendered' and cardinality(postiz_post_ids) = 0
        and submission_started_at is null and preview_url is null
      returning pg_notify('glacier_studio', '')`;
    if (!count) {
      const [ready] = await sql`select 1 from videos where id = ${videoId} and preview_url is not null`;
      return ready ? '' : 'Only unposted manual renders can get a preview.';
    }
  } catch (error) {
    console.error(error);
    return 'Could not request the preview. Check the dashboard database permissions and migrations.';
  }
  try {
    await wakeStudio();
  } catch {
    return 'Preview requested, but the local worker could not start. Run pnpm pipeline studio.';
  }
  return '';
}
