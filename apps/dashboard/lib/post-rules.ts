import { platform } from './format';
import { captionLimit } from './hashtags';
import type { Post } from './posts';

export type Operation = 'publish' | 'schedule' | 'draft' | 'cancel' | 'retry' | 'restart';

// A new time must be at least this far ahead.
export const LEAD_MS = 2 * 60_000;

export const same = (a?: string, b?: string) => !!a && !!b && Date.parse(a) === Date.parse(b);

/** Why a post can't be changed this way right now, or null. */
export function postProblem(operation: Operation, post: Post, at: string | undefined) {
  if (post.state === 'PUBLISHING') return 'This post is being published and can no longer be changed.';
  switch (operation) {
    case 'draft':
      return post.state === 'QUEUE' ? null : 'Only scheduled posts can move to drafts.';
    case 'schedule':
      if (post.state === 'DRAFT') return !at && Date.parse(post.publishDate) < Date.now() ? 'This draft\u2019s time has passed. Pick a new time or publish it now.' : null;
      if (post.state === 'ERROR') return post.started ? 'This post may have reached the platform. Retry it, which checks first.' : at ? null : 'Pick a new time.';
      if (post.state !== 'QUEUE') return 'This post is already published.';
      return !at || same(at, post.publishDate) ? 'Pick a different time to reschedule.' : null;
    case 'publish':
      return post.state === 'DRAFT' ? null : 'Only drafts can be published now.';
    case 'cancel':
      return post.state === 'PUBLISHED' ? 'This post is already published. Delete it on the platform.' : null;
    case 'retry':
      return post.state === 'ERROR' ? null : 'Only failed posts can be retried.';
    case 'restart':
      return post.state === 'ERROR' && post.started ? null : 'Only failed posts that began uploading can start over.';
  }
}

/** Contributors only change drafts of their own, which wait for an editor. */
export const mayChange = (editor: boolean, post: Pick<Post, 'needsApproval' | 'mine'>) => editor || (post.needsApproval && post.mine);

/** Why a post can't be edited right now, or null. `words` is anything but its tags, which stay open once it's out. */
export function editProblem(post: Pick<Post, 'state' | 'started'>, words: boolean) {
  if (post.state === 'PUBLISHING') return 'This post is being published and can no longer be changed.';
  if (!words) return null;
  if (post.state === 'PUBLISHED') return 'This post is already published, so only its tags can change.';
  return post.started ? 'This post may have reached the platform, so only its tags can change.' : null;
}

// Compose's own limits: 5,000 for the caption, a blank line, then 1,000 for hashtags.
export const textLimit = (identifier: string) => Math.min(captionLimit(platform(identifier).key), 6002);

/** Why the platform wouldn't take this text, or null. `caption` includes the hashtags. */
export function textProblem(identifier: string, account: string, title: string, caption: string) {
  const { key, name } = platform(identifier);
  if (key === 'youtube' && !title) return `Add a YouTube title for ${account}.`;
  if (key !== 'instagram' && title.length > 100) return 'Keep titles to 100 characters.';
  const over = caption.length - textLimit(identifier);
  return over > 0 ? `Shorten the caption by ${over.toLocaleString('en-US')} character${over === 1 ? '' : 's'} for ${account} on ${name}.` : null;
}

/** The title for a post on `to` after an edit made on `from`. Instagram has none to give or take, so the post keeps its `own`. */
export const titleFor = (to: string, from: string, own: string, title: string) =>
  [to, from].some(identifier => platform(identifier).key === 'instagram') ? own : title;

/** What Publishing is narrowed to, by id. */
export type Filters = { tag?: string; brand?: string; channel?: string };
/** `brand` is the one the post's channel belongs to. */
export const matches = (post: { tags: { id: string }[]; channel: { id: string } }, f: Filters, brand: string | undefined) =>
  (!f.tag || post.tags.some(t => t.id === f.tag)) && (!f.channel || post.channel.id === f.channel) && (!f.brand || brand === f.brand);
