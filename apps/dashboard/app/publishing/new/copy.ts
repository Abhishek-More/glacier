import 'server-only';
import { sql } from '@glacier/database';
import { read } from '../../../lib/data';
import { platform } from '../../../lib/format';
import { splitTags } from '../../../lib/hashtags';
import type { PostOptions } from '../../../lib/post-options';
import { isDemo } from '../../../lib/session';
import { blank, MAX_CHANNELS, NONE, SHARED, type Destination, type Render, type Start, type Visibility } from './types';

type Original = {
  account: string; video: string | null; media: string; title: string; caption: string; visibility: Visibility; ai: boolean; tags: string[];
  options: PostOptions; firstComment: string;
  upload: string | null; bytes: number | null; cover: string | null; coverUrl: string | null; coverMs: number | null;
};

/** The post a new one copies, in any state, or null. */
export async function postToCopy(id: string) {
  const demo = await isDemo();
  return read(async tx => {
    const tags = sql`array(select tag_id from post_tags where post_id = p.id) as tags`;
    // The demo keeps text apart and has no uploads.
    const [row] = await tx.execute<Original>(demo ? sql`select p.account_id as account, p.video_id as video, '' as media, '' as title, c.content as caption, 'public' as visibility,
        p.made_with_ai as ai, ${tags}, '{}'::json as options, '' as "firstComment", null as upload, null as bytes, null as cover, null as "coverUrl", null as "coverMs"
      from posts p join calendar_posts c on c.id = p.id where p.id = ${id}`
      : sql`select p.account_id as account, p.video_id as video, p.media_url as media, p.title, p.caption, p.visibility, p.made_with_ai as ai, ${tags}, p.options, p.first_comment as "firstComment",
        u.id as upload, u.size::float8 as bytes, c.id as cover, p.cover_url as "coverUrl", p.cover_ms as "coverMs"
      from posts p left join manual_uploads u on u.path = p.media_url and u.kind = 'video' left join manual_uploads c on c.path = p.cover_url and c.kind = 'cover'
      where p.id = ${id}`);
    return row ?? null;
  });
}

export function copyOf(post: Original, renders: Render[], destinations: Destination[], brandId: string | undefined): Start {
  const render = renders.find(r => r.id === post.video);
  const source: Start['source'] = render ? { kind: 'video', id: render.id }
    : post.upload ? { kind: 'upload', id: post.upload, name: post.title || 'Copied video', path: post.media, bytes: post.bytes } : null;
  const open = destinations.filter(d => !d.disabled && !d.reconnect);
  const taken = destinations.filter(d => d.brandId === render?.brandId && render?.postedTo.includes(d.id));
  const note = !source ? post.video ? 'That library video can’t be posted from here. Choose or upload another one. The text is kept.'
    : 'Glacier no longer has this video. It deletes them some time after they’re posted. Upload it again. The text is kept.'
    : taken.length ? `A library video goes to each channel once. Left out, because they have it: ${taken.map(d => `${d.name} on ${platform(d.identifier).name}`).join(', ')}.` : undefined;
  const { body, tags } = splitTags(post.caption);
  return {
    ...blank, source, note, brandKey: render?.brandId ?? brandId ?? NONE,
    // The original's own channel already has a library video, so that one goes to the brand's others.
    selected: open.filter(d => render ? d.brandId === render.brandId && !taken.includes(d) : d.id === post.account).slice(0, MAX_CHANNELS).map(d => d.id),
    tags: post.tags, ai: post.ai, visibility: post.visibility, firstComment: post.firstComment,
    // TikTok wants a person to choose how each post goes out.
    options: { ...post.options, tiktok: undefined },
    // Instagram and TikTok posts have no title: a library video's own one fills in.
    edits: { [SHARED]: { body, hashtags: tags, ...(post.title && { title: post.title }) } },
    cover: source && post.cover ? { uploadId: post.cover, url: post.coverUrl!, ms: post.coverMs } : null,
  };
}
