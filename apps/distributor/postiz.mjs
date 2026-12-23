import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { basename } from 'node:path';

// ponytail: TikTok is drafted by hand (SELF_ONLY), never scheduled by the pipeline.
const PLATFORMS = ['youtube', 'instagram', 'facebook'];
const platformOf = identifier => identifier === 'instagram-standalone' ? 'instagram' : identifier;
const entry = (sql, name) => sql`jsonb_build_array(jsonb_build_object('name', ${name}::text, 'at', now()))`;

/** Days a brand's cloud automation runs from its cloud_pilot_start. */
export const CLOUD_PILOT_DAYS = Number(process.env.CLOUD_PILOT_DAYS || 7);

// publication_control.paused held an automated handoff; the row stays resumable (nothing was posted).
export class PublicationPaused extends Error {}

function settings(provider, title) {
  switch (provider) {
    case 'youtube':
      return { __type: provider, title, type: 'public', selfDeclaredMadeForKids: 'no' };
    case 'facebook':
      return { __type: provider, title, post_type: 'post' };
    case 'instagram':
    case 'instagram-standalone':
      return { __type: provider, made_with_ai: true, post_type: 'post' };
    case 'tiktok':
      return {
        __type: provider, content_posting_method: 'UPLOAD', privacy_level: 'SELF_ONLY',
        duet: false, stitch: false, comment: false, autoAddMusic: 'no',
        brand_content_toggle: false, brand_organic_toggle: false,
      };
    default:
      throw new Error(`Unsupported channel: ${provider}`);
  }
}

async function postiz(endpoint, body) {
  const { POSTIZ_URL, POSTIZ_API_KEY } = process.env;
  if (!POSTIZ_API_KEY || !POSTIZ_URL) throw new Error('Set POSTIZ_URL and POSTIZ_API_KEY in .env');
  const url = new URL(POSTIZ_URL);
  // Plain HTTP only on this machine: loopback, or a single-label name such as a Docker Compose service.
  const local = url.protocol === 'http:' && (/^[a-z0-9-]+$/.test(url.hostname) || url.hostname === '127.0.0.1');
  if ((!local && url.protocol !== 'https:') || url.href !== `${url.origin}/`) {
    throw new Error('POSTIZ_URL must be an HTTPS origin');
  }

  const headers = { Authorization: POSTIZ_API_KEY };
  if (body && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }
  const response = await fetch(`${url.origin}/api/public/v1/${endpoint}`, {
    method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error(`Postiz ${endpoint} failed (${response.status})`);
  return response.json();
}

export const integrations = () => postiz('integrations');

// Manual posts can occupy the same minute without having a pipeline row.
export async function slotOccupied(date, integrations) {
  const startDate = new Date(+date - 60_000).toISOString();
  const endDate = new Date(+date + 60_000).toISOString();
  const { posts } = await postiz(`posts?${new URLSearchParams({ startDate, endDate })}`);
  return posts.some(p => integrations.includes(p.integration.id) &&
    Math.floor(Date.parse(p.publishDate) / 60_000) === Math.floor(+date / 60_000));
}

export async function calendar(start, end) {
  const query = new URLSearchParams({ startDate: start.toISOString(), endDate: end.toISOString() });
  return (await postiz(`posts?${query}`)).posts;
}

export async function publishedPosts(start, end) {
  return (await calendar(start, end)).filter(p => p.state === 'PUBLISHED' && (p.releaseURL || p.releaseId));
}

// Postiz post entries for channels [{id, platform?}]; a given platform must match the live integration.
async function postsFor(channels, title) {
  const live = await integrations();
  return channels.map(({ id, platform }) => {
    const channel = live.find(channel => channel.id === id);
    if (!channel || channel.disabled) throw new Error(`Unknown or disabled channel: ${id}`);
    if (platform && platformOf(channel.identifier) !== platform) {
      throw new Error(`Channel ${id} is ${channel.identifier} in Postiz, not ${platform}`);
    }
    return { integration: { id }, settings: settings(channel.identifier, title) };
  });
}

export async function upload(file) {
  const form = new FormData();
  form.set('file', await openAsBlob(file, { type: 'video/mp4' }), basename(file));
  const { id, path } = await postiz('upload', form);
  if (!id || !path?.toLowerCase().endsWith('.mp4')) throw new Error('Postiz did not return an MP4');
  return { id, path };
}

// Confirmed post ids in `posts` order; throws unless every channel got one. A draft keeps `date` as its proposed time.
async function submit(type, date, posts, media, content) {
  const result = await postiz('posts', {
    type, date: date.toISOString(), shortLink: false, tags: [],
    posts: posts.map(post => ({ ...post, value: [{ content, image: [media] }] })),
  });
  const ids = posts.map(post => Array.isArray(result) && result.find(r => r.integration === post.integration.id)?.postId);
  if (!ids.every(Boolean)) {
    throw new Error(`Postiz confirmed ${ids.filter(Boolean).length}/${posts.length} posts: ${JSON.stringify(result).slice(0, 500)}`);
  }
  return ids;
}

// Drafts a file that has no videos row. Returns [{integration, postId}].
export async function draftFile(file, title, caption, channelIds) {
  const posts = await postsFor(channelIds.map(id => ({ id })), title);
  const ids = await submit('draft', new Date(), posts, await upload(file), caption);
  return channelIds.map((integration, i) => ({ integration, postId: ids[i] }));
}

// Locks the video row and checks every gate distribute relies on; returns the row.
async function vetted(tx, id, date, check) {
  const [row] = await tx`
    select v.status, v.pipeline_niche_id, v.qa_passed_at, v.submission_started_at, v.postiz_post_ids, v.error,
      v.postiz_media_id, v.preview_url, v.distribution_lease, coalesce(v.distribution_lease_until > now(), false) as leased,
      v.scheduled_at, v.scheduled_at is null or v.scheduled_at = ${date} as slot_matches,
      ${date}::timestamptz > now() + interval '5 minutes' as future,
      -- The same rule as the pipeline's in_schedule, including the to_jsonb read.
      ${date}::timestamptz in (select ((${date}::timestamptz at time zone z.zone)::date + p.t) at time zone z.zone
        from unnest(n.publish_times) p(t), (select coalesce(to_jsonb(n)->>'time_zone', 'UTC') as zone) z) as publish_time,
      n.status as niche_status, t.status as tip_status, t.niche_id = n.id as tip_in_niche,
      n.approval_required, n.disclosure, n.default_caption, n.hashtags,
      n.cloud_pilot_start is not null and n.slug in ('beauty', 'pickleball')
        and (${date}::timestamptz at time zone 'UTC')::date between n.cloud_pilot_start and n.cloud_pilot_start + ${CLOUD_PILOT_DAYS - 1}::int as pilot_slot,
      coalesce((select paused from publication_control), false) as paused,
      (select coalesce(array_agg(distinct btrim(p.affiliate_url) order by btrim(p.affiliate_url)), '{}')
         from tip_products tp join products p on p.id = tp.product_id
         where tp.tip_id = v.tip_id and btrim(p.affiliate_url) <> '') as affiliate_urls,
      (select coalesce(jsonb_agg(jsonb_build_object('platform', c.platform, 'id', c.postiz_integration_id)), '[]')
         from channels c where c.niche_id = n.id and c.automated and c.platform = any(${PLATFORMS}::text[])) as routes
    from videos v join tips t on t.id = v.tip_id left join niches n on n.id = v.pipeline_niche_id
    where v.id = ${id}
    for update of v`;
  if (!row) throw new Error(`Video ${id} is not in the database`);
  if (row.postiz_post_ids.length) {
    throw new Error(`Video ${id} already has posts (${row.postiz_post_ids.join(', ')}). Not resubmitting.`);
  }
  if (row.submission_started_at) {
    throw new Error(`Video ${id} submission started at ${row.submission_started_at.toISOString()} and was not confirmed ` +
      `(${row.error ?? 'no error recorded'}). Check Postiz for media ${row.postiz_media_id} and record post ids manually. Not resubmitting.`);
  }
  const problem = check(row);
  if (problem) throw new Error(`Video ${id} ${problem}`);
  return row;
}

// Claims the row (lease), uploads once (saved for retries), rechecks the gates while marking
// submission_started_at, then posts. Once submission_started_at is set it is never cleared: a failed
// submission frees the lease but needs manual reconciliation (record or delete the posts).
// `plan(row)` picks {type: 'draft' | 'schedule', content} from the row as locked right before submitting.
async function distribute(sql, id, file, { date, title, channels, check, plan, failStatus }) {
  const token = randomUUID();
  const saved = await sql.begin(async tx => {
    const row = await vetted(tx, id, date, check);
    if (row.leased) throw new Error(`Video ${id} is being distributed by another process`);
    await tx`
      -- ponytail: 10 min covers the two 120 s Postiz calls before submission and expires before the next
      -- 15-min timer run, so a crashed run never blocks its resume. Lengthen both together.
      update videos set distribution_lease = ${token}, distribution_lease_until = now() + interval '10 minutes', updated_at = now()
      where id = ${id}`;
    return row.postiz_media_id && row.preview_url ? { id: row.postiz_media_id, path: row.preview_url } : null;
  });

  // Nothing was posted yet: free the row for a retry (an unreleased lease expires on its own).
  const release = () => sql`update videos set distribution_lease = null, distribution_lease_until = null
    where id = ${id} and distribution_lease = ${token}`.catch(() => {});
  let posts, media = saved;
  try {
    posts = await postsFor(channels, title);
    if (!media) {
      await sql`update videos set stage = 'Uploading', stages = stages || ${entry(sql, 'Uploading')}, updated_at = now()
        where id = ${id} and distribution_lease = ${token}`;
      media = await upload(file);
      const [kept] = await sql`
        update videos set postiz_media_id = ${media.id}, preview_url = ${media.path}, updated_at = now()
        where id = ${id} and distribution_lease = ${token} returning id`;
      if (!kept) throw new Error(`Video ${id} lost its distribution lease after uploading media ${media.id}`);
    }
  } catch (error) {
    await release();
    throw error;
  }

  const channelIds = channels.map(channel => channel.id).join(', ');
  // Holds publication_control and the brand row FOR SHARE until Postiz answers, so a pause or approval-mode
  // change either commits first (and is honored by the recheck) or waits for this handoff and sees its posts.
  // ponytail: a pause waits up to one Postiz timeout (120 s); per-niche pause rows if that ever matters.
  return sql.begin(async hold => {
    await hold`select 1 from publication_control for share`;
    await hold`select 1 from niches where id = (select pipeline_niche_id from videos where id = ${id}) for share`;
    // The niche, tip, routes, slot, pause or mode may have changed during the upload: recheck under the row lock.
    let type, content;
    try {
      ({ type, content } = await sql.begin(async tx => {
        const row = await vetted(tx, id, date, check);
        if (row.distribution_lease !== token) throw new Error(`Video ${id} lost its distribution lease before submitting`);
        await tx`
          update videos set submission_started_at = now(), stage = 'Submitting', stages = stages || ${entry(tx, 'Submitting')}, updated_at = now()
          where id = ${id} and distribution_lease = ${token} and submission_started_at is null`;
        return plan(row);
      }));
    } catch (error) {
      await release();
      throw error;
    }

    let postIds;
    try {
      postIds = await submit(type, date, posts, media, content);
    } catch (error) {
      const message = `Postiz ${type} submission for video ${id} may have partly succeeded (${error.message}). ` +
        `Check Postiz channels ${channelIds} for media ${media.id}, delete or record the posts ` +
        `(postiz_post_ids in channel order) before any retry; submission_started_at stays set.`;
      await sql`update videos set status = ${failStatus}, error = ${message},
          distribution_lease = null, distribution_lease_until = null, updated_at = now()
        where id = ${id} and distribution_lease = ${token}`.catch(() => {});
      throw new Error(message);
    }

    // Recorded before the hold commits, so a waiting pause sees these posts.
    const status = type === 'schedule' ? 'scheduled' : 'drafted';
    const stage = type === 'schedule' ? 'Scheduled' : 'Drafted';
    const done = await sql`
      update videos set status = ${status}, postiz_post_ids = ${postIds}, scheduled_at = coalesce(scheduled_at, ${type === 'schedule' ? date : null}),
        stage = ${stage}, stages = stages || ${entry(sql, stage)},
        error = null, distribution_lease = null, distribution_lease_until = null, updated_at = now()
      where id = ${id} and distribution_lease = ${token} and submission_started_at is not null returning id`.catch(error => error);
    if (done.length !== 1) {
      throw new Error(`Postiz posts were created but video ${id} was not marked ${status} ` +
        `(${done instanceof Error ? done.message : 'row changed concurrently'}). Do not resubmit. ` +
        `Record manually: status='${status}', postiz_post_ids={${postIds.join(',')}}`);
    }
    return { status, postIds };
  });
}

// Manual `pnpm draft` of a generated, rendered, non-pipeline video. Returns [{integration, postId}].
export async function draftVideo(sql, id, file, title, caption, channelIds) {
  const { postIds: ids } = await distribute(sql, id, file, {
    date: new Date(), title, channels: channelIds.map(id => ({ id })), failStatus: 'rendered',
    plan: () => ({ type: 'draft', content: caption }),
    check: row => row.pipeline_niche_id ? 'is a pipeline video; the pipeline schedules it. Not drafting.'
      : row.status !== 'rendered' ? `is ${row.status}, not rendered` : null,
  });
  return channelIds.map((integration, i) => ({ integration, postId: ids[i] }));
}

function brandContent(row, caption) {
  const copy = `${caption}\n${row.default_caption}\n${row.hashtags}`;
  const links = row.affiliate_urls.filter(url => !copy.includes(url));
  const disclosure = row.disclosure?.trim() || 'I earn commissions from qualifying purchases.';
  if (row.affiliate_urls.length && !copy.includes(disclosure)) links.unshift(disclosure);
  return [caption, links.join('\n'), row.default_caption, row.hashtags]
    .map(part => part?.trim()).filter(Boolean).join('\n\n');
}

export async function scheduleVideo(sql, id, file, title, caption, channels, date, pilot = false) {
  if (!title?.trim() || title.length > 100 || !caption?.trim()) throw new Error('Title (max 100 chars) and caption are required');
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) throw new Error('Invalid schedule date');
  const routed = channels.map(({ platform, postiz_integration_id: id }) => ({ id, platform: platformOf(platform) }));
  if (!routed.length || routed.some(c => !c.id?.trim() || !PLATFORMS.includes(c.platform)) ||
      new Set(routed.map(c => c.id)).size !== routed.length) {
    throw new Error('Channels must be unique Postiz integration ids on supported platforms');
  }
  const wanted = routed.map(c => `${c.platform}:${c.id}`).sort().join(', ');

  const { status } = await distribute(sql, id, file, {
    date, title, channels: routed, failStatus: 'failed',
    // approval_required: a Postiz draft at the proposed slot; /publishing approves it (PUT status 'schedule').
    plan: row => ({ type: row.approval_required ? 'draft' : 'schedule', content: brandContent(row, caption) }),
    check: row => {
      if (!row.pipeline_niche_id) return 'is not a pipeline video';
      if (row.status !== 'generating') return `is ${row.status}, not generating`;
      if (!row.qa_passed_at) return 'has not passed quality checks';
      if (row.niche_status !== 'active') return `niche is ${row.niche_status ?? 'missing'}, not active`;
      if (pilot && !row.pilot_slot) return 'no longer eligible for the cloud pilot';
      if (!row.tip_in_niche || (row.tip_status !== 'approved' && !(pilot && row.tip_status === 'draft'))) {
        return 'tip is not an approved tip of its pipeline niche';
      }
      if (!row.future) return `schedule ${date.toISOString()} is not at least 5 minutes ahead`;
      if (!row.publish_time) return `schedule ${date.toISOString()} is not one of the niche publish_times`;
      if (!row.slot_matches) return `is already slotted for ${row.scheduled_at.toISOString()}, not ${date.toISOString()}`;
      const routes = row.routes.map(r => `${r.platform}:${r.id}`).sort().join(', ');
      if (routes !== wanted) return `channels (${wanted}) do not match the niche routing (${routes || 'none'})`;
      // Only an otherwise eligible row holds; it resumes on a later run while its slot is still ahead.
      if (row.paused) throw new PublicationPaused(`Publication is paused; video ${id} holds for its slot ${date.toISOString()}`);
      return null;
    },
  });
  return status;
}
