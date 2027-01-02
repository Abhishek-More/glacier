import type { NextRequest } from 'next/server';
import { videoCounters } from '../../../lib/native-analytics';
import { sentDraft } from '../../../lib/post-rules';
import { postsById, postStatus, released } from '../../../lib/posts';
import { postTags } from '../../../lib/tags';
import type { PostDetails } from '../model';

/** ?id= once for each post of a video. Reads through read(), so it only finds posts of the workspace that asks. */
export async function GET(request: NextRequest) {
  const ids = request.nextUrl.searchParams.getAll('id');
  // Postgres refuses text with a null character.
  if (!ids.length || ids.length > 100 || ids.some(id => id.includes('\0'))) return Response.json({ error: 'Ask for 1 to 100 posts.' }, { status: 400 });
  const [posts, tags] = await Promise.all([postsById(ids), postTags(ids)]);
  const counters = await videoCounters(posts.filter(released));
  return Response.json(posts.map((p): PostDetails => ({
    id: p.id, version: p.version, state: p.state, started: p.started, error: p.error, date: p.publishDate, title: p.title, visibility: p.visibility,
    madeWithAi: p.madeWithAi, options: p.options, firstComment: p.firstComment, cover: p.cover, needsApproval: p.needsApproval, author: p.author, mine: p.mine,
    ...(sentDraft(p) && { sentDraft: true }), status: postStatus(p), caption: p.content, url: p.releaseURL, views: counters.get(p.id)?.views ?? null, tags: tags.get(p.id) ?? [],
  })), { headers: { 'Cache-Control': 'private, no-store' } });
}
