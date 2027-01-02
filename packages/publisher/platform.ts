/** What a platform file needs to publish one post. */
export type Job = {
  /** The account's id on the platform. */
  account: string;
  /** Its handle there, or ''. */
  username: string;
  token: string;
  /** Meta's appsecret_proof for the token. Empty on YouTube and TikTok. */
  proof: string;
  title: string;
  caption: string;
  visibility: 'public' | 'unlisted' | 'private';
  /** Told to Instagram, YouTube and TikTok, which may label the post. */
  madeWithAi: boolean;
  /** What only one platform takes, as the dashboard's lib/post-options.ts checked it. A missing one isn't sent, so the platform decides. */
  options: {
    collaborators?: string[]; feed?: false; keywords?: string[]; notify?: false; kids?: true;
    /** Posts to TikTok directly. Without it, the video goes to the TikTok app as a draft. */
    tiktok?: { privacy: string; comments?: true; duet?: true; stitch?: true; promotes?: ('self' | 'partner')[] };
  };
  mediaUrl: string;
  /** The JPEG's public address, and its moment in the video when it is a frame of it. */
  cover: { url: string; ms: number | null } | null;
  /** The handle saved by an earlier run, or null when this post never started. */
  upload: Upload | null;
  startedAt: Date | null;
  /** Stores the handle. Throws if another run owns the post now, so call it before the step it protects. */
  save(upload: Upload): Promise<void>;
  /** Ends when this run is almost out of time. */
  signal: AbortSignal;
};
export type Upload = {
  id: string; size?: number; uploaded?: true;
  /** Where TikTok takes the video's bytes, for an hour. */
  url?: string;
  /** Instagram didn't say clearly whether it has the video, so it only gets a few minutes to finish it. */
  unsure?: true;
  /** Saved just before asking the platform to go live. From then on the post may be live. */
  asked?: true;
  /** The platform said yes to going live. */
  sent?: true;
};
/** Published, or null while the platform is still working on it. `note` is what a person still has to know or do. */
export type Release = { id: string | null; url: string | null; note?: string } | null;

/**
 * The platform refused, and trying the same thing again won't help. Once a post has been asked to go live, a refused request
 * says nothing about whether it did; only `failed`, the platform's own verdict on this upload, does.
 */
export class Refused extends Error {
  failed = false;
}
export const uploadFailed = (message: string) => Object.assign(new Refused(message), { failed: true });
/** The sign-in no longer works. */
export class SignedOut extends Error {}

/** One API call: 20 seconds, never past the end of the run. */
export const call = (url: string, init: RequestInit, signal: AbortSignal) =>
  fetch(url, { redirect: 'error', ...init, signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });

export async function mediaSize(url: string, signal: AbortSignal): Promise<number> {
  // Next.js strips Content-Length from our own /media route, so ask for one byte and read the total beside it.
  const response = await call(url, { headers: { Range: 'bytes=0-0' } }, signal);
  await response.body?.cancel();
  if (response.status === 404) throw new Refused('The video file is gone. Upload it again.');
  const size = Number(response.headers.get('content-range')?.split('/')[1]);
  if (response.status !== 206 || !size) throw new Error(`Could not read the video file (${response.status})`);
  return size;
}

/**
 * Sends the video from byte `from`, straight from storage to the platform without holding it in memory. Sending the bytes
 * ourselves also works when the platform couldn't reach our storage, such as a private install.
 */
export async function sendMedia(job: Job, target: string, init: RequestInit & { headers: Record<string, string> }, size: number, from: number) {
  const media = await fetch(job.mediaUrl, { headers: from ? { Range: `bytes=${from}-` } : {}, signal: job.signal });
  if (media.status !== (from ? 206 : 200) || !media.body) {
    await media.body?.cancel();
    throw new Error(`Could not read the video file (${media.status})`);
  }
  return fetch(target, {
    redirect: 'error', ...init, headers: { ...init.headers, 'Content-Length': String(size - from) },
    body: media.body, duplex: 'half', signal: job.signal,
  } as RequestInit);
}
