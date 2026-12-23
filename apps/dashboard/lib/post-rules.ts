import type { Post } from './postiz';

export type Operation = 'publish' | 'schedule' | 'draft' | 'cancel' | 'retry';

// A queued post this close to its time may already be publishing; a new time must be at least this far ahead.
export const LEAD_MS = 2 * 60_000;

export const same = (a?: string, b?: string) => !!a && !!b && Date.parse(a) === Date.parse(b);

/** Changes that send the whole post to Postiz again, rather than only its status. */
export const rewrites = (operation: Operation, post: Post, at?: string) =>
  operation === 'publish' || operation === 'retry' || (operation === 'schedule' && !!at && !same(at, post.publishDate));

/** Why a post can't be changed this way right now, or null. */
export function postProblem(operation: Operation, post: Post, at: string | undefined) {
  const soon = Date.parse(post.publishDate) < Date.now() + LEAD_MS ? 'This post is about to publish and can no longer be changed.' : null;
  switch (operation) {
    case 'draft':
      return post.state !== 'QUEUE' ? 'Only scheduled posts can move to drafts.' : soon;
    case 'schedule':
      if (post.state === 'DRAFT') return !at && soon ? 'This draft\u2019s time has passed. Pick a new time or publish it now.' : null;
      if (post.state !== 'QUEUE') return 'Only drafts and scheduled posts can be scheduled.';
      return soon ?? (!at || same(at, post.publishDate) ? 'Pick a different time to reschedule.' : null);
    case 'publish':
      return post.state === 'DRAFT' ? null : 'Only drafts can be published now.';
    case 'cancel':
      return post.state === 'DRAFT' ? null : post.state === 'QUEUE' ? soon : 'Only drafts and scheduled posts can be cancelled.';
    case 'retry':
      if (post.state !== 'ERROR') return 'Only failed posts can be retried.';
      return post.releaseURL || post.releaseId
        ? 'This post reached the platform already, so a retry could post it twice. Check it on the platform.' : null;
  }
}
