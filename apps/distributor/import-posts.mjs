// Moves every post from Postiz into Glacier's own queue, once. Stop Postiz first, so nothing can go out from both.
//   node import-posts.mjs         reports what would move and changes nothing
//   node import-posts.mjs --move  moves it, all or nothing. Running it again adds what is
//                                 missing, as drafts where it was queued: you may have cancelled it here since
import postgres from 'postgres';
import { workspaceId } from '@glacier/accounts';
import { importAccounts } from './import-accounts.mjs';

const RANK = { published: 3, queued: 2, draft: 1, failed: 0 };
const STATE = { QUEUE: 'queued', DRAFT: 'draft', ERROR: 'failed', PUBLISHED: 'published' };
const ENTITY = { nbsp: ' ', lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };

/** Postiz keeps text typed in its own editor as HTML. */
const plain = text => !/<\/?(p|br|div|strong|em|u|a|ul|ol|li|h\d|span)\b[^>]*>/i.test(text) ? text
  : text.replace(/<br\s*\/?>|<\/(p|div|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (_, name) => ENTITY[name]).trim();

function parse(json) {
  try { return JSON.parse(json) ?? {}; } catch { return {}; }
}

/** Rows for our queue, plus what can't come along as it is. Reads only. */
async function plan(sql, reader, now) {
  const source = await reader`select * from glacier_comments.posts order by publish_at, id`;
  const accounts = new Set((await sql`select id from accounts where disconnected_at is null`).map(a => a.id));
  const workspace_id = await workspaceId(sql);
  const known = new Map((await sql`select p as post, id as video, preview_url as media from videos, unnest(postiz_post_ids) p
    union all select post_id, video_id, media_path from deliveries where post_id is not null`).map(r => [r.post, r]));
  // An install that moves its files as well: Postiz's address for them, and ours.
  const { POSTIZ_MEDIA_URL: from, MEDIA_URL: to } = process.env;
  const moved = url => from && to && url?.startsWith(`${from}/`) ? to + url.slice(from.length) : url;

  const here = await sql`select id, video_id, account_id from posts`;
  const pair = post => `${post.video_id} ${post.account_id}`;
  const ids = new Set(here.map(p => p.id)), taken = new Map(here.filter(p => p.video_id).map(p => [pair(p), p.id]));
  const again = source.some(post => ids.has(post.id));

  const rows = [], problems = [];
  for (const post of source) {
    const settings = parse(post.settings);
    // Postiz sometimes reports an error after the platform already published.
    let updated_at = post.publish_at;
    let state = post.release_id || post.release_url ? 'published' : STATE[post.state], { error } = post;
    if (!accounts.has(post.account_id)) { problems.push(`${post.id}: left behind, its ${post.platform} account is not in Glacier (${state}, ${post.publish_at.toISOString()})`); continue; }
    const media = moved(parse(post.image)[0]?.path || known.get(post.id)?.media);
    if (!media) { problems.push(`${post.id}: left behind, no video found for this ${state} post`); continue; }
    // The same video already has another post on this account here, so this one would be a second copy.
    const video_id = known.get(post.id)?.video ?? null, twin = video_id && (taken.get(`${video_id} ${post.account_id}`) ?? post.id) !== post.id;
    if (state === 'queued') {
      if (post.repeats) problems.push(`${post.id}: repeats, which Glacier can't do; it goes out once`);
      if (post.publish_at < now) [state, error, updated_at] = ['failed', 'Postiz never confirmed this. Check the channel, then pick a new time or publish it now.', now];
      else if (twin || again) state = 'draft';
    }
    rows.push({
      id: post.id, workspace_id, account_id: post.account_id, video_id: twin ? null : video_id, state, publish_at: post.publish_at,
      title: String(settings.title ?? '').slice(0, 100), caption: plain(post.content),
      visibility: ['unlisted', 'private'].includes(settings.type) ? settings.type : 'public', media_url: media,
      release_id: state === 'published' ? post.release_id : null, release_url: state === 'published' ? post.release_url : null,
      // Old failures are not news, so they must not look like they just happened.
      updated_at, published_at: state === 'published' ? post.published_at ?? post.publish_at : null, error: state === 'failed' ? error?.slice(0, 500) ?? 'No reason was recorded.' : null,
    });
  }
  // A video belongs to one post per account here. Older tries keep their history without the link.
  const best = new Map();
  for (const row of rows) {
    if (!row.video_id) continue;
    const key = pair(row), other = best.get(key);
    if (other && (RANK[other.state] - RANK[row.state] || other.publish_at - row.publish_at) >= 0) { row.video_id = null; continue; }
    if (other) other.video_id = null;
    best.set(key, row);
  }
  return { rows, problems, moved };
}

const tally = rows => Object.entries(Object.groupBy(rows, r => r.state)).map(([state, list]) => `${list.length} ${state}`).join(', ') || 'none';

export async function importPosts(sql, reader, { move = false, now = new Date(), log = console.log } = {}) {
  if (move) {
    const [{ others }] = await reader`select count(*)::int as others from pg_stat_activity where datname = current_database() and usename <> current_user`;
    if (others) throw new Error('Postiz is still connected to its database, so posts could go out twice. Stop it, then run this again');
    await importAccounts(sql, reader);
  }
  const { rows, problems, moved } = await plan(sql, reader, now);
  log(`In Postiz: ${tally(rows)}`);
  problems.forEach(problem => log(`! ${problem}`));
  if (!move) return;

  const added = await sql.begin(async tx => {
    const added = [];
    for (const row of rows) added.push(...await tx`insert into posts ${tx(row)} on conflict (id) do nothing returning state`);
    for (const [table, column] of [['videos', 'preview_url'], ['manual_uploads', 'path']]) {
      for (const { id, url } of await tx`select id, ${tx(column)} as url from ${tx(table)} where ${tx(column)} is not null`) {
        if (moved(url) !== url) await tx`update ${tx(table)} set ${tx(column)} = ${moved(url)} where id = ${id}`;
      }
    }
    return added;
  });
  log(`Moved to Glacier: ${tally(added)}`);
}

if (import.meta.main) {
  const { DATABASE_URL, POSTIZ_READER_URL } = process.env;
  try {
    if (!DATABASE_URL || !POSTIZ_READER_URL) throw new Error('Set DATABASE_URL and POSTIZ_READER_URL');
    const sql = postgres(DATABASE_URL, { max: 1, connect_timeout: 10 });
    const reader = postgres(POSTIZ_READER_URL, { max: 1, connect_timeout: 10 });
    try {
      await importPosts(sql, reader, { move: process.argv.includes('--move') });
    } finally {
      await Promise.all([sql.end(), reader.end()]);
    }
  } catch (error) {
    console.error(error.code ? `Post import failed: ${error.code} ${error.message}` : error.message);
    process.exitCode = 1;
  }
}
