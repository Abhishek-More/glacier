import { retrySeconds } from '@glacier/accounts/jobs';
// Native comment APIs for YouTube, Facebook Pages and Instagram (via its linked Page).
// Ids are strings, dates ISO strings. Tokens never reach URLs, logs or error messages.
const GRAPH = 'https://graph.facebook.com/v27.0';
const YOUTUBE = 'https://youtube.googleapis.com/youtube/v3';
const TIMEOUT = 20_000;
const MONTH = 30 * 86_400_000;
const META_ID = /^\d{1,32}(_\d{1,32})?$/;
const VIDEO_ID = /^[\w-]{11}$/;
const THREAD_ID = /^[\w-]{1,100}$/;
const REPLY_ID = /^[\w-]{1,100}\.[\w-]{1,100}$/;

const iso = value => {
  const date = new Date(value ?? NaN);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

function viewer(id, postId, authorId, text, at) {
  const publishedAt = iso(at);
  if (typeof text !== 'string' || !text.trim() || !publishedAt) return null;
  return { id: String(id), postId: String(postId), authorId: authorId == null ? null : String(authorId), text, publishedAt };
}

function rejected(message) {
  const error = new Error(message);
  error.rejected = true;
  return error;
}

function checkSend(text, valid) {
  if (!valid) throw rejected('Invalid comment target');
  if (typeof text !== 'string' || !text.trim() || text.length > 500) throw rejected('Comment text must be 1-500 characters');
}

const replyId = id => {
  // ponytail: a 2xx without an id may still have posted, so it stays ambiguous (not rejected).
  if (typeof id !== 'string' || !id) throw new Error('Comment response had no id');
  return id;
};

// .rejected marks a definitive 4xx refusal: nothing was created. Timeouts, network errors, 5xx,
// 408 and errors Meta flags transient (or codes 1/2) stay ambiguous.
async function request(label, url, init = {}) {
  let response;
  try {
    response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT) });
  } catch (cause) {
    throw new Error(`${label} failed (${cause?.name === 'TimeoutError' ? 'timeout' : 'network'})`, { cause });
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body && !body.error) return body;

  const detail = body?.error;
  const code = typeof detail === 'string' ? detail : detail?.errors?.[0]?.reason ?? detail?.code;
  const subcode = detail?.error_subcode;
  const error = new Error(`${label} failed (${[response.status, code, subcode].filter(Boolean).join(' ')})`);
  Object.assign(error, { status: response.status, code, subcode });
  error.retrySeconds = retrySeconds(response.headers.get('retry-after'));
  error.limited = response.status === 429 || ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded',
    'userRateLimitExceeded', 4, 17, 32, 613, 80001].includes(code);
  const transient = detail?.is_transient === true || [1, 2].includes(detail?.code);
  if (response.status >= 400 && response.status < 500 && response.status !== 408 && !transient) error.rejected = true;
  throw error;
}

async function youtube({ accountId, token }) {
  function api(label, method, resource, params, json) {
    return request(label, `${YOUTUBE}/${resource}?${new URLSearchParams(params)}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(json && { 'Content-Type': 'application/json' }) },
      body: json && JSON.stringify(json),
    });
  }

  const me = await api('YouTube identity', 'GET', 'channels', { part: 'id,contentDetails', mine: 'true' });
  const channel = me.items?.[0];
  if (channel?.id !== accountId) throw new Error('YouTube token belongs to a different channel');
  const uploads = channel.contentDetails?.relatedPlaylists?.uploads;
  if (typeof uploads !== 'string') throw new Error('YouTube channel has no uploads playlist');

  const open = item => typeof item?.id === 'string' && !!item.snippet?.topLevelComment?.snippet && typeof item.snippet.videoId === 'string'
    && item.snippet.isPublic !== false && item.snippet.canReply !== false;

  function message(id, postId, threadId, snippet) {
    const authorId = snippet.authorChannelId?.value ?? null;
    return { id, postId, threadId, own: authorId === accountId, authorId, text: snippet.textOriginal || snippet.textDisplay, publishedAt: iso(snippet.publishedAt) };
  }

  async function replies(threadId) {
    const found = [];
    const params = { part: 'snippet', parentId: threadId, maxResults: '100', textFormat: 'plainText' };
    do {
      const page = await api('YouTube replies', 'GET', 'comments', params);
      found.push(...page.items ?? []);
      params.pageToken = page.nextPageToken;
    } while (params.pageToken);
    return found;
  }

  return {
    // Public posts from the last 30 days, newest first. `text` is the title or caption.
    async recent() {
      const posts = [];
      const cutoff = iso(Date.now() - MONTH);
      const params = { part: 'snippet,contentDetails,status', playlistId: uploads, maxResults: '50' };
      let done = false;
      do {
        const page = await api('YouTube recent', 'GET', 'playlistItems', params);
        for (const item of page.items ?? []) {
          const id = item.contentDetails?.videoId;
          const publishedAt = iso(item.contentDetails?.videoPublishedAt);
          if (item.status?.privacyStatus !== 'public' || !VIDEO_ID.test(id ?? '') || !publishedAt) continue;
          if (publishedAt < cutoff) done = true;
          else posts.push({ id, publishedAt, text: item.snippet?.title });
        }
        params.pageToken = page.nextPageToken;
      } while (!done && params.pageToken);
      return posts.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    },

    async *threads(since, postIds, full) {
      if (!(since instanceof Date) || Number.isNaN(since.getTime())) throw new Error('threads needs a valid since date');
      const wanted = new Set(postIds.filter(id => VIDEO_ID.test(id ?? '')));
      if (!wanted.size) return;
      const cutoff = since.toISOString();
      const oldest = full ? iso(Date.now() - MONTH) : cutoff;
      let pageToken;
      do {
        const params = { part: 'snippet,replies', allThreadsRelatedToChannelId: accountId, order: 'time', maxResults: '100', textFormat: 'plainText' };
        if (pageToken) params.pageToken = pageToken;
        const page = await api('YouTube threads', 'GET', 'commentThreads', params);
        // Stop after a page with nothing new: tolerates a reply bumping an old thread to the top.
        let fresh = false;
        for (const item of page.items ?? []) {
          if (!open(item)) continue;
          const { videoId, topLevelComment, totalReplyCount } = item.snippet;
          let below = item.replies?.comments ?? [];
          // A thread comes with only a few of its replies.
          if (totalReplyCount > below.length && wanted.has(videoId)) below = await replies(item.id);
          const messages = [message(item.id, videoId, null, topLevelComment.snippet), ...below.map(r => message(r.id, videoId, item.id, r.snippet))];
          if (messages.some(m => m.publishedAt >= oldest)) fresh = true;
          if (wanted.has(videoId)) yield* messages.filter(m => m.publishedAt >= cutoff);
        }
        pageToken = fresh ? page.nextPageToken : undefined;
      } while (pageToken);
    },

    async comment(postId, commentId, threadId) {
      if (!VIDEO_ID.test(postId ?? '') || !(threadId ? REPLY_ID : THREAD_ID).test(commentId ?? '')) return null;
      const page = await api('YouTube comment', 'GET', threadId ? 'comments' : 'commentThreads', { part: 'snippet', id: commentId, textFormat: 'plainText' });
      const item = page.items?.[0];
      if (item?.id !== commentId) return null;
      // A reply doesn't name its video, only its thread.
      if (threadId ? item.snippet?.parentId !== threadId : !open(item) || item.snippet.videoId !== postId) return null;
      const m = message(commentId, postId, threadId, threadId ? item.snippet : item.snippet.topLevelComment.snippet);
      return m.own ? null : viewer(m.id, m.postId, m.authorId, m.text, m.publishedAt);
    },

    // YouTube has one level of replies, so an answer to a reply goes in the same thread.
    async send(postId, commentId, text, threadId) {
      const parentId = threadId ?? commentId;
      checkSend(text, VIDEO_ID.test(postId ?? '') && (parentId === null || THREAD_ID.test(parentId ?? '')));
      const body = parentId
        ? await api('YouTube reply', 'POST', 'comments', { part: 'snippet' }, { snippet: { parentId, textOriginal: text } })
        : await api('YouTube comment', 'POST', 'commentThreads', { part: 'snippet' },
          { snippet: { videoId: postId, topLevelComment: { snippet: { textOriginal: text } } } });
      return replyId(body.id);
    },
  };
}

async function meta(platform, { accountId, token, proof }) {
  if (!META_ID.test(accountId)) throw new Error(`Invalid ${platform} accountId`);
  if (!proof) throw new Error(`Missing ${platform} appsecret_proof`);

  // Form-encoded POST bodies keep comment text out of URLs.
  function graph(label, method, path, params = {}) {
    const query = new URLSearchParams(params);
    query.set('appsecret_proof', proof);
    const get = method === 'GET';
    return request(`${platform} ${label}`, get ? `${GRAPH}/${path}?${query}` : `${GRAPH}/${path}`, {
      method, headers: { Authorization: `Bearer ${token}` }, body: get ? undefined : query,
    });
  }

  // A deleted (or unreadable) object is error 100 subcode 33.
  const read = (label, path, fields) => graph(label, 'GET', path, { fields }).catch(error => {
    if (error.code === 100 && error.subcode === 33) return null;
    throw error;
  });

  // Follow only cursors, never Graph's token-bearing next URL.
  async function* items(label, path, params) {
    for (;;) {
      const page = await graph(label, 'GET', path, params);
      yield* page.data ?? [];
      if (!page.paging?.next) return;
      const after = page.paging.cursors?.after;
      if (!after || after === params.after) throw new Error(`${platform} ${label} pagination stalled`);
      params = { ...params, after };
    }
  }

  // Posts from the last 30 days, newest first.
  async function posts(path, fields, extra) {
    const cutoff = iso(Date.now() - MONTH);
    const found = [];
    for await (const post of items('recent', path, { fields, limit: '50' })) {
      const id = String(post.id ?? ''), publishedAt = iso(post.created_time ?? post.timestamp);
      if (!META_ID.test(id) || !publishedAt) continue;
      if (publishedAt < cutoff) break;
      found.push({ id, publishedAt, ...extra(post, id) });
    }
    return found.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  }

  if (platform === 'facebook') {
    const me = await graph('identity', 'GET', 'me', { fields: 'id' });
    if (me.id !== accountId) throw new Error('facebook token belongs to a different Page');
    return {
      recent() {
        return posts(`${accountId}/published_posts`, 'id,created_time,message,permalink_url,attachments{target{id}}', (post, id) => {
          const known = { url: post.permalink_url || `https://www.facebook.com/${id}`, text: post.message };
          // A video post has its own post id plus the video id our publisher stores.
          const target = String(post.attachments?.data?.[0]?.target?.id ?? '');
          return META_ID.test(target) ? { ...known, aliases: [target, `${accountId}_${target}`].filter(alias => alias !== id) } : known;
        });
      },

      // Page comments can be read without the separate pages_manage_metadata
      // grant needed to subscribe the Page.
      async *threads(since, postIds) {
        for (const postId of postIds) {
          // `stream` lists replies next to the comments they belong to, and `since` applies to each on its own.
          const params = { fields: 'id,message,created_time,from{id},parent{id,parent{id,parent{id}}},is_hidden', filter: 'stream',
            since: String(Math.floor(+since / 1000)), limit: '100' };
          for await (const item of items('threads', `${postId}/comments`, params)) {
            const publishedAt = iso(item.created_time);
            if (!publishedAt || new Date(publishedAt) < since || !META_ID.test(item.id) || item.is_hidden) continue;
            let top = item.parent; // replies can have replies
            while (top?.parent) top = top.parent;
            yield { id: item.id, postId, threadId: top?.id ?? null, own: item.from?.id === accountId, authorId: item.from?.id, text: item.message, publishedAt };
          }
        }
      },

      async comment(postId, commentId) {
        if (!META_ID.test(postId ?? '') || !META_ID.test(commentId ?? '')) return null;
        const comment = await read('comment', commentId, 'id,message,created_time,from{id},is_hidden');
        if (!comment || String(comment.id) !== commentId || comment.is_hidden) return null;
        const authorId = comment.from?.id ?? null;
        if (String(authorId) === accountId) return null;
        // ponytail: Graph has no comment->post field; postId is the post threads() read it from.
        return viewer(commentId, postId, authorId, comment.message, comment.created_time);
      },

      async send(postId, commentId, text) {
        checkSend(text, META_ID.test(postId ?? '') && (commentId === null || META_ID.test(commentId ?? '')));
        const body = await graph(commentId ? 'reply' : 'comment', 'POST', `${commentId ?? postId}/comments`, { message: text });
        return replyId(body.id);
      },
    };
  }

  const me = await graph('identity', 'GET', 'me', { fields: 'id,instagram_business_account{id,username}' });
  const account = me.instagram_business_account;
  if (account?.id !== accountId) throw new Error('instagram token Page is not linked to this Instagram account');
  // from.id is an Instagram-scoped id, never the account id: `user` is only set on our own comments.
  const ours = item => !!item.user || (!!account.username && item.from?.username === account.username);
  const fields = 'id,text,timestamp,from{id,username},user,hidden';
  return {
    recent: () => posts(`${accountId}/media`, 'id,timestamp,permalink,caption', post => ({ url: post.permalink || '', text: post.caption })),

    // Newest comment first, and Instagram can't filter by time. 50 in a row with nothing new ends a quick check.
    // ponytail: reads the 50 replies that come with a comment; page through /replies if threads get longer than that.
    async *threads(since, postIds, full) {
      for (const postId of postIds) {
        let quiet = 0;
        for await (const item of items('threads', `${postId}/comments`, { fields: `${fields},replies.limit(50){${fields}}`, limit: '50' })) {
          const fresh = [item, ...item.replies?.data ?? []].filter(m => new Date(m.timestamp) >= since);
          quiet = fresh.length ? 0 : quiet + 1;
          if (!full && quiet >= 50) break;
          for (const m of fresh) {
            if (!META_ID.test(m.id) || m.hidden) continue;
            yield { id: m.id, postId, threadId: m === item ? null : item.id, own: ours(m), authorId: m.from?.id, text: m.text, publishedAt: iso(m.timestamp) };
          }
        }
      }
    },

    async comment(postId, commentId, threadId) {
      if (!META_ID.test(postId ?? '') || !META_ID.test(commentId ?? '')) return null;
      const comment = await read('comment', commentId, `${fields},media{id},parent_id`);
      if (!comment || String(comment.id) !== commentId || comment.hidden || ours(comment)) return null;
      if (threadId ? String(comment.parent_id) !== threadId : comment.parent_id || String(comment.media?.id) !== postId) return null;
      return viewer(commentId, postId, comment.from?.id ?? null, comment.text, comment.timestamp);
    },

    // Instagram has one level of replies, so an answer to a reply goes in the same thread.
    async send(postId, commentId, text, threadId) {
      const parentId = threadId ?? commentId;
      checkSend(text, META_ID.test(postId ?? '') && (parentId === null || META_ID.test(parentId ?? '')));
      const body = parentId
        ? await graph('reply', 'POST', `${parentId}/replies`, { message: text })
        : await graph('comment', 'POST', `${postId}/comments`, { message: text });
      return replyId(body.id);
    },
  };
}

// Use the access token only for this batch.
// Verify native identity before returning.
// threads(since, postIds, full) yields { id, postId, threadId, own, authorId, text, publishedAt }, replies included. threadId is
// the thread's top comment, null for that comment itself. `full` also looks for new replies under old comments.
export async function provider(platform, config) {
  if (typeof config?.accountId !== 'string' || !config.accountId) throw new Error(`Missing ${platform} accountId`);
  if (typeof config.token !== 'string' || !config.token) throw new Error(`Missing ${platform} access token`);
  if (platform === 'youtube') return youtube(config);
  if (platform === 'facebook' || platform === 'instagram') return meta(platform, config);
  throw new Error(`Unsupported comment platform: ${platform}`);
}
