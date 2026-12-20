'use server';

import postgres from 'postgres';
import { z } from 'zod';
import { freshChannels, invalidatePostiz, postiz, PostizError } from '../../../lib/postiz';
import { requireWrite, wakeStudio, writeDb } from '../../../lib/studio';
import type { PublishInput } from './types';

type Result = { message: string; ok: boolean };
type Tx = postgres.TransactionSql;
type Delivery = { id: string; integration_id: string; state: 'pending' | 'confirmed' | 'unknown' | 'rejected' | 'cancelled'; post_id: string | null };
type VideoRow = {
  status: string; pipeline_niche_id: string | null; postiz_post_ids: string[]; submission_started_at: Date | null;
  postiz_media_id: string | null; preview_url: string | null; preview_requested_at: Date | null; preview_error: string | null;
  leased: boolean; niche_id: string; unresolved: boolean; manual: boolean;
};

const STANDARD_DISCLOSURE = 'I earn commissions from qualifying purchases. AI-generated voice.';
const Created = z.object({ postId: z.string().min(1), integration: z.string() });

// Strict objects: clients never send media URLs or provider settings; both are resolved here.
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
  })).min(1, 'Choose at least one channel.').max(20),
}) satisfies z.ZodType<PublishInput>;

// Mirrors the distributor's settings(); only YouTube visibility is chosen per post.
function settings(provider: string, title: string, visibility: string) {
  const ai = { __type: provider, made_with_ai: true };
  switch (provider) {
    case 'youtube':
      return { ...ai, title, type: visibility, selfDeclaredMadeForKids: 'no' };
    case 'facebook':
      return { ...ai, title, post_type: 'post' };
    case 'instagram':
    case 'instagram-standalone':
      return { ...ai, post_type: 'post' };
    // ponytail: TikTok stays deferred like the distributor's automated PLATFORMS.
    default:
      return null;
  }
}

const videoRow = (sql: Tx, id: string, lock: boolean) => sql<VideoRow[]>`
  select v.status, v.pipeline_niche_id, v.postiz_post_ids, v.submission_started_at, v.postiz_media_id, v.preview_url,
    v.preview_requested_at, v.preview_error, coalesce(v.distribution_lease_until > now(), false) as leased, t.niche_id,
    exists(select 1 from deliveries d where d.video_id = v.id and d.state in ('pending', 'unknown')) as unresolved,
    -- Last claimed by a dashboard request (the CLI uses its own lease tokens), and every recorded post is a confirmed delivery.
    exists(select 1 from deliveries d where d.video_id = v.id and d.request_id = v.distribution_lease)
      and v.postiz_post_ids <@ coalesce((select array_agg(d.post_id) from deliveries d
        where d.video_id = v.id and d.state = 'confirmed'), '{}') as manual
  from videos v join tips t on t.id = v.tip_id where v.id = ${id} ${lock ? sql`for update of v` : sql``}`;

// The distributor's vetted() gates for manual drafts, plus the brand. A video the dashboard already posted may go to
// more accounts (deliveries_video_account blocks repeats) once every earlier delivery is confirmed, cancelled or rejected.
function videoProblem(row: VideoRow | undefined, brandId: string | null) {
  if (!row) return 'This video no longer exists.';
  if (row.pipeline_niche_id) return 'This is an automated pipeline video; automation publishes it.';
  if (row.leased) return 'This video is being distributed by another process. Try again in a few minutes.';
  if (row.unresolved) return 'This video has unconfirmed posts. Check Postiz and reconcile them in Publishing first.';
  if (!row.manual) {
    if (row.postiz_post_ids.length) return 'This video already has Postiz posts from outside the dashboard. Manage them in Publishing.';
    if (row.submission_started_at) return 'This video has an unconfirmed submission. Check Postiz and reconcile it in Publishing first.';
    if (row.status !== 'rendered') return `This video is ${row.status}, not rendered.`;
  } else if (!['rendered', 'drafted', 'scheduled', 'published'].includes(row.status)) {
    return `This video is ${row.status}.`;
  }
  if (!row.postiz_media_id || !row.preview_url) {
    return row.preview_error ? `The preview upload failed: ${row.preview_error}`
      : row.preview_requested_at ? 'The preview is still uploading. Try again when it is ready.'
      : 'Upload the preview first.';
  }
  if (brandId && row.niche_id !== brandId) return 'This video belongs to another brand.';
  return null;
}

function summary(rows: Delivery[]): Result {
  const count = (state: Delivery['state']) => rows.filter(r => r.state === state).length;
  const [confirmed, unknown, pending, rejected, cancelled] = (['confirmed', 'unknown', 'pending', 'rejected', 'cancelled'] as const).map(count);
  const parts = [
    confirmed && `${confirmed} confirmed`, pending && `${pending} still submitting`,
    unknown && `${unknown} unconfirmed (check Postiz before posting again)`, rejected && `${rejected} rejected`,
    cancelled && `${cancelled} cancelled`,
  ].filter(Boolean);
  return { ok: confirmed === rows.length, message: `This request was already submitted: ${parts.join(', ')}. Nothing was posted again.` };
}

/** Ends the reservation transaction: a message for the user, or '' when another request got there first. */
class Abort extends Error {}

export async function publish(input: PublishInput): Promise<Result> {
  try {
    await requireWrite();
  } catch {
    return { ok: false, message: 'Unlock the dashboard to publish.' };
  }
  const parsed = Input.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? 'Check the post details.' };
  const { requestId, source, brandId, type } = parsed.data;
  const videoId = 'videoId' in source ? source.videoId : null;
  const uploadId = 'uploadId' in source ? source.uploadId : null;
  const sql = writeDb();

  // A replayed or concurrent request reports what happened instead of posting again; only a rejected one may retry.
  const replay = async () => {
    // An interrupted submission is never confirmed by itself: surface it as unconfirmed for manual reconciliation.
    await sql`update deliveries set state = 'unknown', error = 'Interrupted before Postiz confirmed it. Check Postiz before posting again.'
      where request_id = ${requestId} and state = 'pending' and created_at < now() - interval '10 minutes'`;
    return summary(await sql<Delivery[]>`select id, integration_id, state, post_id from deliveries where request_id = ${requestId}`);
  };
  let existing: Delivery[];
  try {
    existing = await sql<Delivery[]>`select id, integration_id, state, post_id from deliveries where request_id = ${requestId}`;
    if (existing.some(r => r.state === 'pending' || r.state === 'unknown')) return await replay();
  } catch (error) {
    console.error(error);
    return { ok: false, message: 'Could not read publishing records. Check the database migrations.' };
  }
  // The same request re-sends only destinations Postiz rejected before creating anything. Confirmed ones are done, and
  // a cancelled one needs a new request so a stale tab never revives it.
  const done = new Set(existing.filter(r => r.state === 'confirmed' || r.state === 'cancelled').map(r => r.integration_id));
  const destinations = parsed.data.destinations.filter(d => !done.has(d.id));
  if (!destinations.length) return replay().catch(() => ({ ok: false, message: 'This request was already submitted.' }));

  const now = Date.now();
  const at = type === 'now' ? new Date(now) : new Date(parsed.data.date);
  if (type === 'schedule' && (at.getTime() < now + 5 * 60_000 || at.getTime() > now + 365 * 86_400_000)) {
    return { ok: false, message: 'Schedule at least 5 minutes ahead and within a year.' };
  }

  let media: { id: string; path: string };
  let disclosure = STANDARD_DISCLOSURE;
  let mapped: Map<string, { niche_id: string; platform: string }>;
  try {
    if (videoId) {
      const [row] = await sql.begin('read only', tx => videoRow(tx, videoId, false));
      const problem = videoProblem(row, brandId);
      if (problem) return { ok: false, message: problem };
      media = { id: row.postiz_media_id!, path: row.preview_url! };
    } else {
      const [upload] = await sql<{ media_id: string; path: string }[]>`
        select media_id, path from manual_uploads where id = ${uploadId}`;
      if (!upload) return { ok: false, message: 'This upload is no longer available. Upload the video again.' };
      media = { id: upload.media_id, path: upload.path };
    }
    if (brandId) {
      const [brand] = await sql<{ disclosure: string }[]>`select disclosure from niches where id = ${brandId}`;
      if (!brand) return { ok: false, message: 'This brand no longer exists.' };
      disclosure = brand.disclosure.trim() || STANDARD_DISCLOSURE;
    }
    const rows = await sql<{ postiz_integration_id: string; niche_id: string; platform: string }[]>`
      select postiz_integration_id, niche_id, platform from channels where postiz_integration_id = any(${destinations.map(d => d.id)}::text[])`;
    mapped = new Map(rows.map(r => [r.postiz_integration_id, r]));
  } catch (error) {
    console.error(error);
    return { ok: false, message: 'Could not load the video, brand or channel records.' };
  }

  if (new Set(destinations.map(d => d.id)).size !== destinations.length) return { ok: false, message: 'Each channel can be chosen once.' };
  let live;
  try {
    live = await freshChannels();
  } catch (error) {
    console.error(error);
    return { ok: false, message: 'Could not reach Postiz to check the channels. Nothing was posted.' };
  }
  const posts = [];
  for (const d of destinations) {
    const channel = live.find(c => c.id === d.id);
    if (!channel || channel.disabled) return { ok: false, message: `${channel?.name ?? 'A channel'} is disconnected or disabled in Postiz.` };
    const route = mapped.get(d.id);
    // Unassigned accounts (no channels row) only go out with no brand, and branded ones only with their brand.
    if ((route?.niche_id ?? null) !== brandId) return { ok: false, message: `${channel.name} belongs to ${route ? 'another brand' : 'no brand'}.` };
    if (route && route.platform !== (channel.identifier === 'instagram-standalone' ? 'instagram' : channel.identifier)) {
      return { ok: false, message: `${channel.name} is ${channel.identifier} in Postiz but registered as ${route.platform}.` };
    }
    const providerSettings = settings(channel.identifier, d.title, d.visibility);
    if (!providerSettings) return { ok: false, message: `${channel.name} (${channel.identifier}) is not supported.` };
    if (channel.identifier === 'youtube' && !d.title) return { ok: false, message: `Add a YouTube title for ${channel.name}.` };
    const hashtags = d.hashtags.split(/[\s,]+/).filter(Boolean).map(t => t.startsWith('#') ? t : `#${t}`).join(' ');
    const content = [disclosure, d.caption, hashtags].filter(Boolean).join('\n\n');
    posts.push({ integration: { id: d.id }, value: [{ content, image: [media] }], settings: providerSettings });
  }

  // Reserve every destination, and claim the video like the distributor does, before anything reaches Postiz.
  let reserved: Delivery[];
  let previousStart: Date | null = null;
  try {
    reserved = await sql.begin(async tx => {
      if (videoId) {
        const [row] = await videoRow(tx, videoId, true);
        const problem = videoProblem(row, brandId) ?? (row.postiz_media_id !== media.id ? 'The preview changed. Reload and try again.' : null);
        if (problem) throw new Abort(problem);
        previousStart = row.submission_started_at;
        // The lease token stays after the lease ends: it marks the row as last claimed by this dashboard request.
        await tx`update videos set submission_started_at = coalesce(submission_started_at, now()), distribution_lease = ${requestId},
            distribution_lease_until = now() + interval '10 minutes', updated_at = now()
          where id = ${videoId}`;
      }
      const ids = destinations.map(d => d.id);
      const rows = await tx<Delivery[]>`
        insert into deliveries (request_id, integration_id, video_id, media_id, media_path, state)
        select ${requestId}, i, ${videoId}, ${media.id}, ${media.path}, 'pending' from unnest(${ids}::text[]) i
        on conflict (request_id, integration_id) do update set state = 'pending', error = null, video_id = excluded.video_id,
          media_id = excluded.media_id, media_path = excluded.media_path, created_at = now()
          where deliveries.state = 'rejected'
        returning id, integration_id, state, post_id`;
      if (rows.length !== ids.length) throw new Abort('');
      return ids.map(id => rows.find(r => r.integration_id === id)!);
    });
  } catch (error) {
    if (error instanceof Abort) {
      return error.message ? { ok: false, message: error.message }
        : replay().catch(() => ({ ok: false, message: 'This request is already being submitted. Check Publishing for its status.' }));
    }
    // deliveries_video_account: another request already holds this video on one of these channels.
    if (error instanceof postgres.PostgresError && error.code === '23505') {
      return { ok: false, message: 'This video is already queued on one of these channels.' };
    }
    console.error(error);
    return { ok: false, message: 'Could not reserve this request. Nothing was posted.' };
  }

  const reservedIds = reserved.map(r => r.id);
  let result: unknown;
  try {
    // Postiz assigns post ids (it ignores proposed ones on create), so new posts never carry value[].id.
    result = await postiz('posts', {
      method: 'POST',
      body: JSON.stringify({ type, date: at.toISOString(), shortLink: false, tags: [], posts }),
    });
  } catch (error) {
    invalidatePostiz();
    // Postiz validates every post before creating any, so a client error means nothing was created.
    if (error instanceof PostizError && error.status < 500 && error.status !== 408) {
      const message = error.message.replace(/^Postiz POST posts failed/, 'Postiz rejected the post');
      await Promise.all([
        sql`update deliveries set state = 'rejected', error = ${message} where id = any(${reservedIds}::uuid[]) and state = 'pending'`,
        videoId && sql`update videos set submission_started_at = ${previousStart}, distribution_lease_until = null, updated_at = now()
          where id = ${videoId} and distribution_lease = ${requestId}`,
      ]).catch(console.error);
      return { ok: false, message: `${message}. Nothing was posted; fix it and submit again.` };
    }
    console.error(error);
    const message = `Postiz did not confirm the ${type} request (${error instanceof Error ? error.message : 'no response'}). ` +
      'Some posts may exist: check Postiz ' +
      `before posting again. This request will not be resubmitted.`;
    await Promise.all([
      sql`update deliveries set state = 'unknown', error = ${message} where id = any(${reservedIds}::uuid[]) and state = 'pending'`,
      // submission_started_at stays set, so nothing re-posts this video until it is reconciled.
      videoId && sql`update videos set error = ${message}, distribution_lease_until = null, updated_at = now()
        where id = ${videoId} and distribution_lease = ${requestId}`,
    ]).catch(console.error);
    return { ok: false, message };
  }

  invalidatePostiz();
  const confirmed = new Map<string, string>();
  for (const item of Array.isArray(result) ? result : []) {
    const created = Created.safeParse(item);
    if (created.success) confirmed.set(created.data.integration, created.data.postId);
  }
  const missing = reserved.filter(r => !confirmed.has(r.integration_id));
  const missingError = missing.length
    ? `Postiz confirmed ${reserved.length - missing.length}/${reserved.length} posts; the rest may exist. Check Postiz before posting again.`
    : null;
  const postIds = reserved.flatMap(r => confirmed.get(r.integration_id) ?? []);
  const status = type === 'draft' ? 'drafted' : 'scheduled';
  const stage = type === 'draft' ? 'Drafted' : 'Scheduled';
  try {
    await sql.begin(async tx => {
      for (const r of reserved) {
        const postId = confirmed.get(r.integration_id);
        await (postId
          ? tx`update deliveries set state = 'confirmed', post_id = ${postId}, error = null where id = ${r.id} and state = 'pending'`
          : tx`update deliveries set state = 'unknown', error = ${missingError} where id = ${r.id} and state = 'pending'`);
      }
      if (!videoId) return;
      // With no confirmed post the row keeps its status and claim (submission_started_at), like the distributor.
      // A schedule outranks a draft; a published video stays published.
      const [kept] = await (postIds.length
        ? tx`update videos set postiz_post_ids = postiz_post_ids || ${postIds}::text[], error = ${missingError},
              status = case when status = 'rendered' or (status = 'drafted' and ${status} = 'scheduled') then ${status} else status end,
              stage = ${stage}, stages = stages || jsonb_build_array(jsonb_build_object('name', ${stage}::text, 'at', now())),
              distribution_lease_until = null, updated_at = now()
            where id = ${videoId} and distribution_lease = ${requestId} returning id`
        : tx`update videos set error = ${missingError}, distribution_lease_until = null, updated_at = now()
            where id = ${videoId} and distribution_lease = ${requestId} returning id`);
      if (!kept) throw new Error('lost the distribution lease');
    });
  } catch (error) {
    console.error(error);
    return {
      ok: false,
      message: `Postiz accepted the posts (${postIds.join(', ') || 'no ids returned'}) but the dashboard could not record them. ` +
        'Do not post again; reconcile this video in Publishing.',
    };
  }
  if (missingError) return { ok: false, message: missingError };
  const skipped = done.size ? ` ${done.size} earlier destination${done.size === 1 ? ' was' : 's were'} not sent again.` : '';
  return {
    ok: true,
    message: (type === 'draft' ? `Saved ${postIds.length} draft${postIds.length === 1 ? '' : 's'} in Postiz.`
      : type === 'now' ? `Publishing to ${postIds.length} channel${postIds.length === 1 ? '' : 's'} now.`
      : `Scheduled on ${postIds.length} channel${postIds.length === 1 ? '' : 's'} for ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC.`)
      + skipped,
  };
}

/** Asks the studio worker to upload a manual render's preview to Postiz. Returns '' on success. */
export async function requestPreview(videoId: string): Promise<string> {
  try {
    await requireWrite();
  } catch {
    return 'Unlock the dashboard to request a preview.';
  }
  if (!z.uuid().safeParse(videoId).success) return 'Choose a valid video.';
  const sql = writeDb();
  try {
    // NOTIFY is delivered on commit only, and RETURNING skips ineligible rows.
    const { count } = await sql`update videos set preview_requested_at = now(), preview_error = null
      where id = ${videoId} and pipeline_niche_id is null and status = 'rendered' and cardinality(postiz_post_ids) = 0
        and submission_started_at is null and (postiz_media_id is null or preview_url is null)
      returning pg_notify('glacier_studio', '')`;
    if (!count) {
      const [ready] = await sql`select 1 from videos where id = ${videoId} and postiz_media_id is not null and preview_url is not null`;
      return ready ? '' : 'Only unposted manual renders can get a preview.';
    }
  } catch (error) {
    console.error(error);
    return 'Could not request the preview. Check the dashboard database permissions and migrations.';
  }
  try {
    await wakeStudio();
  } catch {
    return 'Preview requested, but the local worker could not start. Run pnpm pipeline studio on the Mac mini.';
  }
  return '';
}
