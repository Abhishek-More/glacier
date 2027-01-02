import { RateLimit } from '@glacier/accounts/jobs';
import { call, mediaSize, Refused, SignedOut, uploadFailed, type Job, type Release, type Upload } from './platform.ts';

const API = 'https://open.tiktokapis.com/v2/post/publish';
// TikTok takes 5 to 64 MB at a time, and up to 128 MB for the last. Small ones lose less when a run is cut off.
const CHUNK = 10_000_000;
const INBOX = 'It’s in your TikTok inbox. Open the notification in the TikTok app to edit and post it.';

// TikTok's error codes and the reasons it gives for failed videos, as what to do about them.
const WORDS: Record<string, string> = {
  privacy_level_option_mismatch: 'This TikTok account no longer allows what was chosen for who can see the post. Choose again, then retry.',
  reached_active_user_cap: 'Glacier reached TikTok’s daily limit for accounts that post. Try again tomorrow.',
  spam_risk_too_many_posts: 'This TikTok account reached its daily limit for posts from other apps. Try again tomorrow, or post it in the TikTok app.',
  spam_risk_user_banned_from_posting: 'TikTok doesn’t let this account post right now. Open the TikTok app to see why.',
  spam_risk_too_many_pending_share: 'Too many TikTok drafts are waiting in the TikTok app. Post or delete one there, then retry.',
  unaudited_client_can_only_post_to_private_accounts: 'TikTok hasn’t approved this app yet, so it only posts to private TikTok accounts. Make the account private in TikTok, or send this as a TikTok draft.',
  url_ownership_unverified: 'TikTok doesn’t know the address Glacier’s videos are on. Whoever runs Glacier has to verify the domain of TIKTOK_MEDIA_URL with TikTok, or remove that setting.',
  file_format_check_failed: 'TikTok can’t read this video’s format. Export it as an MP4 with H.264 video and upload it again.',
  duration_check_failed: 'This video is too long or too short for this TikTok account. Change its length and upload it again.',
  frame_rate_check_failed: 'TikTok doesn’t take this video’s frame rate. Export it with 23 to 60 frames a second and upload it again.',
  picture_size_check_failed: 'TikTok doesn’t take this video’s size. Export it with 360 to 4096 pixels on each side and upload it again.',
  internal: 'Something went wrong at TikTok, and the video didn’t go out. Try again.',
  video_pull_failed: 'TikTok couldn’t download the video, so it didn’t go out. Try again.',
  auth_removed: 'Glacier lost its access to this TikTok account before the video went out. Reconnect the channel, then retry.',
  spam_risk: 'TikTok turned this post down as risky. Post it in the TikTok app instead.',
  spam_risk_text: 'TikTok turned this caption down as risky or spam. Change the caption, then retry.',
};
const SIGNED_OUT: Record<string, string> = {
  access_token_invalid: 'TikTok no longer accepts this sign-in.',
  scope_not_authorized: 'Glacier isn’t allowed to post to this TikTok account.',
};

/** It may be live, and TikTok can't tell us. Trying again must not send it, so only a person who looked can start over. */
export class Unsure extends Error {}

/** One call to TikTok, and its answer's raw text. RateLimit, SignedOut and Refused are a clear no. Any other error says nothing about what TikTok did. */
async function ask<T>(token: string, path: string, body: object | null, signal: AbortSignal): Promise<{ data: T; text: string }> {
  const response = await call(`${API}/${path}/`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: body && JSON.stringify(body),
  }, signal);
  const text = await response.text();
  const answer = await new Response(text).json().catch(() => null) as { data?: T; error?: { code?: string; message?: string } } | null;
  const { code, message } = answer?.error ?? {};
  // Some refusals come with a 200, so the code decides.
  if (response.ok && code === 'ok' && answer?.data) return { data: answer.data, text };
  if (response.status === 429 || code === 'rate_limit_exceeded') throw new RateLimit(response.headers.get('retry-after'));
  if (response.status >= 500 || response.status === 408 || !code || code === 'ok' || code === 'internal_error') {
    throw new Error(`TikTok failed (${[response.status, code].filter(Boolean).join(' ')})`);
  }
  if (SIGNED_OUT[code]) throw new SignedOut(SIGNED_OUT[code]);
  throw new Refused(WORDS[code] ?? `TikTok refused this: ${message || code}`);
}

export type TikTokCreator = {
  nickname: string; username: string; picture: string;
  /** Which of PRIVACY this account has. */
  privacy: string[];
  /** Whether the account allows each at all. */
  comments: boolean; duet: boolean; stitch: boolean;
  /** The longest video it can post, in seconds. */
  seconds: number;
};

/** What the TikTok account allows right now. Throws SignedOut, RateLimit, Refused (its message is for people) or Error. */
export async function tiktokCreator(token: string, signal: AbortSignal): Promise<TikTokCreator> {
  const { data } = await ask<{
    creator_nickname: string; creator_username: string; creator_avatar_url: string; privacy_level_options: string[];
    comment_disabled: boolean; duet_disabled: boolean; stitch_disabled: boolean; max_video_post_duration_sec: number;
  }>(token, 'creator_info/query', null, signal);
  return {
    nickname: data.creator_nickname, username: data.creator_username, picture: data.creator_avatar_url, privacy: data.privacy_level_options,
    comments: !data.comment_disabled, duet: !data.duet_disabled, stitch: !data.stitch_disabled, seconds: data.max_video_post_duration_sec,
  };
}

/** The video's address on the domain verified with TikTok, or null when Glacier has to send it. */
function verified(url: string) {
  const { TIKTOK_MEDIA_URL: domain, CLOUDFLARE_BUCKET_URL: bucket } = process.env;
  if (!domain || !bucket) return null;
  const prefix = `${bucket.replace(/\/+$/, '')}/`;
  return url.startsWith(prefix) ? `${domain.replace(/\/+$/, '')}/${url.slice(prefix.length)}` : null;
}

/** How a video of this size is cut. The last chunk takes the rest, so it is the longest. */
const plan = (size: number) => size < 2 * CHUNK ? { chunk: size, count: 1 } : { chunk: CHUNK, count: Math.floor(size / CHUNK) };

const check = (job: Job, id: string) =>
  ask<{ status?: string; fail_reason?: string; uploaded_bytes?: number }>(job.token, 'status/fetch', { publish_id: id }, job.signal);

/** Sends bytes `first` to `last` straight from storage, without holding them in memory. */
async function sendChunk(job: Job, url: string, first: number, last: number, size: number) {
  const media = await fetch(job.mediaUrl, { headers: { Range: `bytes=${first}-${last}` }, signal: job.signal });
  if (media.status !== 206 || !media.body) {
    await media.body?.cancel();
    throw new Error(`Could not read the video file (${media.status})`);
  }
  return fetch(url, {
    method: 'PUT', redirect: 'error', body: media.body, duplex: 'half', signal: job.signal,
    headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(last - first + 1), 'Content-Range': `bytes ${first}-${last}/${size}` },
  } as RequestInit);
}

/** Sends what TikTok doesn't have yet, from the start of the chunk it stopped in. */
async function send(job: Job, upload: Upload, received: number): Promise<null> {
  const { id, url, size } = upload as Required<Upload>, { chunk, count } = plan(size);
  let { asked } = upload;
  for (let i = Math.min(Math.floor(received / chunk), count - 1); i < count; i++) {
    const final = i === count - 1;
    // The last byte makes the post.
    if (final && !asked) {
      await job.save({ id, size, url, asked: true });
      asked = true;
    }
    const response = await sendChunk(job, url, i * chunk, final ? size - 1 : (i + 1) * chunk - 1, size);
    await response.body?.cancel();
    if (response.ok) continue;
    if (response.status === 403 || response.status === 404) {
      // The address is only good for an hour. If TikTok never got the last byte, nothing went out and the next run starts afresh.
      const { data } = await check(job, id);
      if (data.status === 'PROCESSING_UPLOAD' && (!asked || (data.uploaded_bytes ?? size) < size)) await job.save({ id: '' });
    }
    throw new Error(`TikTok didn’t take the video (${response.status})`);
  }
  return null;
}

/**
 * Posts directly with the choices in options.tiktok, or leaves a draft in the TikTok app without them.
 *
 * When Glacier sends the video, only its last byte makes a post, and the id saved before the first byte tells how far it got. When
 * TikTok downloads it, asking is enough to post it and only the answer has the id. If that answer is lost, nobody can tell
 * whether it went out, so it is never asked for twice.
 */
export async function tiktok(job: Job): Promise<Release> {
  const { upload } = job, direct = job.options.tiktok;
  if (upload?.id) {
    const { data: { status, fail_reason, uploaded_bytes = 0 }, text } = await check(job, upload.id);
    if (status === 'FAILED') throw uploadFailed(WORDS[fail_reason ?? ''] ?? `TikTok couldn’t use this video: ${fail_reason || 'it didn’t say why'}`);
    if (status === 'SEND_TO_USER_INBOX' || (status === 'PUBLISH_COMPLETE' && !direct)) return { id: null, url: null, note: INBOX };
    if (status === 'PUBLISH_COMPLETE') {
      // Too large for JSON.parse, which would round it. Private posts have none, and neither do those TikTok is still reviewing.
      const id = /"publicaly_available_post_id"\s*:\s*\[\s*"?(\d+)/.exec(text)?.[1] ?? null;
      return { id, url: id && `https://www.tiktok.com/@${job.username}/video/${id}` };
    }
    if (status !== 'PROCESSING_UPLOAD' || !upload.url || uploaded_bytes >= upload.size!) return null;
    return send(job, upload, uploaded_bytes);
  }
  if (upload?.asked) throw new Unsure('TikTok didn’t answer, so this may be posted already. Look at the channel. If it isn’t there, press Start over.');

  const size = await mediaSize(job.mediaUrl, job.signal), address = verified(job.mediaUrl), { chunk, count } = plan(size);
  const init = async () => {
    const { data } = await ask<{ publish_id?: string; upload_url?: string }>(job.token, direct ? 'video/init' : 'inbox/video/init', {
      ...(direct && { post_info: {
        title: job.caption, privacy_level: direct.privacy, is_aigc: job.madeWithAi,
        disable_comment: !direct.comments, disable_duet: !direct.duet, disable_stitch: !direct.stitch,
        brand_organic_toggle: !!direct.promotes?.includes('self'), brand_content_toggle: !!direct.promotes?.includes('partner'),
        // TikTok takes no image of its own, only a moment of the video.
        ...(job.cover && job.cover.ms !== null && { video_cover_timestamp_ms: job.cover.ms }),
      } }),
      source_info: address ? { source: 'PULL_FROM_URL', video_url: address } : { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count },
    }, job.signal);
    if (!data.publish_id) throw new Error('TikTok did not return an id');
    return { id: data.publish_id, url: data.upload_url ?? '' };
  };

  if (!address) {
    const { id, url } = await init();
    const target = URL.canParse(url) ? new URL(url) : null;
    if (target?.protocol !== 'https:' || !/(^|\.)tiktokapis\.com$/.test(target.hostname)) throw new Error('TikTok did not return an upload address');
    const started = { id, size, url };
    await job.save(started);
    return send(job, started, 0);
  }
  if (!direct) {
    // If the answer is lost, the next run leaves a second draft, which posts nothing.
    await job.save({ id: (await init()).id });
    return null;
  }
  await job.save({ id: '', asked: true });
  let id: string;
  try {
    ({ id } = await init());
  } catch (error) {
    // A clear no means nothing was posted, so this can be tried again. After anything else the next run finds no id and stops.
    if (error instanceof Refused) throw uploadFailed(error.message);
    if (error instanceof RateLimit || error instanceof SignedOut) await job.save({ id: '' });
    throw error;
  }
  await job.save({ id, asked: true });
  return null;
}
