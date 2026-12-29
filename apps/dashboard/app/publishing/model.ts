import type { Tone } from '../../components/bits';
import type { Extras } from '../../components/post-options';
import type { Post } from '../../lib/posts';
import type { Tag } from '../../lib/tags';

export type View = 'week' | 'day' | 'drafts' | 'failed';

/** One post of a video, on one channel, as the calendar needs it. */
export type PostBrief = Pick<Post, 'id' | 'version' | 'state' | 'started' | 'error'> & {
  date: string;
  channel: { id: string; name: string; handle: string; identifier: string };
};
/** The rest of it, loaded when its video is opened: a busy week has megabytes of captions. */
export type PostDetails = Omit<PostBrief, 'channel'> & Pick<Post, 'title' | 'cover' | 'needsApproval' | 'author' | 'mine' | 'firstComment'> & Extras & {
  status: readonly [string, Tone];
  caption: string;
  url: string | null;
  views: number | null;
  tags: Tag[];
};
export type PostItem = PostBrief & PostDetails;

/** What a card says about all of a video's posts at once: whatever most needs a person, then whatever is still to come. */
export type VideoState = 'failed' | 'approval' | 'publishing' | 'scheduled' | 'draft' | 'live';
export const VIDEO_STATE: Record<VideoState, readonly [string, Tone]> = {
  failed: ['Failed', 'danger'], approval: ['Needs approval', 'warning'], publishing: ['Publishing', 'accent'],
  scheduled: ['Scheduled', 'accent'], draft: ['Draft', 'neutral'], live: ['Published', 'success'],
};

/** A video on one day, with its post on each channel. */
export type VideoItem = {
  key: string;
  brandId: string;
  /** Its day on the workspace's clock, YYYY-MM-DD. */
  day: string;
  /** When its first post goes out. */
  at: number;
  title: string;
  /** The video file, until it is deleted. */
  file: string | null;
  /** A still, when there is one already. */
  still: string | null;
  /** The library video it came from. */
  library: string | null;
  state: VideoState;
  views: number | null;
  posts: PostBrief[];
};

/** Stands in for the brand of channels that have none. */
export const NO_BRAND = 'none';
export type BrandItem = { id: string; name: string; color: string; disclosure: string; channels: { identifier: string; handle: string }[] };

export function videoState(posts: Pick<Post, 'state' | 'needsApproval'>[]): VideoState {
  const some = (state: Post['state']) => posts.some(p => p.state === state);
  if (some('ERROR')) return 'failed';
  if (posts.some(p => p.needsApproval)) return 'approval';
  if (some('PUBLISHING')) return 'publishing';
  if (some('QUEUE')) return 'scheduled';
  return some('DRAFT') ? 'draft' : 'live';
}

/** 'YYYY-MM-DD' some days later. Counts calendar dates, because a week can cross a daylight saving change. */
export const shift = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);
export const monday = (day: string) => shift(day, -((new Date(day).getUTCDay() + 6) % 7));

/** A calendar date in words. */
export const dayLabel = (day: string, options: Intl.DateTimeFormatOptions) => new Date(day).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
const short: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
export const weekLabel = (first: string) => {
  const last = shift(first, 6);
  return `${dayLabel(first, short)} – ${dayLabel(last, first.slice(0, 7) === last.slice(0, 7) ? { day: 'numeric' } : short)}`;
};

export const count = (n: number, noun: string) => `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : 's'}`;
