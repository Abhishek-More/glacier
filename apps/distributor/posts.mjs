import { randomUUID } from 'node:crypto';
import { openAsBlob } from 'node:fs';
import { store } from '@glacier/storage';

const PLATFORMS = ['youtube', 'instagram', 'facebook'];
const entry = (sql, name) => sql`jsonb_build_array(jsonb_build_object('name', ${name}::text, 'at', now()))`;

/** Days a brand's cloud automation runs from its cloud_pilot_start. */
export const CLOUD_PILOT_DAYS = Number(process.env.CLOUD_PILOT_DAYS || 7);

// publication_control.paused held an automated handoff; the row stays resumable (nothing was queued).
export class PublicationPaused extends Error {}

// The hosted pipeline's login can read only some columns of accounts: name them, never select *.
export const accounts = sql => sql`
  select id, platform, name, case when reconnect then 'signed out' when disabled then 'turned off' else 'connected' end as state
  from accounts where disconnected_at is null order by platform, name`;

// Posts made by hand can occupy the same minute without having a pipeline row.
export async function slotOccupied(sql, date, accountIds) {
  const minute = Math.floor(+date / 60_000) * 60_000;
  const taken = await sql`select 1 from posts where account_id = any(${accountIds}::text[]) and state <> 'failed'
    and publish_at >= ${new Date(minute)} and publish_at < ${new Date(minute + 60_000)} limit 1`;
  return taken.length > 0;
}

export async function upload(file) {
  const body = await openAsBlob(file, { type: 'video/mp4' });
  return store({ size: body.size, body });
}

// Throws unless every channel [{id, platform?}] is an account that can post; a given platform must match the account's.
// A signed-out one is fine: only its own post fails, or goes out if someone reconnects it in time.
async function checkAccounts(sql, channels, title) {
  const rows = await sql`select id, platform, name, disabled from accounts
    where id = any(${channels.map(channel => channel.id)}::text[]) and disconnected_at is null`;
  for (const { id, platform } of channels) {
    const account = rows.find(row => row.id === id);
    if (!account) throw new Error(`Channel ${id} is not connected`);
    if (account.disabled) throw new Error(`Channel ${account.name} (${id}) is turned off`);
    if (platform && account.platform !== platform) throw new Error(`Channel ${account.name} (${id}) is ${account.platform}, not ${platform}`);
    if (account.platform === 'youtube' && !title?.trim()) throw new Error(`Channel ${account.name} (${id}) needs a YouTube title`);
  }
}

// Adds one post per channel, all or none: `tx` must be a transaction. Returns [{accountId, postId}].
async function enqueue(tx, channels, post) {
  const accounts = await tx`select id, workspace_id from accounts where id = any(${channels.map(channel => channel.id)}::text[])`;
  if (accounts.length !== channels.length) throw new Error('One of these channels is not connected');
  const rows = await tx`
    insert into posts ${tx(accounts.map(({ id, workspace_id }) => ({ ...post, workspace_id, account_id: id, visibility: 'public' })))}
    returning id, account_id`;
  // After the insert, whose foreign key makes a disconnect wait for us: checked earlier, an account could still go away.
  await checkAccounts(tx, channels, post.title);
  return rows.map(row => ({ accountId: row.account_id, postId: row.id }));
}

// Drafts a file that has no videos row. Returns [{accountId, postId}].
export async function draftFile(sql, file, title, caption, accountIds) {
  const channels = accountIds.map(id => ({ id }));
  await checkAccounts(sql, channels, title);
  const media_url = await upload(file);
  return sql.begin(tx => enqueue(tx, channels, { video_id: null, state: 'draft', publish_at: new Date(), title, caption, media_url }));
}

// Locks the video row and checks every gate distribute relies on; returns the row.
async function vetted(tx, id, date, check) {
  const [row] = await tx`
    select v.status, v.pipeline_niche_id, v.qa_passed_at, v.submission_started_at, v.postiz_post_ids,
      v.preview_url, v.distribution_lease, coalesce(v.distribution_lease_until > now(), false) as leased,
      v.scheduled_at, v.scheduled_at is null or v.scheduled_at = ${date} as slot_matches,
      ${date}::timestamptz > now() + interval '5 minutes' as future,
      -- The same rule as the pipeline's in_schedule, including the to_jsonb read.
      ${date}::timestamptz in (select ((${date}::timestamptz at time zone z.zone)::date + p.t) at time zone z.zone
        from unnest(n.publish_times) p(t), (select coalesce(to_jsonb(n)->>'time_zone', 'UTC') as zone) z) as publish_time,
      n.status as niche_status, t.status as tip_status, t.niche_id = n.id as tip_in_niche,
      n.approval_required, n.disclosure, n.default_caption, n.hashtags,
      n.cloud_pilot_start is not null and n.slug in ('beauty', 'pickleball')
        and (${date}::timestamptz at time zone 'UTC')::date between n.cloud_pilot_start and n.cloud_pilot_start + ${CLOUD_PILOT_DAYS - 1}::int as pilot_slot,
      coalesce((select paused from publication_control where workspace_id = n.workspace_id), false) as paused,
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
    throw new Error(`Video ${id} already has posts (${row.postiz_post_ids.join(', ')}). Not posting it again.`);
  }
  // Its posts were cancelled, or it was sent before the queue existed and never confirmed, so it may be live.
  if (row.submission_started_at) {
    throw new Error(`Video ${id} was already handed off at ${row.submission_started_at.toISOString()} but has no posts now. ` +
      'Check its channels for it. Not posting it again.');
  }
  const problem = check(row);
  if (problem) throw new Error(`Video ${id} ${problem}`);
  return row;
}

// Claims the row (lease), uploads once (saved for retries), then adds the posts and marks the video in one
// transaction. Dying at any point leaves either nothing queued, and a retry safe, or everything done.
// `plan(row)` picks {state: 'draft' | 'queued', caption} from the row as locked for the handoff.
async function distribute(sql, id, file, { date, title, channels, check, plan }) {
  const token = randomUUID();
  let media = await sql.begin(async tx => {
    const row = await vetted(tx, id, date, check);
    if (row.leased) throw new Error(`Video ${id} is being distributed by another process`);
    await checkAccounts(tx, channels, title);
    await tx`
      -- ponytail: 10 min covers the upload and expires before the next 15-min timer run, so a crashed run never
      -- blocks its resume. A slower upload can lose the row to another run, and then stops. Lengthen both together.
      update videos set distribution_lease = ${token}, distribution_lease_until = now() + interval '10 minutes',
        ${row.preview_url ? tx`` : tx`stage = 'Uploading', stages = stages || ${entry(tx, 'Uploading')},`} updated_at = now()
      where id = ${id}`;
    return row.preview_url;
  });

  try {
    if (!media) {
      media = await upload(file);
      const { count } = await sql`update videos set preview_url = ${media}, updated_at = now()
        where id = ${id} and distribution_lease = ${token}`;
      if (!count) throw new Error(`Video ${id} lost its distribution lease during the upload`);
    }
    return await sql.begin(async tx => {
      // Shared locks on publication_control and the brand: a pause or approval-mode change either commits first
      // (and is honored by the recheck) or waits for this handoff and sees its posts.
      const [brand] = await tx`select workspace_id from niches where id = (select pipeline_niche_id from videos where id = ${id})`;
      if (brand) await tx`select 1 from publication_control where workspace_id = ${brand.workspace_id} for share`;
      await tx`select 1 from niches where id = (select pipeline_niche_id from videos where id = ${id}) for share`;
      // The niche, tip, routes, slot, pause or mode may have changed during the upload: recheck under the row lock.
      const row = await vetted(tx, id, date, check);
      if (row.distribution_lease !== token) throw new Error(`Video ${id} lost its distribution lease before the handoff`);
      const { state, caption } = plan(row);
      const posts = await enqueue(tx, channels, { video_id: id, state, publish_at: date, title, caption, media_url: media });
      const queued = state === 'queued';
      const status = queued ? 'scheduled' : 'drafted';
      const stage = queued ? 'Scheduled' : 'Drafted';
      await tx`
        update videos set status = ${status}, postiz_post_ids = ${posts.map(post => post.postId)},
          scheduled_at = coalesce(scheduled_at, ${queued ? date : null}), submission_started_at = now(),
          stage = ${stage}, stages = stages || ${entry(tx, stage)},
          error = null, distribution_lease = null, distribution_lease_until = null, updated_at = now()
        where id = ${id}`;
      return { status, posts };
    });
  } catch (error) {
    // Free the row for a retry (an unreleased lease expires on its own). Does nothing if the handoff did commit.
    await sql`update videos set distribution_lease = null, distribution_lease_until = null
      where id = ${id} and distribution_lease = ${token}`.catch(() => {});
    if (error.constraint_name === 'posts_video_account') {
      throw new Error(`Video ${id} was already handed off to one of these channels. Not posting it again.`);
    }
    throw error;
  }
}

// Manual `pnpm draft` of a generated, rendered, non-pipeline video. Returns [{accountId, postId}].
export async function draftVideo(sql, id, file, title, caption, accountIds) {
  const { posts } = await distribute(sql, id, file, {
    date: new Date(), title, channels: accountIds.map(id => ({ id })),
    plan: () => ({ state: 'draft', caption }),
    check: row => row.pipeline_niche_id ? 'is a pipeline video; the pipeline schedules it. Not drafting.'
      : row.status !== 'rendered' ? `is ${row.status}, not rendered` : null,
  });
  return posts;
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
  const routed = channels.map(({ platform, postiz_integration_id: id }) => ({ id, platform }));
  if (!routed.length || routed.some(c => !c.id?.trim() || !PLATFORMS.includes(c.platform)) ||
      new Set(routed.map(c => c.id)).size !== routed.length) {
    throw new Error('Channels must be unique accounts on supported platforms');
  }
  const wanted = routed.map(c => `${c.platform}:${c.id}`).sort().join(', ');

  const { status } = await distribute(sql, id, file, {
    date, title, channels: routed,
    // approval_required: a draft at the proposed slot; /publishing approves it.
    plan: row => ({ state: row.approval_required ? 'draft' : 'queued', caption: brandContent(row, caption) }),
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
