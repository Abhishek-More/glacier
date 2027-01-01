import { RateLimit } from '@glacier/accounts/jobs';
import { call, mediaSize, Refused, sendMedia, SignedOut, uploadFailed, type Job, type Release } from './platform.ts';

const VERSION = 'v27.0';
const GRAPH = `https://graph.facebook.com/${VERSION}`;
const RUPLOAD = 'https://rupload.facebook.com';
// Meta's codes for "try again later": server errors, unknown, down, and the rate limits.
const LATER = [-1, 1, 2, 4, 17, 32, 341, 613, 80001, 80002, 80006];
const NOT_READY = 9007;
// Since fall 2026 Meta answers most videos over about 45 seconds that are sent to Instagram with this, a 400 it calls final. Some still
// finish, the others stay "in progress" until they expire: https://developers.facebook.com/community/threads/1720925156117123
const UNSURE = 'Request processing failed';
const UNSURE_MS = 10 * 60_000;

type GraphError = { message?: string; error_user_msg?: string; code?: number; is_transient?: boolean };

async function answer<T>(response: Response, what = 'video'): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { error?: GraphError; debug_info?: { message?: string; retriable?: boolean } }) | null;
  if (response.ok && body && !body.error) return body;
  const { code, is_transient, message, error_user_msg } = body?.error ?? {};
  if (response.status === 429) throw new RateLimit(response.headers.get('retry-after'));
  if (code === 190) throw new SignedOut('Meta no longer accepts this sign-in.');
  if (response.ok || response.status >= 500 || response.status === 408 || response.status === 429 || is_transient || body?.debug_info?.retriable
    || LATER.includes(code ?? 0)) throw new Error(`Meta failed (${[response.status, code].filter(Boolean).join(' ')})`);
  throw new Refused(`Meta refused the ${what}: ${error_user_msg || message || body?.debug_info?.message || response.status}`, { cause: code ?? body?.debug_info?.message });
}

function graph(job: Job) {
  const proof = { appsecret_proof: job.proof };
  const headers = { Authorization: `Bearer ${job.token}` };
  return {
    get: async <T>(path: string, params: Record<string, string>) =>
      answer<T>(await call(`${GRAPH}/${path}?${new URLSearchParams({ ...params, ...proof })}`, { headers }, job.signal)),
    post: async <T>(path: string, params: Record<string, string>) =>
      answer<T>(await call(`${GRAPH}/${path}`, { method: 'POST', headers, body: new URLSearchParams({ ...params, ...proof }) }, job.signal)),
  };
}

const send = async (job: Job, path: string, size: number, from: number) => answer(await sendMedia(job, `${RUPLOAD}/${path}`, {
  method: 'POST', headers: { Authorization: `OAuth ${job.token}`, offset: String(from), file_size: String(size), 'Content-Type': 'application/octet-stream' },
}, size, from));

type Phase = { status?: string; bytes_transfered?: number; publish_status?: string; error?: { message?: string }; errors?: { message?: string }[] };
type ReelStatus = { status?: { video_status?: string; uploading_phase?: Phase; processing_phase?: Phase; publishing_phase?: Phase } };
// Meta's docs use both spellings.
const complete = (phase?: Phase) => phase?.status === 'complete' || phase?.status === 'completed';

/**
 * Facebook Reels. Meta gives the reel its id before the upload, and publishing the same id twice is still one reel, so every
 * retry carries on with the saved id.
 */
export async function facebook(job: Job): Promise<Release> {
  const { get, post } = graph(job);
  // ponytail: anything not public is a draft on the Page. Glacier only offers visibility for YouTube.
  const live = job.visibility === 'public';
  let { upload } = job;
  if (!upload) {
    const size = await mediaSize(job.mediaUrl, job.signal);
    const { video_id: id } = await post<{ video_id?: string }>(`${job.account}/video_reels`, { upload_phase: 'start' });
    if (!id) throw new Error('Meta did not return a video id');
    upload = { id: String(id), size };
    await job.save(upload);
  }
  const { id, size } = upload;
  const { status = {} } = await get<ReelStatus>(id, { fields: 'status' });
  const { uploading_phase: uploading, processing_phase: processing, publishing_phase: publishing } = status;
  const done = { id, url: `https://www.facebook.com/reel/${id}` };
  if (publishing?.publish_status === 'published' || (upload.asked && !live && publishing?.publish_status === 'draft')) return done;
  // Meta can report the reason on a phase while the video as a whole still says "processing".
  if (['error', 'expired', 'upload_failed'].includes(status.video_status ?? '') || [processing, publishing].some(phase => phase?.error || phase?.status === 'error')) {
    const why = [processing, publishing, uploading].flatMap(phase => phase?.error?.message ?? phase?.errors?.[0]?.message ?? [])[0];
    throw uploadFailed(`Facebook couldn’t use this video: ${why ?? status.video_status}`);
  }
  if (upload.asked && complete(publishing)) return done;
  if (upload.sent || (upload.asked && publishing?.status === 'in_progress')) return null;
  if (!complete(uploading)) await send(job, `video-upload/${VERSION}/${id}`, size!, uploading?.bytes_transfered ?? 0);
  if (!upload.asked) await job.save({ ...upload, asked: true });
  await post(`${job.account}/video_reels`, {
    upload_phase: 'finish', video_id: id, video_state: live ? 'PUBLISHED' : 'DRAFT', description: job.caption, ...(job.title && { title: job.title }),
  });
  await job.save({ ...upload, asked: true, sent: true });
  return null;
}

/** Sets the cover of a live reel. */
export async function facebookCover(job: Job, id: string, image: Blob) {
  const form = new FormData();
  for (const [name, value] of Object.entries({ is_preferred: 'true', appsecret_proof: job.proof })) form.set(name, value);
  form.set('source', image, 'cover.jpg');
  await answer(await call(`${GRAPH}/${id}/thumbnails`, { method: 'POST', headers: { Authorization: `Bearer ${job.token}` }, body: form }, job.signal), 'cover');
}

/**
 * Instagram Reels. A container can be published once, and says so afterwards. It is only reused once the upload finished;
 * before that nothing could have gone live, so an interrupted upload starts a new container.
 *
 * Instagram downloads the video itself when it can, because it rarely accepts one over a minute that is sent to it. Files this app
 * serves itself are read over http, and Meta may not reach those, so they are sent.
 */
export async function instagram(job: Job): Promise<Release> {
  const { get, post } = graph(job);
  const create = async (source: Record<string, string>) => {
    const { collaborators, feed } = job.options;
    const { id } = await post<{ id?: string }>(`${job.account}/media`, {
      media_type: 'REELS', ...source, caption: job.caption, is_ai_generated: String(job.madeWithAi),
      // The moment needs no download, so it also works when Meta can't reach our storage.
      ...(job.cover && (job.cover.ms === null ? { cover_url: job.cover.url } : { thumb_offset: String(job.cover.ms) })),
      ...(collaborators?.length && { collaborators: JSON.stringify(collaborators) }),
      ...(feed === false && { share_to_feed: 'false' }),
    });
    if (!id) throw new Error('Meta did not return a container id');
    return id;
  };
  if (!job.upload?.uploaded) {
    const size = await mediaSize(job.mediaUrl, job.signal);
    if (job.mediaUrl.startsWith('https://')) {
      await job.save({ id: await create({ video_url: job.mediaUrl }), size, uploaded: true });
      return null;
    }
    const id = await create({ upload_type: 'resumable' });
    await job.save({ id, size });
    let unsure = false;
    try {
      await send(job, `ig-api-upload/${VERSION}/${id}`, size, 0);
    } catch (error) {
      if (!(error instanceof Refused) || error.cause !== UNSURE) throw error;
      unsure = true;
    }
    await job.save({ id, size, uploaded: true, ...(unsure && { unsure }) });
    return null;
  }

  const { upload } = job;
  const container = upload.id;
  const state = async () => get<{ status_code?: string; status?: string }>(container, { fields: 'status_code,status' });
  const { status_code, status } = await state();
  const unnamed = { id: null, url: null };
  // Known to be live, so not finding which post it is must not fail it.
  if (status_code === 'PUBLISHED') return await find().catch(() => null) ?? unnamed;
  if (status_code === 'ERROR' || status_code === 'EXPIRED') {
    // Containers of live posts don't always say PUBLISHED.
    const post = upload.asked ? await find() : null;
    if (post) return post;
    throw uploadFailed(`Instagram couldn’t use this video: ${status || status_code}`);
  }
  if (status_code !== 'FINISHED') {
    if (!upload.unsure || upload.asked || Date.now() - (job.startedAt?.getTime() ?? 0) < UNSURE_MS) return null;
    throw uploadFailed('Instagram couldn’t use this video: it never finished processing. This often happens with videos over a minute. Try again, or post it from the Instagram app.');
  }

  if (!upload.asked) await job.save({ ...upload, asked: true });
  let media: string;
  try {
    ({ id: media } = await post<{ id: string }>(`${job.account}/media_publish`, { creation_id: container }));
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    // A container that is already live refuses a second publish.
    if ((await state()).status_code === 'PUBLISHED') return await find().catch(() => null) ?? unnamed;
    const post = upload.asked ? await find() : null;
    if (post) return post;
    if (error.cause === NOT_READY) return null;
    throw error;
  }
  // It is live now: a failed lookup must not look like a failed post.
  const link = await get<{ permalink?: string }>(media, { fields: 'permalink' }).catch(() => null);
  return { id: media, url: link?.permalink ?? null };

  /** The live post of a container whose publish answer got lost. The container doesn't name it, so match the caption. */
  async function find(): Promise<Release> {
    const { data = [] } = await get<{ data?: { id: string; caption?: string; permalink?: string; timestamp: string }[] }>(
      `${job.account}/media`, { fields: 'id,caption,permalink,timestamp', limit: '25' });
    const since = job.startedAt?.getTime() ?? 0;
    const match = data.find(m => (m.caption ?? '').trim() === job.caption.trim() && Date.parse(m.timestamp) >= since - 60_000);
    return match ? { id: match.id, url: match.permalink ?? null } : null;
  }
}
