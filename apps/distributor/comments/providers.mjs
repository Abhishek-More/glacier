// Native comment APIs for YouTube, Facebook Pages and Instagram (via its linked Page).
// Ids are strings, dates ISO strings. Tokens never reach URLs, logs or error messages.
const GRAPH = 'https://graph.facebook.com/v27.0';
const YOUTUBE = 'https://youtube.googleapis.com/youtube/v3';
const TIMEOUT = 20_000;
const MONTH = 30 * 86_400_000;
const META_ID = /^\d{1,32}(_\d{1,32})?$/;
const VIDEO_ID = /^[\w-]{11}$/;
const THREAD_ID = /^[\w-]{1,100}$/; // top-level only: reply ids contain a dot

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
    throw new Error(`${label} failed (${cause?.name === 'TimeoutError' ? 'timeout' : 'network'})`);
  }
  const body = await response.json().catch(() => null);
  if (response.ok && body && !body.error) return body;

  const detail = body?.error;
  const code = typeof detail === 'string' ? detail : detail?.errors?.[0]?.reason ?? detail?.code;
  const subcode = detail?.error_subcode;
  const error = new Error(`${label} failed (${[response.status, code, subcode].filter(Boolean).join(' ')})`);
  Object.assign(error, { status: response.status, code, subcode });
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

  function thread(item) {
    const snippet = item?.snippet;
    const top = snippet?.topLevelComment?.snippet;
    if (typeof item?.id !== 'string' || !top || typeof snippet.videoId !== 'string') return null;
    if (snippet.isPublic === false || snippet.canReply === false) return null;
    const authorId = top.authorChannelId?.value ?? null;
    if (authorId === accountId) return null;
    return viewer(item.id, snippet.videoId, authorId, top.textOriginal || top.textDisplay, top.publishedAt);
  }

  return {
    // Public posts from the last 30 days, newest first.
    async recent() {
      const posts = [];
      const cutoff = iso(Date.now() - MONTH);
      const params = { part: 'contentDetails,status', playlistId: uploads, maxResults: '50' };
      let done = false;
      do {
        const page = await api('YouTube recent', 'GET', 'playlistItems', params);
        for (const item of page.items ?? []) {
          const id = item.contentDetails?.videoId;
          const publishedAt = iso(item.contentDetails?.videoPublishedAt);
          if (item.status?.privacyStatus !== 'public' || !VIDEO_ID.test(id ?? '') || !publishedAt) continue;
          if (publishedAt < cutoff) done = true;
          else posts.push({ id, publishedAt });
        }
        params.pageToken = page.nextPageToken;
      } while (!done && params.pageToken);
      return posts.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
    },

    async *threads(since, postIds) {
      if (!(since instanceof Date) || Number.isNaN(since.getTime())) throw new Error('threads needs a valid since date');
      const wanted = new Set(postIds.filter(id => VIDEO_ID.test(id ?? '')));
      if (!wanted.size) return;
      const cutoff = since.toISOString();
      let pageToken;
      do {
        const params = { part: 'snippet', allThreadsRelatedToChannelId: accountId, order: 'time', maxResults: '100', textFormat: 'plainText' };
        if (pageToken) params.pageToken = pageToken;
        const page = await api('YouTube threads', 'GET', 'commentThreads', params);
        // Stop after a page with nothing new: tolerates a reply bumping an old thread to the top.
        let fresh = false;
        for (const item of page.items ?? []) {
          const at = iso(item?.snippet?.topLevelComment?.snippet?.publishedAt);
          if (!at || at < cutoff) continue;
          fresh = true;
          const comment = thread(item);
          if (comment && wanted.has(comment.postId)) yield comment;
        }
        pageToken = fresh ? page.nextPageToken : undefined;
      } while (pageToken);
    },

    async comment(postId, commentId) {
      if (!VIDEO_ID.test(postId ?? '') || !THREAD_ID.test(commentId ?? '')) return null;
      const page = await api('YouTube comment', 'GET', 'commentThreads', { part: 'snippet', id: commentId, textFormat: 'plainText' });
      const comment = thread(page.items?.[0]);
      return comment?.id === commentId && comment.postId === postId ? comment : null;
    },

    async send(postId, commentId, text) {
      checkSend(text, VIDEO_ID.test(postId ?? '') && (commentId === null || THREAD_ID.test(commentId ?? '')));
      const body = commentId
        ? await api('YouTube reply', 'POST', 'comments', { part: 'snippet' }, { snippet: { parentId: commentId, textOriginal: text } })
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
        return posts(`${accountId}/published_posts`, 'id,created_time,permalink_url,attachments{target{id}}', (post, id) => {
          const url = post.permalink_url || `https://www.facebook.com/${id}`;
          // A video post has its own post id plus the video id our publisher stores; webhooks may use either.
          const target = String(post.attachments?.data?.[0]?.target?.id ?? '');
          return META_ID.test(target) ? { url, aliases: [target, `${accountId}_${target}`].filter(alias => alias !== id) } : { url };
        });
      },

      // Page comments can be read without the separate pages_manage_metadata
      // grant needed to subscribe the Page.
      async *threads(since, postIds) {
        for (const postId of postIds) {
          const params = { fields: 'id,created_time,from{id},parent{id},is_hidden', filter: 'toplevel',
            since: String(Math.floor(+since / 1000)), limit: '100' };
          for await (const item of items('threads', `${postId}/comments`, params)) {
            const publishedAt = iso(item.created_time);
            if (!publishedAt || new Date(publishedAt) < since || !META_ID.test(item.id) || item.parent || item.is_hidden) continue;
            yield { id: item.id, postId, authorId: item.from?.id, publishedAt };
          }
        }
      },

      async comment(postId, commentId) {
        if (!META_ID.test(postId ?? '') || !META_ID.test(commentId ?? '')) return null;
        const comment = await read('comment', commentId, 'id,message,created_time,from{id},parent{id},is_hidden');
        if (!comment || String(comment.id) !== commentId || comment.parent || comment.is_hidden) return null;
        const authorId = comment.from?.id ?? null;
        if (String(authorId) === accountId) return null;
        // ponytail: Graph has no comment->post field; postId is trusted from the signed webhook.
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
  return {
    recent: () => posts(`${accountId}/media`, 'id,timestamp,permalink', post => ({ url: post.permalink || '' })),

    // Webhooks need an app Meta has reviewed, which customers' own apps aren't, so comments are also read here.
    async *threads(since, postIds) {
      for (const postId of postIds) {
        for await (const item of items('threads', `${postId}/comments`, { fields: 'id,timestamp,from{id,username},user,hidden', limit: '50' })) {
          const publishedAt = iso(item.timestamp);
          // Newest first, and Instagram can't filter by time.
          if (publishedAt && new Date(publishedAt) < since) break;
          if (!publishedAt || !META_ID.test(item.id) || item.hidden) continue;
          if (item.user || (account.username && item.from?.username === account.username)) continue;
          yield { id: item.id, postId, authorId: item.from?.id, publishedAt };
        }
      }
    },

    async comment(postId, commentId) {
      if (!META_ID.test(postId ?? '') || !META_ID.test(commentId ?? '')) return null;
      const comment = await read('comment', commentId, 'id,text,timestamp,from{id,username},media{id},parent_id,user,hidden');
      if (!comment || String(comment.id) !== commentId || String(comment.media?.id) !== postId) return null;
      if (comment.parent_id || comment.hidden) return null;
      // from.id is an Instagram-scoped id, never the account id: `user` is only set on our own comments.
      if (comment.user || (account.username && comment.from?.username === account.username)) return null;
      return viewer(commentId, postId, comment.from?.id ?? null, comment.text, comment.timestamp);
    },

    async send(postId, commentId, text) {
      checkSend(text, META_ID.test(postId ?? '') && (commentId === null || META_ID.test(commentId ?? '')));
      const body = commentId
        ? await graph('reply', 'POST', `${commentId}/replies`, { message: text })
        : await graph('comment', 'POST', `${postId}/comments`, { message: text });
      return replyId(body.id);
    },
  };
}

// Use the access token only for this batch.
// Verify native identity before returning.
export async function provider(platform, config) {
  if (typeof config?.accountId !== 'string' || !config.accountId) throw new Error(`Missing ${platform} accountId`);
  if (typeof config.token !== 'string' || !config.token) throw new Error(`Missing ${platform} access token`);
  if (platform === 'youtube') return youtube(config);
  if (platform === 'facebook' || platform === 'instagram') return meta(platform, config);
  throw new Error(`Unsupported comment platform: ${platform}`);
}

// New top-level viewer comments in a parsed (signature-checked) Meta webhook payload.
// Candidates only: provider.comment() is the authority on eligibility.
export function metaEvents(payload) {
  const events = [];
  const id = value => (META_ID.test(String(value ?? '')) ? String(value) : null);
  for (const entry of Array.isArray(payload?.entry) ? payload.entry : []) {
    const accountId = id(entry?.id);
    if (!accountId) continue;
    for (const { field, value } of Array.isArray(entry.changes) ? entry.changes.filter(Boolean) : []) {
      if (payload.object === 'page' && field === 'feed' && value?.item === 'comment' && value.verb === 'add') {
        const postId = id(value.post_id);
        const commentId = id(value.comment_id);
        const topLevel = !value.parent_id || value.parent_id === value.post_id;
        if (postId && commentId && topLevel && String(value.from?.id) !== accountId) {
          events.push({ platform: 'facebook', accountId, postId, commentId });
        }
      } else if (payload.object === 'instagram' && field === 'comments') {
        const postId = id(value?.media?.id);
        const commentId = id(value?.id);
        if (postId && commentId && !value.parent_id && String(value.from?.id) !== accountId) {
          events.push({ platform: 'instagram', accountId, postId, commentId });
        }
      }
    }
  }
  return events;
}
