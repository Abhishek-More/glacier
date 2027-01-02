import { createHash } from 'node:crypto';
import { and, between, count, desc, eq, getColumns, inArray, isNotNull, isNull, notInArray, reason, sql, within } from '@glacier/database';
import { accounts, alert_sends, alert_settings, channels, comments, niches, posts, videos, workspaces } from '@glacier/database/schema';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const BRAND = sql`coalesce(nullif(${niches.brand_name}, ''), ${niches.name})`;
const NAMES = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };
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

/**
 * One pass over every workspace that asked for emails, longest waiting first. Starts none after `until` (ms).
 * `deliver(to, message, id)` is replaceable for tests.
 */
export async function alerts(db, { until = Infinity, ...options } = {}) {
  for (const { workspace_id } of await db.select({ workspace_id: alert_settings.workspace_id }).from(alert_settings).orderBy(sql`${alert_settings.checked_at} nulls first`)) {
    if (Date.now() > until) return;
    // Each query runs limited to the workspace, so nobody is emailed about someone else's posts.
    const run = query => within(db, workspace_id, null, query);
    await check(run, workspace_id, options).catch(error => console.error('Alert check failed for a workspace', reason(error)));
  }
}

/** Every rule for one workspace. Each problem is emailed once; `ongoing` ones can be emailed again after they clear. */
async function check(run, workspace, { now = new Date(), deliver = send }) {
  const [settings] = await run(tx => tx.select({ ...getColumns(alert_settings), time_zone: workspaces.time_zone })
    .from(alert_settings).innerJoin(workspaces, eq(workspaces.id, alert_settings.workspace_id)));
  const when = new Intl.DateTimeFormat('en-US', { timeZone: settings.time_zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const since = new Date(Math.max(+settings.created_at, +now - DAY));
  const link = path => new URL(path, settings.url).href;

  /** Sends one email for the items that have not been sent yet. `subject(items)` sees only those. */
  async function alert(items, { subject, action, path }) {
    if (!items.length) return;
    const keys = items.map(i => i.key);
    const sent = new Set((await run(tx => tx.select({ key: alert_sends.key }).from(alert_sends).where(inArray(alert_sends.key, keys)))).map(r => r.key));
    const fresh = items.filter(i => !sent.has(i.key));
    if (!fresh.length) return;
    // `since` tells a problem that came back apart from one that is being sent again.
    await deliver(settings.email, { subject: subject(fresh), items: fresh, action, url: link(path(fresh)) }, `${workspace}:${fresh.map(i => i.since ? `${i.key}:${+i.since}` : i.key).sort().join()}`);
    await run(tx => tx.insert(alert_sends).values(fresh.map(({ key }) => ({ key }))).onConflictDoNothing());
  }
  const cleared = (prefix, current) => run(tx => tx.delete(alert_sends)
    .where(and(sql`starts_with(${alert_sends.key}, ${prefix})`, notInArray(alert_sends.key, current.map(i => i.key)))));

  const rules = {
    async test() {
      if (!settings.test_requested_at) return;
      await deliver(settings.email, {
        subject: 'Glacier alerts are working', action: 'Open Glacier', url: link('/settings'),
        items: [{ title: 'This is a test', detail: 'You’ll hear from Glacier here when something needs you.' }],
      }, `${workspace}:test:${+settings.test_requested_at}`);
      await run(tx => tx.update(alert_settings).set({ test_requested_at: null }).where(eq(alert_settings.test_requested_at, settings.test_requested_at)));
    },
    async posts() {
      if (!settings.post_failed && !settings.post_live && !settings.channel_disconnected && !settings.queue_low) return;
      const [nearby, signedOut] = await Promise.all([
        run(tx => tx.select({
          id: posts.id, account_id: posts.account_id, state: posts.state, publish_at: posts.publish_at, caption: posts.caption, release_id: posts.release_id,
          release_url: posts.release_url, error: posts.error, options: posts.options, updated_at: posts.updated_at, name: accounts.name, platform: accounts.platform,
          title: sql`coalesce(${videos.script}->>'title', ${videos.narration}->>'title')`,
        }).from(posts).innerJoin(accounts, eq(accounts.id, posts.account_id)).leftJoin(videos, eq(videos.id, posts.video_id))
          .where(between(posts.publish_at, new Date(+now - 14 * DAY), new Date(+now + 2 * DAY))).orderBy(posts.publish_at, posts.id)),
        run(tx => tx.select({ id: accounts.id, name: accounts.name, platform: accounts.platform, updated_at: accounts.updated_at }).from(accounts)
          .where(and(eq(accounts.reconnect, true), eq(accounts.disabled, false), isNull(accounts.disconnected_at))).orderBy(accounts.created_at, accounts.id)),
      ]);
      // The publisher marks a late post as failed itself. When it stops running, nothing else would say so.
      const stuck = p => p.state === 'queued' && p.publish_at < now - HOUR / 2 && p.publish_at > since;
      const recent = nearby.filter(p => p.publish_at > since && p.publish_at <= now);
      const row = (p, detail) => ({ title: p.title || plain(p.caption) || 'Untitled post', detail, post: p });
      const where = p => `${p.name} on ${NAMES[p.platform]}, ${when.format(p.publish_at)}`;
      const released = p => p.state === 'published' || p.release_url || p.release_id;
      // Only sent to the TikTok app, where a person still has to post it.
      const unfinished = p => p.platform === 'tiktok' && !p.options.tiktok;

      if (settings.post_failed) {
        // By when it failed, not when it was due: a platform can take a day to give up on a video.
        await alert(nearby.filter(p => stuck(p) || p.state === 'failed' && !released(p) && p.updated_at > since).map(p => ({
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
        await alert(recent.filter(released).map(p => ({ key: `live:${p.id}`,
          ...row(p, unfinished(p) ? `${where(p)}. Waiting in the TikTok app to be finished. ${p.error ?? ''}`.trim() : where(p)) })), {
          subject: items => {
            const drafts = items.filter(i => unfinished(i.post)).length, live = items.length - drafts;
            return [live && `${plural(live, 'post')} went live`, drafts && `${plural(drafts, 'TikTok draft')} ${drafts === 1 ? 'is' : 'are'} waiting for you`].filter(Boolean).join(' and ');
          },
          action: 'Open Publishing', path: () => '/publishing',
        });
      }
      if (settings.channel_disconnected) {
        const broken = signedOut.map(c => {
          const queued = nearby.filter(p => p.account_id === c.id && p.state === 'queued' && p.publish_at > now).length;
          return { key: `channel:${c.id}`, since: c.updated_at, title: `${c.name} on ${NAMES[c.platform]}`,
            detail: queued ? `${plural(queued, 'post')} in the next 2 days can’t go out.` : 'New posts can’t go out.' };
        });
        await cleared('channel:', broken);
        await alert(broken, {
          subject: items => items.length === 1 ? `Reconnect ${items[0].title}` : `Reconnect ${items.length} channels`, action: 'Open Brands', path: () => '/brands',
        });
      }
      if (settings.queue_low) {
        const brands = await run(tx => tx.select({ id: niches.id, name: BRAND, channels: sql`array_agg(${channels.integration_id})` })
          .from(niches).innerJoin(channels, eq(channels.niche_id, niches.id)).groupBy(niches.id));
        const low = brands.flatMap(b => {
          const own = nearby.filter(p => b.channels.includes(p.account_id));
          // A brand that stopped posting two weeks ago is resting, not running out.
          if (!own.some(p => p.publish_at <= now) || own.some(p => p.state === 'queued' && p.publish_at > now)) return [];
          return { key: `queue:${b.id}`, title: b.name, detail: 'Nothing is scheduled for the next 2 days.' };
        });
        await cleared('queue:', low);
        await alert(low, {
          subject: items => items.length === 1 ? `${items[0].title} is running out of posts` : `${items.length} brands are running out of posts`,
          action: 'Compose a post', path: () => '/publishing/new',
        });
      }
    },
    async comments() {
      if (!settings.comments_waiting) return;
      const local = new Intl.DateTimeFormat('sv-SE', { timeZone: settings.time_zone, dateStyle: 'short', timeStyle: 'short' }).format(now);
      if (Number(local.slice(11, 13)) < 8) return;
      const waiting = await run(tx => tx.select({ brand: BRAND, count: count() }).from(comments)
        .innerJoin(channels, eq(channels.id, comments.channel_id)).innerJoin(niches, eq(niches.id, channels.niche_id))
        .where(and(eq(comments.state, 'review'), isNotNull(comments.external_id))).groupBy(niches.id).orderBy(desc(count())));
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
      console.error(`Alert check failed: ${name}`, reason(error));
      problem ??= reason(error).slice(0, 300);
    }
  }
  await run(tx => tx.delete(alert_sends).where(sql`${alert_sends.sent_at} < now() - interval '60 days'
    and not starts_with(${alert_sends.key}, 'channel:') and not starts_with(${alert_sends.key}, 'queue:')`));
  await run(tx => tx.update(alert_settings).set({ checked_at: now, error: problem }));
}
