import { RateLimit } from '@glacier/accounts/jobs';
import { call, mediaSize, Refused, sendMedia, SignedOut, type Job, type Release } from './platform.ts';

const INSERT = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const THUMBNAIL = 'https://www.googleapis.com/upload/youtube/v3/thumbnails/set?uploadType=media&videoId=';
const LIMITS = ['quotaExceeded', 'uploadLimitExceeded', 'dailyLimitExceeded'];
const DAY = 86_400_000;
// An upload address answers 308 for "not finished". It is no redirect, but fetch would treat it as one.
const redirect = 'manual';

/** Throws the right kind of error for a refusal; anything that may pass on its own stays a plain Error. */
async function refuse(response: Response): Promise<never> {
  const body = await response.json().catch(() => null) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  if (response.status === 429) throw new RateLimit(response.headers.get('retry-after'));
  if (response.status === 401) throw new SignedOut('YouTube no longer accepts this sign-in.');
  if (LIMITS.includes(reason)) throw new Refused('YouTube’s daily upload limit is reached. Try again tomorrow.');
  if (response.status >= 500 || response.status === 408 || response.status === 429 || reason === 'rateLimitExceeded') throw new Error(`YouTube failed (${response.status})`);
  throw new Refused(`YouTube refused the video: ${(body?.error?.message ?? reason) || response.status}`);
}

/** Sets the cover of an uploaded video. */
export async function youtubeCover(job: Job, id: string, image: Blob) {
  const response = await call(THUMBNAIL + encodeURIComponent(id), {
    method: 'POST', headers: { Authorization: `Bearer ${job.token}`, 'Content-Type': 'image/jpeg' }, body: image,
  }, job.signal);
  if (response.ok) return response.body?.cancel();
  const body = await response.json().catch(() => null) as { error?: { message?: string; errors?: { reason?: string }[] } } | null;
  if (response.status === 403 && body?.error?.errors?.[0]?.reason === 'forbidden') {
    throw new Error('YouTube only takes covers from accounts with a verified phone number. Verify yours at youtube.com/verify');
  }
  throw new Error(`YouTube refused it: ${body?.error?.message ?? response.status}`);
}

async function released(response: Response): Promise<Release> {
  const { id } = await response.json() as { id?: string };
  if (!id) throw new Error('YouTube finished the upload without a video id');
  return { id, url: `https://www.youtube.com/watch?v=${id}` };
}

/**
 * The upload address is saved before any byte is sent, and only the last byte makes a video. Asking that address how far
 * it got returns the finished video if there is one, so a retry never makes a second.
 */
export async function youtube(job: Job): Promise<Release> {
  const auth = { Authorization: `Bearer ${job.token}` };
  let { upload } = job, from = 0;
  if (upload) {
    const status = await call(upload.id, { method: 'PUT', redirect, headers: { ...auth, 'Content-Range': `bytes */${upload.size}` } }, job.signal);
    if (status.ok) return released(status);
    if (status.status === 404 || status.status === 410) {
      // YouTube forgets addresses after about a week. A fresh one that is gone never got the whole video.
      if (Date.now() - (job.startedAt?.getTime() ?? 0) > DAY) throw new Error('YouTube no longer knows this upload. Check the channel before retrying.');
      upload = null;
    } else if (status.status === 308) {
      const range = /-(\d+)$/.exec(status.headers.get('range') ?? '');
      from = range ? Number(range[1]) + 1 : 0;
    } else if (status.status === 403) {
      // About the account or its limits, not this upload, which may have finished.
      throw new Error('YouTube wouldn’t say how far this upload got (403)');
    } else await refuse(status);
  }
  if (!upload) {
    const size = await mediaSize(job.mediaUrl, job.signal);
    const { keywords, notify, kids } = job.options;
    // YouTube rejects angle brackets in all of these.
    const text = (value: string) => value.replace(/[<>]/g, '');
    const started = await call(notify === false ? `${INSERT}&notifySubscribers=false` : INSERT, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Length': String(size), 'X-Upload-Content-Type': 'video/mp4' },
      body: JSON.stringify({
        snippet: { title: text(job.title), description: text(job.caption), ...(keywords?.length && { tags: keywords.map(text) }) },
        status: { privacyStatus: job.visibility, selfDeclaredMadeForKids: !!kids, ...(job.madeWithAi && { containsSyntheticMedia: true }) },
      }),
    }, job.signal);
    if (!started.ok) await refuse(started);
    const address = started.headers.get('location');
    if (!address || !/(^|\.)googleapis\.com$/.test(new URL(address).hostname)) throw new Error('YouTube did not return an upload address');
    upload = { id: address, size };
    await job.save(upload);
  }
  const { id: address, size } = upload;
  const sent = await sendMedia(job, address, {
    method: 'PUT', redirect, headers: { ...auth, 'Content-Type': 'video/mp4', ...(from && { 'Content-Range': `bytes ${from}-${size! - 1}/${size}` }) },
  }, size!, from);
  if (sent.ok) return released(sent);
  if (sent.status === 308) throw new Error('YouTube received only part of the video');
  return refuse(sent);
}
