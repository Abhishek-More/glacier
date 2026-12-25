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
      return post.state === 'DRAFT' || post.state === 'QUEUE' ? null : 'Only drafts and scheduled posts can be cancelled.';
    case 'retry':
      return post.state === 'ERROR' ? null : 'Only failed posts can be retried.';
    case 'restart':
      return post.state === 'ERROR' && post.started ? null : 'Only failed posts that began uploading can start over.';
  }
}
