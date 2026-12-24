import 'server-only';
import { z } from 'zod';
import { loadReport } from '../app/analytics/report';
import { parseRange } from '../app/analytics/range';
import type { Offer } from './assistant-changes';
import { automation } from './automation';
import { channelLinks } from './channel-mapping';
import { ALERTS } from './alerts';
import type { Block, CommentItem, PostItem, Upload, VideoItem } from './chat';
import { accounts, commentControl, inbox, QUEUES, type Comment } from './comments';
import { costs } from './costs';
import { alertSettings, health, isOnline, library, postVideos, video, type Video } from './data';
import { platform, today, ZONE } from './format';
import { channels, excerpt, posts, recentReleases, released, settle, type Post } from './postiz';
import { studioData } from './studio';

const MAX_ROWS = 40;
const day = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE });
const moment = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const when = (date: Date | string) => moment.format(new Date(date));
const has = (text: string | null | undefined, part: string) => !!text?.toLowerCase().includes(part.toLowerCase());

export type Items = { posts: PostItem; videos: VideoItem; comments: CommentItem };
type Kind = keyof Items;
export type Found = { kind: Kind; item: Items[Kind] };

/** Names every item the model has seen in this chat, so it can point at one instead of copying its details. */
export class Refs {
  private items = new Map<string, Found>();
  private next = 1;

  constructor(blocks: Block[]) {
    for (const { type, items } of blocks) for (const item of items) {
      this.items.set(item.ref, { kind: type, item });
      this.next = Math.max(this.next, Number(item.ref.slice(1)) + 1);
    }
  }

  add<K extends Kind>(kind: K, item: Omit<Items[K], 'ref'>): Items[K] {
    const known = [...this.items.values()].find(e => e.kind === kind && e.item.id === item.id);
    const named = { ...item, ref: known?.item.ref ?? `${kind[0]}${this.next++}` } as Items[K];
    this.items.set(named.ref, { kind, item: named });
    return named;
  }

  find(ref: string): Found | undefined | Promise<Found | undefined> { return this.items.get(ref.trim()); }

  /** The items a [[posts:p1,p2]] marker names, or null when it names none we know. */
  block(kind: string, refs: string): Block | null {
    const items = refs.split(',').map(ref => this.items.get(ref.trim())).filter(e => e?.kind === kind).map(e => e!.item);
    return items.length ? { type: kind, items } as Block : null;
  }
}

/** Brands with their accounts, as the operator might name either. */
export async function directory() {
  const [connected, setup] = await Promise.all([settle(channels()), automation()]);
  const live = connected?.data ?? [];
  const links = channelLinks(live, setup.brands);
  return setup.brands.map(b => ({
    id: b.id, name: b.name, niche: b.niche, status: b.status,
    accounts: live.filter(c => links.get(c.id)?.brandId === b.id).map(c => ({ id: c.id, name: c.name, platform: platform(c.identifier).name })),
  }));
}
export type Directory = Awaited<ReturnType<typeof directory>>;

export const brandOf = (brands: Directory, name: string | null) => !name ? undefined
  : brands.find(b => [b.name, b.niche, ...b.accounts.map(a => a.name)].some(n => n.toLowerCase() === name.toLowerCase()))
    ?? brands.find(b => [b.name, b.niche, ...b.accounts.map(a => a.name)].some(n => has(n, name)));

export const state = (p: Post) => p.state === 'ERROR' && !released(p) ? 'Failed' : p.state === 'QUEUE' ? 'Scheduled' : p.state === 'DRAFT' ? 'Draft' : 'Published';

/** One item per video and time, like the calendar. */
export async function postItems(refs: Refs, list: Post[]) {
  const videos = list.length ? await settle(postVideos(list.map(p => p.id))) : null;
  const groups = Map.groupBy(list, p => `${videos?.get(p.id)?.id ?? p.group ?? p.id} ${p.publishDate}`);
  return [...groups.values()].map(group => {
    const [first] = group;
    const found = videos?.get(first.id);
    const open = group.find(p => state(p) === 'Failed') ?? first;
    return refs.add('posts', {
      id: first.id, at: first.publishDate, title: found?.title || excerpt(first.content).slice(0, 120) || 'Untitled post',
      account: [...new Set(group.map(p => p.integration.name))].join(', '), preview: found?.preview_url ?? null,
      href: `/publishing?post=${encodeURIComponent(open.id)}`,
      channels: group.map(p => ({ id: p.id, platform: p.integration.providerIdentifier, state: state(p), error: state(p) === 'Failed' ? p.error?.slice(0, 200) ?? null : null })),
    });
  });
}

export const videoItem = (v: Video) => ({ id: v.id, at: v.created_at.toISOString(), title: v.title ?? v.tip, brand: v.niche, status: v.status, preview: v.preview_url, href: `/videos/${v.id}` });

export const commentItem = (c: Comment) => ({
  id: c.id, at: c.occurred_at.toISOString(), title: c.title ?? 'Post', account: c.brand, platform: c.platform, body: c.body,
  reply: c.response, status: c.state, href: `/comments?edit=${c.id}`,
});

export const text = (description: string) => z.string().nullable().describe(description);
const BRAND = text('Brand, niche or account name. Null for all.');

/** `slots` are the free times already offered in this reply, so several videos don't land on the same one. */
export type Context = { refs: Refs; uploads: Map<string, Upload>; slots: Set<string>; brands: Directory; offer: (offer: Offer) => void };
export type Tool<T extends z.ZodObject> = { doing: string; did: string; about: string; input: T; run: (input: z.infer<T>, context: Context) => Promise<unknown> };
export const tool = <T extends z.ZodObject>(definition: Tool<T>) => definition;

export const TOOLS = {
  list_posts: tool({
    doing: 'Reading the schedule', did: 'Read the schedule',
    about: 'Scheduled, draft, published and failed social posts from 30 days ago to 30 days ahead. Dates are New York days, inclusive.',
    input: z.object({
      from: text('First day, YYYY-MM-DD. Null for no limit.'), to: text('Last day, YYYY-MM-DD. Null for no limit.'),
      state: z.enum(['Scheduled', 'Draft', 'Published', 'Failed']).nullable(), brand: BRAND, search: text('Words in the title. Null for any.'),
    }),
    async run({ from, to, state: wanted, brand, search }, { refs, brands }) {
      const { data } = await posts(today());
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const ids = match && new Set(match.accounts.map(a => a.id));
      const list = data.filter(p => {
        const date = day.format(new Date(p.publishDate));
        return (!from || date >= from) && (!to || date <= to) && (!ids || ids.has(p.integration.id)) && (!wanted || state(p) === wanted);
      }).sort((a, b) => Date.parse(a.publishDate) - Date.parse(b.publishDate));
      const items = (await postItems(refs, list)).filter(i => !search || has(i.title, search));
      // A long list keeps the rows nearest to now.
      const near = items.length <= MAX_ROWS ? items : [...items].sort((a, b) => Math.abs(Date.parse(a.at) - Date.now()) - Math.abs(Date.parse(b.at) - Date.now()))
        .slice(0, MAX_ROWS).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      return { total: items.length, posts: near.map(i => ({
        ref: i.ref, time: when(i.at), title: i.title, account: i.account, link: i.href,
        channels: i.channels.map(c => ({ platform: platform(c.platform).name, state: c.state, ...(c.error && { error: c.error }) })),
      })) };
    },
  }),
  list_videos: tool({
    doing: 'Looking through your videos', did: 'Looked through your videos',
    about: 'Generated videos, newest first, with counts per status.',
    input: z.object({
      status: z.enum(['generating', 'rendered', 'drafted', 'scheduled', 'published', 'failed']).nullable(),
      brand: BRAND, search: text('Words in the title or topic. Null for any.'), limit: z.number().int().describe('1 to 40'),
    }),
    async run({ status, brand, search, limit }, { refs, brands }) {
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const { list, counts } = await library({ q: search ?? undefined, status: status ?? undefined, brand: match?.id },
        Math.max(1, Math.min(limit, MAX_ROWS)), (await recentReleases()).map(p => p.id));
      return { counts: Object.fromEntries(counts), videos: list.map(v => {
        const item = refs.add('videos', videoItem(v));
        return { ref: item.ref, title: item.title, topic: v.tip, brand: v.niche, status: v.status, created: when(v.created_at), link: item.href,
          ...(v.status === 'generating' && { stage: v.stage, progress: v.progress }), ...(v.error && { error: v.error.slice(0, 200) }) };
      }) };
    },
  }),
  read_video: tool({
    doing: 'Reading the script', did: 'Read the script', about: 'One video in full: script, caption, stages and any error.',
    input: z.object({ ref: z.string().describe('A video ref from list_videos.') }),
    async run({ ref }, { refs }) {
      const found = await refs.find(ref);
      const row = found?.kind === 'videos' ? await video(found.item.id) : null;
      if (!row) return { error: 'Unknown video. Use list_videos first.' };
      return { title: row.title, topic: row.tip, brand: row.niche, status: row.status, error: row.error, seconds: row.duration_seconds,
        stages: row.stages.map(s => `${s.name}, ${when(s.at)}`), hook: row.script?.hook, caption: row.script?.caption, script: row.script?.beats.map(b => b.narration) };
    },
  }),
  list_comments: tool({
    doing: 'Reading comments', did: 'Read comments',
    about: 'Viewer comments with their suggested or sent replies, newest first. review means waiting for the operator.',
    input: z.object({ queue: z.enum(['review', 'issues', 'queued', 'all']), brand: BRAND, search: text('Words in the comment or video title. Null for any.') }),
    async run({ queue, brand, search }, { refs, brands }) {
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const [{ rows, count, total }, control] = await Promise.all([
        inbox({ states: QUEUES[queue], brand: match?.id, q: search ?? undefined, page: 1 }), commentControl(),
      ]);
      return { total, waiting: count(QUEUES.review), sending_paused: control.paused || control.comments, comments: rows.map(c => {
        const item = refs.add('comments', commentItem(c));
        return { ref: item.ref, viewer_wrote: c.body.slice(0, 500), video: c.title, brand: c.brand, platform: platform(c.platform).name, time: when(c.occurred_at),
          status: c.state, [c.state === 'review' ? 'suggested_reply' : 'reply']: c.response, link: item.href };
      }) };
    },
  }),
  read_analytics: tool({
    doing: 'Checking the numbers', did: 'Checked the numbers',
    about: 'Views, likes, comments, followers gained and engagement by brand and account, compared with the period before, plus the top posts. Days are UTC. Null means the platform has not reported it, not zero.',
    input: z.object({ from: text('First day, YYYY-MM-DD, up to a year back.'), to: text('Last day, YYYY-MM-DD. Null from and to give the last 30 days.') }),
    async run({ from, to }) {
      const report = await loadReport(parseRange({ from: from ?? undefined, to: to ?? undefined }, today()), today());
      if (!report) return { error: "Postiz can't be reached right now." };
      const round = (n: number | null) => n == null ? null : Math.round(n * 10) / 10;
      const row = (r: typeof report.total) => ({ views: r.views, views_change_percent: round(r.change), likes: r.likes, comments: r.comments,
        followers_gained: r.followers, engagement_percent: round(r.engagement), posts: r.posts });
      return { period: report.period, gaps: report.gaps, total: row(report.total), previous: report.previous,
        brands: report.brands.map(b => ({ brand: b.name, ...row(b) })),
        accounts: report.accounts.map(a => ({ account: a.name, platform: platform(a.identifier).name, brand: a.brand, trend: a.momentum, ...row(a) })),
        top_posts: [...report.videos].sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 10).map(v => ({
          title: v.title, account: report.accounts.find(a => a.id === v.channelId)?.name, platform: platform(report.accounts.find(a => a.id === v.channelId)?.identifier ?? '').name,
          published: when(v.date), views: v.views, likes: v.likes, comments: v.comments, link: v.href,
        })) };
    },
  }),
  read_costs: tool({
    doing: 'Adding up costs', did: 'Added up costs', about: 'Spend in US dollars by provider for one month, its forecast, cost per video, and recent monthly totals.',
    input: z.object({ month: text('YYYY-MM. Null for this month.') }),
    async run({ month }) {
      const { period, previous, columns } = await costs(month ?? undefined);
      return { month: period.key, spend: period.spend, forecast: period.forecast, videos_rendered: period.rendered, per_video: period.perVideo, previous_month: previous?.spend ?? null,
        providers: period.rows.map(r => ({ provider: r.label, usd: r.usd, basis: r.kind === 'unavailable' ? 'not counted, no bill found' : r.kind, forecast: r.forecast, detail: r.detail })),
        months: columns.map(c => ({ month: c.key, spend: c.spend })) };
    },
  }),
  read_health: tool({
    doing: 'Checking connections', did: 'Checked connections', about: 'Whether the video generator, social accounts and comment checks are working.',
    input: z.object({}),
    async run() {
      const [db, connected, replies] = await Promise.all([settle(health()), settle(channels()), settle(accounts())]);
      return {
        generator: db ? { local_worker_online: isOnline(db.lastSeen), running: db.running, stalled: db.stalled, failed_last_24h: db.failed, rendered_last_24h: db.rendered } : 'unknown',
        accounts: connected?.data.map(c => ({ account: c.name, platform: platform(c.identifier).name, status: c.disabled ? 'turned off in Postiz' : c.reconnectSuggested ? 'needs reconnecting' : 'connected' })) ?? "Postiz can't be reached",
        comment_checks: replies?.filter(a => a.mode !== 'off').map(a => ({ brand: a.brand, platform: platform(a.platform).name, last_checked: a.last_poll_at && when(a.last_poll_at), error: a.error })) ?? 'unknown',
      };
    },
  }),
  read_automation: tool({
    doing: 'Reading automation settings', did: 'Read automation settings', about: 'Automatic posting: daily New York times, approval, status, default caption, hashtags and accounts per brand, whether posting or comment sending is paused, and which email alerts are on.',
    input: z.object({}),
    async run(_, { brands }) {
      const [{ brands: setup, paused }, control, alerts] = await Promise.all([automation(), commentControl(), alertSettings()]);
      return { posting_paused: paused, comment_sending_paused: paused || control.comments,
        email_alerts: Object.fromEntries(ALERTS.map(a => [a.key, !!alerts?.[a.key]])), brands: setup.map(b => ({
        brand: b.name, status: b.status, times: b.times, needs_approval: b.approval_required, default_caption: b.default_caption, hashtags: b.hashtags,
        accounts: brands.find(d => d.id === b.id)?.accounts.map(a => ({ account: a.name, platform: a.platform, automated: b.channels.some(c => c.id === a.id && c.automated) })),
      })) };
    },
  }),
  list_topics: tool({
    doing: 'Looking through topics', did: 'Looked through topics', about: 'Approved topics for new videos, and scripts already requested by hand, with their ids for make_video. Topics come from the topic library; new ones cannot be added from the dashboard.',
    input: z.object({ search: text('Words in the topic. Null for any.'), brand: BRAND }),
    async run({ search, brand }, { brands }) {
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const { tips, drafts } = await studioData();
      const all = tips.filter(t => !match || t.niche === match.niche);
      const exact = all.filter(t => !search || has(t.mistake, search) || has(t.fix, search));
      const found = exact.length ? exact : all;
      return { total: found.length, ...(!exact.length && all.length && { note: 'No topic has those exact words. These are the others; pick the closest or say none fit.' }), topics: found.slice(0, MAX_ROWS).map(t => ({ id: t.id, brand: t.niche, topic: t.mistake, fix: t.fix })),
        requested_scripts: drafts.slice(0, 10).map(d => ({ id: d.id, topic: d.mistake, brand: d.niche, status: d.error ? 'script failed' : d.video_status ? `video ${d.video_status}` : d.narration ? 'script ready' : 'writing',
          error: d.error ?? d.video_error, title: d.narration?.title, script: d.narration?.beats.map(b => b.narration).join(' '), requested: when(d.created_at) })) };
    },
  }),
};
