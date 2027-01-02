import { count, hasTitle, platform } from './format';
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
      if (post.state !== 'QUEUE') return sentDraft(post) ? 'This was already sent as a TikTok draft.' : 'This post is already published.';
      return !at || same(at, post.publishDate) ? 'Pick a different time to reschedule.' : null;
    case 'publish':
      return post.state === 'DRAFT' || post.state === 'QUEUE' ? null : 'Only drafts and scheduled posts can be published now.';
    case 'cancel':
      return sentDraft(post) ? 'This was already sent as a TikTok draft. Delete it in the TikTok app.'
        : post.state === 'PUBLISHED' ? 'This post is already published. Delete it on the platform.' : null;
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
  if (post.state === 'PUBLISHED') return 'This post was already sent, so only its tags can change.';
  return post.started ? 'This post may have reached the platform, so only its tags can change.' : null;
}

/** TikTok's names for who can see a post. Each account only has some of them. */
export const PRIVACY = ['PUBLIC_TO_EVERYONE', 'FOLLOWER_OF_CREATOR', 'MUTUAL_FOLLOW_FRIENDS', 'SELF_ONLY'] as const;
/** How a post goes out on TikTok. TikTok wants a person to choose all of this for each post, so nothing is filled in for them. */
export type TikTok = {
  privacy: (typeof PRIVACY)[number] | ''; comments?: true; duet?: true; stitch?: true;
  /** What it promotes: the brand's own business, or someone else's who pays for it. Left out when it promotes nothing. */
  promotes?: ('self' | 'partner')[];
};
/** Whether a post goes, or went, to the TikTok app as a draft, where a person still has to post it. */
export const tiktokDraft = ({ options, integration }: Pick<Post, 'options' | 'integration'>) => platform(integration.providerIdentifier).key === 'tiktok' && !options.tiktok;
/** Whether it is there already, which doesn't make it published. lib/data.ts has the same for queries, as isRelease. */
export const sentDraft = (post: Pick<Post, 'state' | 'options' | 'integration'>) => post.state === 'PUBLISHED' && tiktokDraft(post);
export const SENT_DRAFT = 'Sent as a TikTok draft';
/** Why TikTok wouldn't take these choices, or null. */
export function tiktokProblem({ privacy, promotes }: TikTok) {
  if (!privacy) return 'Choose who can see this on TikTok.';
  if (promotes && !promotes.length) return 'Say whether this promotes your brand, someone else’s, or both.';
  return promotes?.includes('partner') && privacy === 'SELF_ONLY' ? 'TikTok doesn’t take paid partnerships that only you can see.' : null;
}

/** What YouTube's API terms (9.1) want said, word for word, on every screen with a button that uploads there. */
export const youtubeNotice = (url: string) => `By clicking 'upload,' you certify that the content you are uploading complies with the YouTube Terms of Service (including the YouTube Community Guidelines) at ${url}. Please be sure not to violate others' copyright or privacy rights.`;

// Compose's own limits: 5,000 for the caption, a blank line, then 1,000 for hashtags.
export const textLimit = (identifier: string) => Math.min(captionLimit(platform(identifier).key), 6002);

/** Why the platform wouldn't take this text, or null. `caption` includes the hashtags. */
export function textProblem(identifier: string, account: string, title: string, caption: string) {
  const { key, name } = platform(identifier);
  if (key === 'youtube' && !title) return `Add a YouTube title for ${account}.`;
  if (hasTitle(key) && title.length > 100) return 'Keep titles to 100 characters.';
  const over = caption.length - textLimit(identifier);
  return over > 0 ? `Shorten the caption by ${count(over, 'character')} for ${account} on ${name}.` : null;
}
