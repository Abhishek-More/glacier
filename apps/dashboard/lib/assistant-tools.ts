import 'server-only';
import { z } from 'zod';
import { loadReport } from '../app/analytics/report';
import { loadInsights } from '../app/analytics/insights';
import { sources, type Report } from '../app/analytics/model';
import { MAX_DAYS, parseRange, shift, span, YOUTUBE } from '../app/analytics/range';
import type { Offer } from './assistant-changes';
import { forSale } from './billing';
import { brandSettings, postedVideos, type Brand } from './brands';
import { channelLinks } from './channel-mapping';
import { ALERTS } from './alerts';
import type { Block, CommentItem, PostItem, Upload, VideoItem } from './chat';
import { accounts, commentControl, inbox, PAGE_SIZE, QUEUES, sharedSettings, type Comment } from './comments';
import { costs } from './costs';
import { alertSettings, library, postVideos, video, type Video } from './data';
import { platform, postsOnly, today } from './format';
import { nativeSyncs, videoCounters } from './native-analytics';
import { channels, excerpt, postsBetween, postsById, postState, queueHealth, released, settle, timer, type Post } from './posts';
import { maintenanceHealth, storageSummary } from './people';
import { historyDays, planUsage } from './plan';
import { SENT_DRAFT } from './post-rules';
import { postsIn } from './publishing';
import type { Role } from './session';
import { tags } from './tags';
import { zone } from './zone';

const MAX_ROWS = 40;
/** Writes days and moments on the workspace's clock. */
export async function dates() {
  const timeZone = await zone();
  const day = new Intl.DateTimeFormat('en-CA', { timeZone });
  const parts = { timeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' } as const;
  const moment = new Intl.DateTimeFormat('en-US', parts), dated = new Intl.DateTimeFormat('en-US', { ...parts, year: 'numeric' }), year = day.format(new Date()).slice(0, 4);
  return { day: (date: Date | string) => day.format(new Date(date)), when: (date: Date | string) => (day.format(new Date(date)).startsWith(year) ? moment : dated).format(new Date(date)) };
}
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

  /** Async because AI apps' refs are looked up in the database. */
  async find(ref: string): Promise<Found | undefined> { return this.items.get(ref.trim()); }

  /** The items a [[posts:p1,p2]] marker names, or null when it names none we know. */
  block(kind: string, refs: string): Block | null {
    const items = refs.split(',').map(ref => this.items.get(ref.trim())).filter(e => e?.kind === kind).map(e => e!.item);
    return items.length ? { type: kind, items } as Block : null;
  }
}

/** Brands with their accounts, as the operator might name either. */
export async function directory() {
  const [connected, setup] = await Promise.all([settle(channels()), brandSettings()]);
  const live = connected ?? [];
  const links = channelLinks(live, setup);
  return setup.map(b => ({
    id: b.id, name: b.name, niche: b.niche,
    accounts: live.filter(c => links.get(c.id)?.brandId === b.id).map(c => ({ id: c.id, name: c.name, platform: platform(c.identifier).name })),
  }));
}
export type Directory = Awaited<ReturnType<typeof directory>>;

export const brandOf = (brands: Directory, name: string | null) => !name ? undefined
  : brands.find(b => [b.name, b.niche, ...b.accounts.map(a => a.name)].some(n => n.toLowerCase() === name.toLowerCase()))
    ?? brands.find(b => [b.name, b.niche, ...b.accounts.map(a => a.name)].some(n => has(n, name)));

export const state = (p: Post) => postState(p)[0];
/** Whether a brand's only channels are ones without comments and numbers. */
export const onlyPosts = ({ channels }: Brand) => channels.length > 0 && channels.every(c => postsOnly(c.platform));
export const NO_COMMENTS = 'This brand is only on TikTok, which has no comments in Glacier.';

/** One item per video and time, like the calendar. */
export async function postItems(refs: Refs, list: Post[]) {
  const videos = list.length ? await settle(postVideos(list.map(p => p.id))) : null;
  const groups = Map.groupBy(list, p => `${videos?.get(p.id)?.id ?? p.media} ${p.publishDate}`);
  return [...groups.values()].map(group => {
    const [first] = group;
    const found = videos?.get(first.id);
    const open = group.find(p => state(p) === 'Failed') ?? first;
    return refs.add('posts', {
      id: first.id, at: first.publishDate, title: found?.title || group.find(p => p.title)?.title || excerpt(first.content).slice(0, 120) || 'Untitled post',
      account: [...new Set(group.map(p => p.integration.name))].join(', '), preview: found?.preview_url ?? found?.thumbnail_url ?? null,
      href: `/publishing?post=${encodeURIComponent(open.id)}`,
      channels: group.map(p => ({ id: p.id, platform: p.integration.providerIdentifier, state: state(p), error: state(p) === 'Failed' ? p.error?.slice(0, 200) ?? null : null })),
    });
  });
}

export const videoItem = (v: Video) => ({ id: v.id, at: v.created_at.toISOString(), title: v.title ?? v.tip, brand: v.niche, status: v.status, preview: v.preview_url ?? v.thumbnail_url, href: `/videos/${v.id}` });

export const commentItem = (c: Comment) => ({
  id: c.id, at: c.occurred_at.toISOString(), title: c.title || 'Untitled post', account: c.brand, platform: c.platform, body: c.body,
  reply: c.response, status: c.state, href: `/comments?edit=${c.id}`,
});

export const text = (description: string) => z.string().nullable().describe(description);
const BRAND = text('Brand, niche or channel name. Null for all.');

/** The posts a listing covers: every draft or failed one when no days are given, otherwise the days, or 30 around today. Null if they can't be read or span over a year. */
async function postsFor(from: string | null, to: string | null, state: string | null) {
  if (!from && !to && state === 'Draft') return postsIn('DRAFT');
  if (!from && !to && state === 'Failed') return postsIn('ERROR');
  if ([from, to].some(day => day && !z.iso.date().safeParse(day).success)) return null;
  const now = today();
  const first = from ?? shift(to && to < now ? to : now, -30), last = to ?? shift(from && from > now ? from : now, 30);
  if (first > last || shift(first, 366) < last) return null;
  // A day more on each side, because these are UTC and the caller's days aren't.
  return postsBetween(`${shift(first, -1)}T00:00:00.000Z`, `${shift(last, 2)}T00:00:00.000Z`);
}

/** What read_analytics and its export filter by. */
export const REPORT = {
  from: text('First day, YYYY-MM-DD, up to two years back.'), to: text('Last day, YYYY-MM-DD. Null from and to give the last 30 days.'),
  brand: BRAND, platform: z.enum(['youtube', 'instagram', 'facebook']).nullable().describe('Null for all.'),
  tag: text('A post tag. Narrows posts only, not account totals. Null for all.'),
};
/** YouTube's numbers may not be added to another platform's, so without a platform there can be two reports: YouTube's, then the others'. */
export async function reportFor({ from, to, brand, platform: network, tag }: z.infer<z.ZodObject<typeof REPORT>>, brands: Directory) {
  const days = await historyDays();
  // Without this, the last 30 days would pass for the days that were asked for.
  if (days < MAX_DAYS && from && from <= shift(today(), -days)) return { error: `This plan shows the last ${days} days, from ${shift(today(), 1 - days)}.` };
  const match = brandOf(brands, brand);
  if (brand && !match) return { error: `No brand called ${brand}.` };
  const known = tag ? await tags() : [];
  const label = known.find(t => t.name.toLowerCase() === tag?.trim().toLowerCase());
  if (tag && !label) return { error: `No tag called ${tag}.${known.length ? ` There are: ${known.map(t => t.name).join(', ')}.` : ''}` };
  const load = (platforms: string[]) => loadReport(parseRange({ from: from ?? undefined, to: to ?? undefined }, today(), days), today(),
    { brands: match ? [match.id] : [], platforms, tag: label?.id ?? null });
  const first = await load(network ? [network] : []);
  const others = network || !first?.options.platforms.includes(YOUTUBE) ? [] : first.options.platforms.filter(key => key !== YOUTUBE);
  const second = others.length ? await load(others) : undefined;
  if (!first || second === null) return { error: "The numbers can't be loaded right now." };
  const reports = [first, ...second ? [second] : []].filter(r => r.accounts.length);
  // The report ignores a filter that names no connected account, which would pass off everything as the answer.
  if ((match && !first.filter.brands.length) || (network && !first.options.platforms.includes(network)) || !reports.length) return { error: 'No connected accounts match that.' };
  return { reports };
}
/** An answer for each of the reports, or the only one by itself. */
export async function apart<R extends Pick<Report, 'accounts'>>(reports: R[], answer: (report: R) => Promise<object>) {
  const [first, second] = await Promise.all(reports.map(answer));
  return second ? { youtube: first, other_platforms: second } : { platforms: sources(reports[0]), ...first };
}

/** `slots` are the free times already offered in this reply, so several videos don't land on the same one. */
export type Context = { refs: Refs; uploads: Map<string, Upload>; slots: Set<string>; brands: Directory; offer: (offer: Offer) => void };
/** `needs` is the least role that can confirm what the tool offers. runTool() refuses it to anyone else. */
export type Tool<T extends z.ZodObject> = { doing: string; did: string; about: string; needs?: Exclude<Role, 'viewer'>; input: T; run: (input: z.infer<T>, context: Context) => Promise<unknown> };
export const tool = <T extends z.ZodObject>(definition: Tool<T>) => definition;

export const TOOLS = {
  list_posts: tool({
    doing: 'Reading the schedule', did: 'Read the schedule',
    about: 'Scheduled, draft, published and failed social posts. One sent as a TikTok draft isn’t published: the operator finishes it in the TikTok app. Without days it covers 30 days either side of today, or every Draft or Failed post when that state is asked for. Days are in the workspace’s time zone, inclusive, and span up to a year.',
    input: z.object({
      from: text('First day, YYYY-MM-DD.'), to: text('Last day, YYYY-MM-DD.'),
      state: z.enum(['Scheduled', 'Draft', 'Publishing', 'Published', SENT_DRAFT, 'Failed']).nullable(), brand: BRAND, search: text('Words in the title. Null for any.'),
    }),
    async run({ from, to, state: wanted, brand, search }, { refs, brands }) {
      const [data, { day, when }] = await Promise.all([postsFor(from, to, wanted), dates()]);
      if (!data) return { error: 'Give days as YYYY-MM-DD, first day first, up to a year apart.' };
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const ids = match && new Set(match.accounts.map(a => a.id));
      const list = data.filter(p => {
        const date = day(p.publishDate);
        return (!from || date >= from) && (!to || date <= to) && (!ids || ids.has(p.integration.id)) && (!wanted || state(p) === wanted);
      }).sort((a, b) => Date.parse(a.publishDate) - Date.parse(b.publishDate));
      const items = (await postItems(refs, list)).filter(i => !search || has(i.title, search));
      // A long list keeps the rows nearest to now.
      const near = items.length <= MAX_ROWS ? items : [...items].sort((a, b) => Math.abs(Date.parse(a.at) - Date.now()) - Math.abs(Date.parse(b.at) - Date.now()))
        .slice(0, MAX_ROWS).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const waiting = new Set(data.filter(p => p.needsApproval).map(p => p.id));
      return { total: items.length, posts: near.map(i => ({
        ref: i.ref, time: when(i.at), title: i.title, account: i.account, link: i.href,
        channels: i.channels.map(c => ({ platform: platform(c.platform).name, state: c.state, ...(waiting.has(c.id) && { needs_approval: true }), ...(c.error && { error: c.error }) })),
      })) };
    },
  }),
  list_videos: tool({
    doing: 'Looking through your videos', did: 'Looked through your videos',
    about: 'Videos in the library, newest first, with counts per status.',
    input: z.object({
      status: z.enum(['rendered', 'drafted', 'scheduled', 'published']).nullable(),
      brand: BRAND, search: text('Words in the title or topic. Null for any.'), days: z.number().int().min(1).nullable().describe('Only videos made in the last so many days. Null for all.'),
      oldest_first: z.boolean().nullable(), limit: z.number().int().describe('1 to 40'),
    }),
    async run({ status, brand, search, days, oldest_first, limit }, { refs, brands }) {
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const { list, counts } = await library({ q: search ?? undefined, status: status ?? undefined, brand: match?.id, days: days ?? undefined, oldest: !!oldest_first },
        Math.max(1, Math.min(limit, MAX_ROWS)));
      const { when } = await dates();
      return { counts: Object.fromEntries(counts), videos: list.map(v => {
        const item = refs.add('videos', videoItem(v));
        return { ref: item.ref, title: item.title, topic: v.tip, brand: v.niche, status: v.status, created: when(v.created_at), link: item.href };
      }) };
    },
  }),
  read_video: tool({
    doing: 'Reading the script', did: 'Read the script', about: 'One video in full: script, caption and its posts with their all-time numbers.',
    input: z.object({ ref: z.string().describe('A video ref from list_videos.') }),
    async run({ ref }, { refs }) {
      const found = await refs.find(ref);
      const row = found?.kind === 'videos' ? await video(found.item.id) : null;
      if (!row) return { error: 'Unknown video. Use list_videos first.' };
      const [linked, { when }] = await Promise.all([row.post_ids.length ? postsById(row.post_ids) : [], dates()]);
      const counters = await videoCounters(linked.filter(released), linked.filter(p => !released(p)).map(p => p.id));
      return { posts: linked.map(p => {
        const n = counters.get(p.id);
        return { platform: platform(p.integration.providerIdentifier).name, state: state(p), time: when(p.publishDate), url: p.releaseURL, error: p.error, views: n?.views ?? null, likes: n?.likes ?? null, comments: n?.comments ?? null };
      }), title: row.title, topic: row.tip, brand: row.niche, status: row.status, seconds: row.duration_seconds, hook: row.script?.hook, caption: row.script?.caption, script: row.script?.beats.map(b => b.narration) };
    },
  }),
  list_comments: tool({
    doing: 'Reading comments', did: 'Read comments',
    about: 'Viewer comments with their suggested or sent replies, newest first. review means waiting for the operator.',
    input: z.object({ queue: z.enum(['review', 'issues', 'queued', 'all']), brand: BRAND, platform: z.enum(['youtube', 'instagram', 'facebook']).nullable().describe('Null for all.'),
      search: text('Words in the comment or video title. Null for any.'), page: z.number().int().min(1).nullable().describe(`${PAGE_SIZE} comments a page. Null for the first.`) }),
    async run({ queue, brand, platform: network, search, page: asked }, { refs, brands }) {
      const match = brandOf(brands, brand);
      if (brand && !match) return { error: `No brand called ${brand}.` };
      const wanted = asked ?? 1;
      const [{ rows, count, total }, control, { when }] = await Promise.all([
        inbox({ states: QUEUES[queue], brand: match?.id, platform: network ?? undefined, q: search ?? undefined, page: wanted }), commentControl(), dates(),
      ]);
      return { total, page: wanted, pages: Math.ceil(total / PAGE_SIZE), waiting: count(QUEUES.review), sending_paused: control.paused, comments: rows.slice((wanted - 1) * PAGE_SIZE, wanted * PAGE_SIZE).map(c => {
        const item = refs.add('comments', commentItem(c));
        return { ref: item.ref, viewer_wrote: c.body.slice(0, 500), video: c.title, brand: c.brand, platform: platform(c.platform).name, time: when(c.occurred_at),
          status: c.state, [c.state === 'review' ? 'suggested_reply' : 'reply']: c.response, ...(c.error && { error: c.error }), link: item.href };
      }) };
    },
  }),
  read_analytics: tool({
    doing: 'Checking the numbers', did: 'Checked the numbers',
    about: 'Views, likes, comments, followers and engagement by brand and account, compared with the period before, plus the top posts with their all-time numbers, how tags compare, the best hours to post and what stands out. YouTube is answered apart from the other platforms: never add its numbers to theirs. Glacier works out engagement, trend, best_times and takeaways itself, so call them Glacier’s, never YouTube’s. Days are UTC. Totals include today so far, but views_change_percent and the previous views, likes, comments, followers and engagement leave it out until it is over. Null means the platform has not reported it, not zero.',
    input: z.object(REPORT),
    async run(input, { brands }) {
      const { reports, error } = await reportFor(input, brands);
      if (!reports) return { error };
      const { when } = await dates();
      const round = (n: number | null) => n == null ? null : Math.round(n * 10) / 10;
      const row = (r: Report['total']) => ({ views: r.views, views_change_percent: round(r.change), likes: r.likes, comments: r.comments,
        followers_gained: r.followers, followers_lost: r.lost, followers_total: r.total, engagement_percent: round(r.engagement), posts: r.posts });
      return apart(reports, async report => {
        const insights = await settle(loadInsights(report, today()));
        const { previous, youtube } = report;
        return { period: report.period, compared_with: report.range.compare && span(report.range.compare), gaps: report.gaps, total: row(report.total),
          previous: { views: previous.views, likes: previous.likes, comments: previous.comments, followers_gained: previous.followers, engagement_percent: round(previous.engagement), posts: previous.posts },
          ...(youtube && { shares: youtube.now.shares, watch_minutes: youtube.now.minutes, average_view_seconds: round(youtube.now.seconds) }),
          brands: report.brands.map(b => ({ brand: b.name, ...row(b) })),
          accounts: report.accounts.map(a => ({ account: a.name, platform: platform(a.identifier).name, brand: a.brand, trend: a.momentum, ...row(a) })),
          top_posts: report.posts.toSorted((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, 10).map(p => {
            const account = report.accounts.find(a => a.id === p.channelId);
            return { title: p.title, account: account?.name, platform: platform(account?.identifier ?? '').name, published: when(new Date(p.at)), link: p.library ?? p.url, posted_with_glacier: !p.outside,
              tags: p.tags.map(id => report.options.tags.find(t => t.id === id)?.name), views: p.views, likes: p.likes, comments: p.comments, engagement_percent: round(p.engagement),
              shares: p.shares, saves: p.saves, reach: p.reach, follows: p.follows, watch_seconds: p.watch, average_watch_seconds: round(p.average), average_percent_viewed: round(p.percent), skip_rate_percent: round(p.skip) };
          }),
          tags: report.tags.map(t => ({ tag: t.name, posts: t.posts, median_views: t.typical, engagement_percent: round(t.engagement), median_percent_viewed: round(t.percent) })),
          best_times: insights && { clock: insights.times.zone, posts_needed: insights.times.needs, brands: insights.times.brands.map(b => ({ brand: b.name, posts: b.posts,
            hours: b.times.map(t => ({ hour: t.time, more_views_percent: Math.round(100 * (t.lift - 1)), posts: t.posts })) })) },
          takeaways: insights?.takeaways.map(t => `${t.title}. ${t.detail}`) };
      });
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
    doing: 'Checking connections', did: 'Checked connections', about: 'The workspace’s plan with its limits and how much is used, the plans its owner can buy in Settings, upload storage, and whether publishing, the social accounts, comment checks and analytics are working. While publishing is stopped, nothing scheduled goes out.',
    input: z.object({}),
    async run() {
      const [clock, connected, replies, synced, { when }, queue] = await Promise.all([settle(timer()), settle(channels()), settle(accounts()), settle(nativeSyncs()), dates(), settle(queueHealth())]);
      return {
        plan: await settle(planUsage()), plans_for_sale: forSale(),
        storage_bytes: await settle(storageSummary()),
        maintenance: await settle(maintenanceHealth()),
        queue: queue && { due: queue.due, oldest_due_seconds: queue.oldest_seconds, retrying: queue.retrying,
          published_last_24h: queue.live, failed_last_24h: queue.failed, rate_limited_channels: queue.limited, channels_with_sync_errors: queue.sync_errors },
        publishing: clock ? { status: clock.stopped ? 'stopped' : 'working', last_checked: clock.last && when(clock.last) } : 'unknown',
        analytics: synced?.accounts.map(a => ({ account: connected?.find(c => c.id === a.id)?.name, platform: platform(a.platform).name, last_updated: when(a.synced) })) ?? 'unknown',
        accounts: connected?.map(c => ({ account: c.name, platform: platform(c.identifier).name, status: c.disabled ? 'turned off' : c.reconnect ? 'needs reconnecting' : 'connected' })) ?? 'unknown',
        comment_checks: replies?.filter(a => a.mode !== 'off').map(a => ({ brand: a.brand, platform: platform(a.platform).name, last_checked: a.last_poll_at && when(a.last_poll_at), error: a.error })) ?? 'unknown',
      };
    },
  }),
  read_brands: tool({
    doing: 'Reading brand settings', did: 'Read brand settings', about: "Each brand's accounts, default caption, hashtags, usual posting times in the workspace’s time zone and comment settings, which all of its channels share, plus whether comments are paused everywhere, which stops both loading and sending them, and which email alerts are on. videos_posted is how many videos have been posted through Glacier, over all time, on the channels the brand has now. A video counts once, however many channels it went out on or times it repeated, and not for a TikTok draft. Null means it couldn’t be read.",
    input: z.object({}),
    async run(_, { brands }) {
      const [setup, control, alerts, comments, posted] = await Promise.all([brandSettings(), commentControl(), alertSettings(), accounts(), settle(postedVideos())]);
      const settingsOf = (brand: Brand) => {
        const shared = sharedSettings(comments.filter(a => a.brand_id === brand.id));
        if (!shared) return onlyPosts(brand) ? NO_COMMENTS : 'not set up yet';
        return shared.same ? { sending: shared.mode === 'shadow' ? 'preview' : shared.mode, first_comment: shared.first, automatic_replies: shared.replies, daily_limit: shared.limit } : 'its channels still differ';
      };
      return { comment_sending_paused: control.paused,
        email_alerts: Object.fromEntries(ALERTS.map(a => [a.key, !!alerts?.[a.key]])), brands: setup.map(b => ({
        brand: b.name, videos_posted: posted && (posted.get(b.id) ?? 0), comments: settingsOf(b), link: `/brands/${b.id}`, times: b.times, default_caption: b.default_caption, hashtags: b.hashtags,
        accounts: brands.find(d => d.id === b.id)?.accounts.map(a => ({ account: a.name, platform: a.platform })),
      })) };
    },
  }),
};
