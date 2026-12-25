import { createHash } from 'node:crypto';
import { within } from '@glacier/accounts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ZONE = 'America/New_York';
const when = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const NAMES = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook' };
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const escape = text => String(text).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const plain = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90);

function render({ subject, items, action, url }) {
  const rows = items.map(i => `<tr><td style="padding:12px 0;border-top:1px solid #e3e6eb">
    <div style="font-weight:600">${escape(i.title)}</div><div style="color:#606772;font-size:14px">${escape(i.detail)}</div></td></tr>`).join('');
  return {
    html: `<div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#17191d;max-width:520px;margin:0 auto;padding:24px;font-size:16px;line-height:1.5">
      <h1 style="font-size:20px;margin:0 0 16px">${escape(subject)}</h1>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rows}</table>
      <p style="margin:20px 0"><a href="${escape(url)}" style="display:inline-block;background:#2455e6;color:#fff;text-decoration:none;font-weight:600;padding:10px 18px;border-radius:8px">${escape(action)}</a></p>
      <p style="color:#606772;font-size:13px">You can change these emails in Glacier under Settings.</p></div>`,
    text: [subject, ...items.map(i => `${i.title}\n${i.detail}`), `${action}: ${url}`].join('\n\n'),
  };
}

async function send(to, message, id) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000),
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json',
      // A crash between sending and recording repeats the request, not the email.
      'Idempotency-Key': createHash('sha256').update(id).digest('hex'),
    },
    body: JSON.stringify({ from: process.env.ALERT_FROM || 'Glacier <onboarding@resend.dev>', to, subject: message.subject, ...render(message) }),
  });
  if (!response.ok) throw new Error(`Resend failed (${response.status}): ${(await response.text()).slice(0, 200)}`);
}

/** One pass over every workspace that asked for emails. `deliver(to, message, id)` is replaceable for tests. */
export async function alerts(db, options = {}) {
  for (const { workspace_id } of await db`select workspace_id from alert_settings`) {
    // Each query runs limited to the workspace, so nobody is emailed about someone else's posts.
    const sql = (...query) => within(db, workspace_id, tx => tx(...query));
    await check(sql, workspace_id, options).catch(error => console.error('Alert check failed for a workspace', error.message));
  }
}

/** Every rule for one workspace. Each problem is emailed once; `ongoing` ones can be emailed again after they clear. */
async function check(sql, workspace, { now = new Date(), deliver = send }) {
  const [settings] = await sql`select * from alert_settings`;
  const since = new Date(Math.max(+settings.created_at, +now - DAY));
  const link = path => new URL(path, settings.url).href;

  /** Sends one email for the items that have not been sent yet. `subject(items)` sees only those. */
  async function alert(items, { subject, action, path }) {
    if (!items.length) return;
    const keys = items.map(i => i.key);
    const sent = new Set((await sql`select key from alert_sends where key = any(${keys}::text[])`).map(r => r.key));
    const fresh = items.filter(i => !sent.has(i.key));
    if (!fresh.length) return;
    await deliver(settings.email, { subject: subject(fresh), items: fresh, action, url: link(path(fresh)) }, `${workspace}:${fresh.map(i => i.key).sort().join()}`);
    await sql`insert into alert_sends (key) select unnest(${fresh.map(i => i.key)}::text[]) on conflict do nothing`;
  }
  const cleared = (prefix, current) => sql`delete from alert_sends where starts_with(key, ${prefix}) and key <> all(${current.map(i => i.key)}::text[])`;

  const rules = {
    async test() {
      if (!settings.test_requested_at) return;
      await deliver(settings.email, {
        subject: 'Glacier alerts are working', action: 'Open Glacier', url: link('/settings'),
        items: [{ title: 'This is a test', detail: 'You’ll hear from Glacier here when something needs you.' }],
      }, `${workspace}:test:${+settings.test_requested_at}`);
      await sql`update alert_settings set test_requested_at = null where test_requested_at = ${settings.test_requested_at}`;
    },
    async posts() {
      if (!settings.post_failed && !settings.post_live && !settings.channel_disconnected && !settings.queue_low) return;
      const [posts, signedOut] = await Promise.all([
        sql`select p.id, p.account_id, p.state, p.publish_at, p.caption, p.release_id, p.release_url, p.error, p.updated_at, a.name, a.platform,
            coalesce(v.script->>'title', v.narration->>'title') as title
          from posts p join accounts a on a.id = p.account_id left join videos v on v.id = p.video_id
          where p.publish_at between ${new Date(+now - 14 * DAY)} and ${new Date(+now + 2 * DAY)} order by p.publish_at, p.id`,
        sql`select id, name, platform from accounts where reconnect and not disabled and disconnected_at is null order by created_at, id`,
      ]);
      // The publisher marks a late post as failed itself. When it stops running, nothing else would say so.
      const stuck = p => p.state === 'queued' && p.publish_at < now - HOUR / 2 && p.publish_at > since;
      const recent = posts.filter(p => p.publish_at > since && p.publish_at <= now);
      const row = (p, detail) => ({ title: p.title || plain(p.caption) || 'Untitled post', detail, post: p });
      const where = p => `${p.name} on ${NAMES[p.platform]}, ${when.format(p.publish_at)}`;
      const released = p => p.state === 'published' || p.release_url || p.release_id;

      if (settings.post_failed) {
        // By when it failed, not when it was due: a platform can take a day to give up on a video.
        await alert(posts.filter(p => stuck(p) || p.state === 'failed' && !released(p) && p.updated_at > since).map(p => ({
          // A retry gets a new date, so a second failure is a new alert.
          key: `failed:${p.id}:${p.publish_at.toISOString()}`, ...row(p, `${where(p)}. ${plain(p.error ?? '') || (stuck(p) ? 'It is still waiting: check that the timer is running.' : 'No reason was recorded.')}`),
        })), {
          subject: items => items.length === 1
            ? `${NAMES[items[0].post.platform]} post failed for ${items[0].post.name}` : `${items.length} posts failed`,
          action: 'Review and retry',
          path: items => items.length === 1 ? `/publishing?post=${encodeURIComponent(items[0].post.id)}` : '/publishing?view=failed',
        });
      }
      if (settings.post_live) {
        await alert(recent.filter(released).map(p => ({ key: `live:${p.id}`, ...row(p, where(p)) })), {
          subject: items => `${plural(items.length, 'post')} went live`, action: 'Open Publishing', path: () => '/publishing',
        });
      }
      if (settings.channel_disconnected) {
        const broken = signedOut.map(c => {
          const queued = posts.filter(p => p.account_id === c.id && p.state === 'queued' && p.publish_at > now).length;
          return { key: `channel:${c.id}`, title: `${c.name} on ${NAMES[c.platform]}`,
            detail: queued ? `${plural(queued, 'post')} in the next 2 days can’t go out.` : 'New posts can’t go out.' };
        });
        await cleared('channel:', broken);
        await alert(broken, {
          subject: items => items.length === 1 ? `Reconnect ${items[0].title}` : `Reconnect ${items.length} channels`, action: 'Open Channels', path: () => '/channels',
        });
      }
      if (settings.queue_low) {
        // Automated brands make each video shortly before its slot, so an empty calendar is normal. They run out of topics.
        const brands = await sql`select n.id, coalesce(nullif(n.brand_name, ''), n.name) as name, cardinality(n.publish_times) as daily,
            array_agg(c.postiz_integration_id) as channels, bool_or(c.automated) and cardinality(n.publish_times) > 0 as automated,
            (select count(*)::int from tips t where t.niche_id = n.id and (t.status = 'approved' or (n.cloud_pilot_start is not null and t.status = 'draft'))
              and not exists (select 1 from videos v where v.tip_id = t.id and (v.pipeline_niche_id is not null
                or v.status in ('drafted', 'scheduled', 'published') or v.submission_started_at is not null))) as topics
          from niches n join channels c on c.niche_id = n.id where n.status = 'active' group by n.id`;
        const low = brands.flatMap(b => {
          const own = posts.filter(p => b.channels.includes(p.account_id));
          const key = `queue:${b.id}`;
          if (b.automated) return b.topics >= 2 * b.daily ? [] : { key, title: b.name, detail: `${plural(b.topics, 'topic')} left for ${plural(b.daily, 'post')} a day.` };
          // A brand that stopped posting two weeks ago is resting, not running out.
          if (!own.some(p => p.publish_at <= now) || own.some(p => p.state === 'queued' && p.publish_at > now)) return [];
          return { key, title: b.name, detail: 'Nothing is scheduled for the next 2 days.' };
        });
        await cleared('queue:', low);
        await alert(low, {
          subject: items => items.length === 1 ? `${items[0].title} is running out of posts` : `${items.length} brands are running out of posts`,
          action: 'Compose a post', path: () => '/publishing/new',
        });
      }
    },
    async videos() {
      if (!settings.video_failed) return;
      const failed = await sql`select v.id, v.updated_at, v.error, coalesce(v.script->>'title', v.narration->>'title', t.mistake) as title,
          coalesce(nullif(n.brand_name, ''), n.name) as brand
        from videos v join tips t on t.id = v.tip_id join niches n on n.id = t.niche_id where v.status = 'failed' and v.updated_at > ${since}`;
      await alert(failed.map(v => ({ key: `video:${v.id}:${+v.updated_at}`, id: v.id, title: v.title, detail: `${v.brand}. ${plain(v.error ?? '') || 'No reason was recorded.'}` })), {
        subject: items => items.length === 1 ? 'A video failed to finish' : `${items.length} videos failed to finish`,
        action: 'Open the video', path: items => items.length === 1 ? `/videos/${items[0].id}` : '/videos?status=failed',
      });
    },
    async comments() {
      if (!settings.comments_waiting) return;
      const local = new Intl.DateTimeFormat('sv-SE', { timeZone: ZONE, dateStyle: 'short', timeStyle: 'short' }).format(now);
      if (Number(local.slice(11, 13)) < 8) return;
      const waiting = await sql`select coalesce(nullif(n.brand_name, ''), n.name) as brand, count(*)::int as count
        from comments c join channels ch on ch.id = c.channel_id join niches n on n.id = ch.niche_id where c.state = 'review' and c.external_id is not null group by n.id order by 2 desc`;
      const total = waiting.reduce((sum, b) => sum + b.count, 0);
      await alert(waiting.map(b => ({ key: `comments:${local.slice(0, 10)}:${b.brand}`, title: b.brand, detail: `${plural(b.count, 'comment')} waiting` })), {
        subject: () => `${plural(total, 'comment')} need${total === 1 ? 's' : ''} a reply`, action: 'Open the inbox', path: () => '/comments?state=review',
      });
    },
  };
  // One provider being down must not silence the other alerts.
  let problem = null;
  for (const [name, rule] of Object.entries(rules)) {
    try {
      await rule();
    } catch (error) {
      console.error(`Alert check failed: ${name}`, error.message);
      problem ??= error.message.slice(0, 300);
    }
  }
  await sql`delete from alert_sends where sent_at < now() - interval '60 days' and not starts_with(key, 'channel:') and not starts_with(key, 'queue:')`;
  await sql`update alert_settings set checked_at = ${now}, error = ${problem}`;
}
