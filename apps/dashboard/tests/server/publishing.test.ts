// What may be posted where, by whom, how much of it a plan allows, and how a plan is paid for.
import { randomUUID } from 'node:crypto';
import { PLANS, type Plan } from '@glacier/database/plans';
import Stripe from 'stripe';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { parseRange } from '../../app/analytics/range';
import { GET as comeBack } from '../../app/billing/return/route';
import { POST as webhook } from '../../app/billing/webhook/route';
import { createBrand, moveChannel } from '../../app/brands/actions';
import { decide } from '../../app/chat-actions';
import { changePost, changePosts, saveVideo } from '../../app/publishing/actions';
import { videoState } from '../../app/publishing/model';
import { publish } from '../../app/publishing/new/actions';
import { addTeammate, changePlan, manageBilling, removePerson, subscribe } from '../../app/settings/actions';
import { memberOf } from '../../lib/auth';
import { ALL, runTool, save } from '../../lib/assistant';
import type { Offer } from '../../lib/assistant-changes';
import { directory, postItems, Refs } from '../../lib/assistant-tools';
import { forSale } from '../../lib/billing';
import { postedVideos } from '../../lib/brands';
import type { Upload } from '../../lib/chat';
import { library } from '../../lib/data';
import { CHANGES } from '../../lib/mcp-tools';
import { historyDays, planUsage } from '../../lib/plan';
import type { TikTok } from '../../lib/post-rules';
import { postsById, postStatus, publishedById, publishedPosts } from '../../lib/posts';
import type { PublishRequest } from '../../lib/publish';
import type { Role } from '../../lib/session';
import { as, brand, db, team, type Person } from './people';

let ours: Record<Role, Person>, theirs: Record<Role, Person>, crux: Awaited<ReturnType<typeof brand>>, paddle: typeof crux, foreign: typeof crux;
beforeAll(async () => {
  [ours, theirs] = [await team('ours'), await team('theirs')];
  [crux, paddle, foreign] = [await brand(ours.owner, 'crux'), await brand(ours.owner, 'paddle'), await brand(theirs.owner, 'foreign')];
});

const request = (more: Partial<PublishRequest> = {}): PublishRequest => ({
  requestId: randomUUID(), source: { uploadId: crux.upload }, brandId: crux.id, type: 'now', date: new Date().toISOString(),
  destinations: [{ id: crux.channel, title: 'A title', caption: 'A caption', hashtags: '', visibility: 'public' }], ...more,
});
type Row = { id: string; account_id: string; state: string; needs_approval: boolean; caption: string; publish_at: Date; version: string };
const posts = (requestId: string) => db<Row[]>`select id, account_id, state, needs_approval, caption, publish_at, xmin::text as version from posts where request_id = ${requestId}`;
/** Posts as `who` and returns the row. */
async function post(who: Person, more?: Partial<PublishRequest>) {
  const input = request(more), result = await as(who, () => publish(input));
  expect(result).toMatchObject({ ok: true });
  const [row] = await posts(input.requestId);
  return row;
}
const change = (who: Person, row: Row, operation: 'publish' | 'schedule' | 'cancel' | 'draft', more = {}) =>
  as(who, () => changePost({ id: row.id, version: row.version, date: row.publish_at.toISOString(), operation, ...more }));
const again = async ({ id }: Row) => (await db<Row[]>`select id, state, needs_approval, caption, publish_at, xmin::text as version from posts where id = ${id}`)[0];

test('an editor’s post is queued for the channel they chose', async () => {
  expect(await post(ours.editor)).toMatchObject({ account_id: crux.channel, state: 'queued', needs_approval: false, caption: 'A caption' });
});

test('a contributor’s post waits for approval, whatever they asked for', async () => {
  for (const type of ['now', 'schedule', 'draft'] as const) {
    const row = await post(ours.contributor, { type, date: new Date(Date.now() + 3_600_000).toISOString() });
    expect(row).toMatchObject({ state: 'draft', needs_approval: true });
  }
});

test('a contributor can’t approve a post, and an editor can', async () => {
  const row = await post(ours.contributor);
  expect(await change(ours.contributor, row, 'publish')).toMatchObject({ ok: false });
  const edit = { posts: [{ id: row.id, version: row.version }], schedule: true, at: new Date(Date.now() + 3_600_000).toISOString() };
  const words = { title: 'A title', caption: 'Changed', visibility: 'public' as const, madeWithAi: false, options: {} };
  expect(await as(ours.contributor, () => saveVideo({ ...edit, posts: [{ ...edit.posts[0], words }] }))).toMatchObject({ ok: false });
  expect(await again(row)).toMatchObject({ state: 'draft', needs_approval: true, caption: 'A caption' });
  expect(await change(ours.editor, row, 'publish')).toMatchObject({ ok: true });
  expect(await again(row)).toMatchObject({ state: 'queued', needs_approval: false });
});

test('a contributor can’t touch someone else’s post, or their own once it’s approved', async () => {
  const row = await post(ours.editor), own = await post(ours.contributor);
  expect(await change(ours.contributor, row, 'cancel')).toMatchObject({ ok: false });
  await change(ours.editor, own, 'publish');
  expect(await change(ours.contributor, await again(own), 'cancel')).toMatchObject({ ok: false });
  expect(await again(row)).toBeTruthy();
  expect(await again(own)).toBeTruthy();
});

test('approving needs the version the editor looked at', async () => {
  const row = await post(ours.contributor);
  await db`update posts set caption = 'Changed since' where id = ${row.id}`;
  expect(await change(ours.editor, row, 'publish')).toMatchObject({ ok: false });
  expect(await change(ours.editor, row, 'publish', { version: undefined })).toMatchObject({ ok: false });
  expect(await again(row)).toMatchObject({ state: 'draft', needs_approval: true });
});

test('sending the same request again adds nothing', async () => {
  const input = request();
  const results = await Promise.all([1, 2, 3].map(() => as(ours.editor, () => publish(input))));
  expect(results.filter(r => r.ok)).toHaveLength(1);
  expect(await posts(input.requestId)).toHaveLength(1);
});

test('a post can’t go to another brand’s channel or use another workspace’s channel or video', async () => {
  const to = (id: string) => [{ ...request().destinations[0], id }];
  for (const wrong of [
    { destinations: to(paddle.channel) }, { brandId: paddle.id }, { brandId: null }, { destinations: to(foreign.channel) },
    { destinations: to(foreign.channel), brandId: foreign.id }, { source: { uploadId: foreign.upload } }, { destinations: [...to(crux.channel), ...to(paddle.channel)] },
  ]) {
    const input = request(wrong);
    expect(await as(ours.owner, () => publish(input)), JSON.stringify(wrong)).toMatchObject({ ok: false });
    expect(await posts(input.requestId)).toHaveLength(0);
  }
});

test('nobody can change another workspace’s post', async () => {
  const row = await post(ours.editor);
  for (const operation of ['publish', 'draft', 'cancel'] as const) expect(await change(theirs.owner, row, operation)).toMatchObject({ ok: false });
  expect(await again(row)).toMatchObject({ state: 'queued', version: row.version });
});

test('a post that is going out can’t be changed', async () => {
  const row = await post(ours.editor);
  await db`update posts set state = 'publishing' where id = ${row.id}`;
  const current = await again(row);
  for (const operation of ['publish', 'draft', 'cancel'] as const) expect(await change(ours.owner, current, operation)).toMatchObject({ ok: false });
  expect(await again(row)).toMatchObject({ state: 'publishing' });
});

describe('TikTok', () => {
  const DIRECT: TikTok = { privacy: 'PUBLIC_TO_EVERYONE', comments: true, promotes: ['self'] };
  const UNFINISHED: [TikTok, string][] = [
    [{ privacy: '' }, 'Choose who can see this'], [{ ...DIRECT, promotes: [] }, 'Say whether this promotes'], [{ privacy: 'SELF_ONLY', promotes: ['partner'] }, 'paid partnerships'],
  ];
  type Stored = Row & { options: { tiktok?: TikTok } };

  /** A brand on YouTube and TikTok, with a video to post. */
  async function onTikTok(name: string) {
    const own = await brand(ours.owner, name);
    const [{ id: tiktok }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${ours.owner.workspace}, 'tiktok', ${name}, ${name}) returning id`;
    await db`insert into channels (niche_id, platform, integration_id) values (${own.id}, 'tiktok', ${tiktok})`;
    const rows = () => db<Stored[]>`select id, account_id, state, needs_approval, caption, options, publish_at, xmin::text as version from posts where account_id = ${tiktok} order by created_at, id`;
    const send = (who: Person, choice?: TikTok, more: Partial<PublishRequest> = {}) => as(who, () => publish(request({
      source: { uploadId: own.upload }, brandId: own.id, destinations: [{ ...request().destinations[0], id: tiktok, title: '', ...(choice && { options: { tiktok: choice } }) }], ...more,
    })));
    return { ...own, tiktok: tiktok as string, rows, send };
  }
  const words = { title: '', caption: 'Changed', visibility: 'public' as const, madeWithAi: false };

  test('a video is sent as a draft, unless a person chose how to post it', async () => {
    const { send, rows, tiktok, channel } = await onTikTok('choosing');
    expect(await send(ours.editor)).toMatchObject({ ok: true });
    // The choice is only kept with the TikTok post.
    const both = [tiktok, channel].map(id => ({ ...request().destinations[0], id, options: { tiktok: DIRECT } }));
    expect(await send(ours.editor, undefined, { destinations: both })).toMatchObject({ ok: true });
    expect((await rows()).map(r => r.options)).toEqual([{}, { tiktok: DIRECT }]);
    expect((await db`select options from posts where account_id = ${channel}`).map(r => r.options)).toEqual([{}]);
  });

  test('an unfinished choice is refused, for a new post and a saved one', async () => {
    const { send, rows } = await onTikTok('unfinished');
    for (const [choice, why] of UNFINISHED) expect(await send(ours.editor, choice)).toMatchObject({ ok: false, message: expect.stringContaining(why) });
    expect(await rows()).toHaveLength(0);
    await send(ours.editor);
    const [{ id, version }] = await rows();
    for (const [choice, why] of UNFINISHED) {
      expect(await as(ours.editor, () => saveVideo({ posts: [{ id, version, words: { ...words, options: { tiktok: choice } } }] }))).toMatchObject({ ok: false, message: expect.stringContaining(why) });
    }
    expect(await rows()).toMatchObject([{ version, caption: 'A caption', options: {} }]);
  });

  test('a contributor’s direct post waits for approval', async () => {
    const { send, rows } = await onTikTok('approving');
    expect(await send(ours.contributor, DIRECT)).toMatchObject({ ok: true });
    const [row] = await rows();
    expect(row).toMatchObject({ state: 'draft', needs_approval: true, options: { tiktok: DIRECT } });
    expect(await change(ours.contributor, row, 'publish')).toMatchObject({ ok: false });
    expect(await change(ours.editor, row, 'publish')).toMatchObject({ ok: true });
    expect(await rows()).toMatchObject([{ state: 'queued', needs_approval: false, options: { tiktok: DIRECT } }]);
  });

  test('a saved post can change from a draft to a direct post and back', async () => {
    const { send, rows } = await onTikTok('switching');
    await send(ours.editor);
    for (const options of [{ tiktok: DIRECT }, {}]) {
      const [{ id, version }] = await rows();
      expect(await as(ours.editor, () => saveVideo({ posts: [{ id, version, words: { ...words, options } }] }))).toMatchObject({ ok: true });
      expect((await rows())[0].options).toEqual(options);
    }
  });

  test('a draft that was sent isn’t published, and a direct post is', async () => {
    const { id: brandId, tiktok, send, rows } = await onTikTok('counting');
    await send(ours.editor);
    await send(ours.editor, DIRECT);
    await db`update posts set state = 'published' where account_id = ${tiktok}`;
    const stored = await rows(), draft = stored.find(r => !r.options.tiktok)!, direct = stored.find(r => r.options.tiktok)!;
    const [from, to] = [-1, 1].map(days => new Date(Date.now() + days * 86_400_000));
    await as(ours.viewer, async () => {
      const [sent] = await postsById([draft.id]), [out] = await postsById([direct.id]);
      expect([sent, out].map(p => postStatus(p)[0])).toEqual(['Sent as a TikTok draft', 'Published']);
      expect([videoState([sent]), videoState([sent, out])]).toEqual(['sent', 'live']);
      expect((await publishedById([draft.id, direct.id])).map(p => p.id)).toEqual([direct.id]);
      expect((await publishedPosts([tiktok], from, to)).map(p => p.id)).toEqual([direct.id]);
      expect((await postedVideos()).get(brandId)).toBe(1);
    });
    await db`delete from posts where id = ${direct.id}`;
    expect((await as(ours.viewer, postedVideos)).has(brandId)).toBe(false);
  });

  test('a visitor’s demo still knows which videos are published', async () => {
    expect((await library({}, 1)).counts.get('published')).toBeGreaterThan(0);
  });

  /** Asks for a change the way the chat's model or an AI app does, and confirms it. */
  const ask = (name: 'post_video' | 'edit_post', args: object, tools: typeof ALL | typeof CHANGES, refs: Refs, uploads = new Map<string, Upload>()) => as(ours.editor, async () => {
    const offers: Offer[] = [];
    const all = { ...Object.fromEntries(Object.keys(CHANGES[name].input.shape).map(key => [key, null])), ...args };
    const answer = await runTool(name, JSON.stringify(all), { refs, uploads, slots: new Set(), brands: await directory(), offer: offer => { offers.push(offer); } }, tools);
    expect(offers, JSON.stringify(answer)).toHaveLength(1);
    const { cards: [{ id, view }] } = await save(null, offers);
    expect(await decide({ id, choice: 'confirm' })).toMatchObject({ state: 'done' });
    return view;
  });

  test('the chat and AI apps only send drafts, whatever they ask for', async () => {
    for (const [name, tools] of [['chatting', ALL], ['connected', CHANGES]] as const) {
      const { upload, rows } = await onTikTok(name), ref = tools === ALL ? 'u1' : `upload:${upload}`;
      const view = await ask('post_video', { ref, brand: name, when: 'now', title: 'A title', caption: 'A caption', tiktok: DIRECT, options: { tiktok: DIRECT } }, tools, new Refs([]),
        new Map([[ref, { id: upload, url: `https://media.test/${name}.mp4`, name: 'video.mp4' }]]));
      expect(view.rows).toContainEqual({ label: 'TikTok', to: expect.stringContaining('as a draft') });
      expect((await rows()).map(r => [r.state, r.options])).toEqual([['queued', {}]]);
    }
  });

  test('an AI app’s edit keeps how a person chose to post', async () => {
    const { send, rows } = await onTikTok('editing');
    for (const choice of [undefined, DIRECT]) await send(ours.editor, choice);
    for (const { id, options } of await rows()) {
      const refs = new Refs([]), [{ ref }] = await as(ours.editor, async () => postItems(refs, await postsById([id])));
      await ask('edit_post', { ref, caption: 'Changed', tiktok: { privacy: 'SELF_ONLY' } }, CHANGES, refs);
      const after = (await rows()).find(r => r.id === id)!;
      expect(after.caption).toBe('Changed');
      expect(after.options).toEqual(options);
    }
  });
});

const HOUR = 3_600_000;
const later = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
/** A workspace on this plan, with one brand that can post. */
async function customer(name: string, plan: Plan) {
  const people = await team(name), own = await brand(people.owner, name);
  await db`delete from members where workspace_id = ${people.owner.workspace} and role <> 'owner'`;
  await db`update workspaces set plan = ${plan} where id = ${people.owner.workspace}`;
  const schedule = (more: Partial<PublishRequest> = {}) => as(people.owner, () => publish(request({
    source: { uploadId: own.upload }, brandId: own.id, type: 'schedule', date: later(1), destinations: [{ ...request().destinations[0], id: own.channel }], ...more,
  })));
  const rows = () => db<Row[]>`select id, state, publish_at, xmin::text as version from posts where workspace_id = ${people.owner.workspace} order by publish_at, id`;
  return { ...own, owner: people.owner, schedule, rows };
}

test('the free plan keeps ten videos scheduled at a time', async () => {
  const { owner, schedule, rows } = await customer('free-queue', 'free');
  for (let i = 1; i <= 9; i++) expect(await schedule({ date: later(i) })).toMatchObject({ ok: true });
  // Two at once can't both take the last place.
  const last = await Promise.all([schedule({ date: later(10) }), schedule({ date: later(11) })]);
  expect(last.filter(r => r.ok)).toHaveLength(1);
  expect(last.find(r => !r.ok)?.message).toBe('The Free plan includes 10 scheduled videos at a time. Creator has no limit.');
  expect(await rows()).toHaveLength(10);

  // Drafts and what goes out now don't count, but a draft can't slip into the schedule.
  expect(await schedule({ type: 'now' })).toMatchObject({ ok: true });
  expect(await schedule({ type: 'draft', date: later(20) })).toMatchObject({ ok: true });
  const draft = (await rows()).find(r => r.state === 'draft')!, seen = { id: draft.id, version: draft.version, date: draft.publish_at.toISOString() };
  const words = { title: 'A title', caption: '', visibility: 'public' as const, madeWithAi: false, options: {} };
  for (const slip of [
    () => changePost({ ...seen, operation: 'schedule' }), () => changePosts({ posts: [seen], operation: 'schedule' }),
    () => saveVideo({ posts: [{ id: seen.id, version: seen.version, words }], schedule: true }),
  ]) expect(await as(owner, slip)).toMatchObject({ ok: false, message: expect.stringContaining('The Free plan includes 10') });
  expect((await rows()).filter(r => r.state === 'draft')).toHaveLength(1);

  // Taking one out makes room.
  const first = (await rows()).find(r => r.state === 'queued' && +r.publish_at > Date.now() + HOUR / 2)!;
  expect(await change(owner, first, 'cancel')).toMatchObject({ ok: true });
  expect(await change(owner, draft, 'schedule')).toMatchObject({ ok: true });
});

test('repeats count one by one, and a video on several channels once', async () => {
  const { owner, id, channel, schedule, rows } = await customer('free-repeat', 'free');
  expect(await schedule({ repeat: { every: 7, times: 11 } })).toMatchObject({ ok: false });
  expect(await rows()).toHaveLength(0);
  const [{ id: second }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${owner.workspace}, 'facebook', 'free-repeat-fb', 'fb') returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${id}, 'facebook', ${second})`;
  const both = [channel, second].map(id => ({ ...request().destinations[0], id }));
  expect(await schedule({ repeat: { every: 7, times: 10 }, destinations: both })).toMatchObject({ ok: true });
  expect(await rows()).toHaveLength(20);
});

test('beta and paid plans schedule without a limit', async () => {
  for (const plan of ['beta', 'creator', 'team'] as const) {
    const { schedule, rows } = await customer(`${plan}-queue`, plan);
    expect(await schedule({ repeat: { every: 7, times: 12 } })).toMatchObject({ ok: true });
    expect(await rows()).toHaveLength(12);
  }
});

test('a smaller plan keeps what is scheduled, and it can still be moved', async () => {
  const { owner, schedule, rows } = await customer('downgraded', 'beta');
  await schedule({ repeat: { every: 7, times: 12 } });
  await db`update workspaces set plan = 'free' where id = ${owner.workspace}`;
  expect(await change(owner, (await rows())[0], 'schedule', { at: later(5) })).toMatchObject({ ok: true });
  expect((await rows()).filter(r => r.state === 'queued')).toHaveLength(12);
  expect(await schedule()).toMatchObject({ ok: false });
});

test('a plan limits brands and people', async () => {
  for (const [plan, brands, people] of [['free', 1, 1], ['creator', 3, 1], ['team', 10, 10]] as const) {
    const { owner, channel } = await customer(`${plan}-size`, plan);
    for (let i = 1; i < brands; i++) expect(await as(owner, () => createBrand(form({ name: `Brand ${i}` })))).toHaveProperty('id');
    const refused = { problem: expect.stringContaining(`The ${PLANS[plan].name} plan includes ${brands} brand`) };
    expect(await as(owner, () => createBrand(form({ name: 'One more' })))).toEqual(refused);
    expect(await as(owner, () => moveChannel(form({ id: channel, brand: 'new', name: 'Another way' })))).toEqual(refused.problem);
    expect(await db`select from niches where workspace_id = ${owner.workspace}`).toHaveLength(brands);

    const invite = (i: number) => as(owner, () => addTeammate(null, form({ email: `mate${i}@${plan}-size.test`, role: 'editor' })));
    for (let i = 1; i < people; i++) expect(await invite(i)).toMatchObject({ ok: true });
    expect(await invite(99)).toMatchObject({ ok: false, text: expect.stringContaining(`The ${PLANS[plan].name} plan includes ${people} `) });
    expect(await db`select from members where workspace_id = ${owner.workspace}`).toHaveLength(people);
  }
});

test('the free plan reads 30 days of analytics, and beta two years', async () => {
  const free = await customer('free-history', 'free'), beta = await customer('beta-history', 'beta');
  const [short, long] = [await as(free.owner, historyDays), await as(beta.owner, historyDays)];
  expect([short, long]).toEqual([30, 730]);
  const today = '2026-12-31', first = '2026-12-02';
  for (const query of [{ range: '365' }, { range: '90' }, { from: '2026-12-01', to: today }]) expect(parseRange(query, today, short)).toMatchObject({ key: '30', from: first });
  expect(parseRange({ from: first, to: today }, today, short)).toMatchObject({ key: 'custom', from: first });
  for (const compare of ['year', 'month', '2025-01-01']) expect(parseRange({ compare }, today, short).compare).toMatchObject({ key: 'previous' });
  expect(parseRange({ range: '365', compare: 'year' }, today, long)).toMatchObject({ key: '365', compare: { key: 'year' } });
});

test('with sign-ups open, anyone starts on Free, and people who were invited go where they were invited', async () => {
  const found = (email: string) => db`select w.id, w.plan, w.ai_budget::float8 as ai, w.storage_limit::float8 as storage, m.role, m.storage_limit::float8 as mine, m.joined_at is not null and (m.role <> 'owner' or w.joined_at is not null) as joined
    from members m join workspaces w on w.id = m.workspace_id where m.email = ${email}`;
  const email = 'stranger@signup.test';
  expect(await memberOf(email)).toBeUndefined();
  expect(await found(email)).toHaveLength(0);

  vi.stubEnv('OPEN_SIGNUPS', '1');
  try {
    const member = await memberOf(email);
    expect(member).toBeTruthy();
    expect(await memberOf(email)).toBe(member);
    expect(await found(email)).toEqual([expect.objectContaining({ plan: 'free', ai: 0.25, storage: 5e8, role: 'owner', mine: 5e8, joined: true })]);

    const { owner } = await customer('inviting', 'beta');
    expect(await as(owner, () => addTeammate(null, form({ email: 'mate@signup.test', role: 'editor' })))).toMatchObject({ ok: true });
    await memberOf('mate@signup.test');
    expect(await found('mate@signup.test')).toEqual([expect.objectContaining({ id: owner.workspace, plan: 'beta', role: 'editor', joined: true })]);
  } finally {
    vi.unstubAllEnvs();
  }
});

test('only the operator changes a plan, which brings its AI and storage', async () => {
  const { owner } = await customer('upgraded', 'beta'), studio = await team('operator', true);
  const row = async () => (await db`select w.plan, w.ai_budget::float8 as ai, w.storage_limit::float8 as storage, m.storage_limit::float8 as mine
    from workspaces w join members m on m.workspace_id = w.id where w.id = ${owner.workspace} and m.role = 'owner'`)[0];
  const before = { plan: 'beta', ai: 3, storage: 1e9, mine: null };
  expect(await row()).toEqual(before);
  expect(await as(owner, () => changePlan(owner.workspace, 'team'))).toMatch(/Only the owner of this Glacier/);
  expect(await as(studio.editor, () => changePlan(owner.workspace, 'team'))).not.toBe('');
  expect(await as(studio.owner, () => changePlan(owner.workspace, 'gold'))).not.toBe('');
  expect(await as(studio.owner, () => changePlan(studio.owner.workspace, 'free'))).not.toBe('');
  expect(await row()).toEqual(before);
  expect(await as(studio.owner, () => changePlan(owner.workspace, 'creator'))).toBe('');
  expect(await row()).toEqual({ plan: 'creator', ai: 1, storage: 2e9, mine: 2e9 });
  const usage = await as(owner, planUsage);
  expect(usage).toMatchObject({ name: 'Creator', brands: { used: 1, limit: 3 }, scheduled_videos: { used: 0, limit: null } });
  // What AI costs is between the operator and OpenAI.
  expect(JSON.stringify(usage)).not.toMatch(/ai_usd|budget/);
  expect(await as(studio.owner, () => changePlan(owner.workspace, 'beta'))).toBe('');
  expect(await row()).toEqual(before);
});

describe('paying for a plan', () => {
  const SECRET = 'whsec_test';
  type Subscription = { id: string; status: string; plan?: string };
  /** What Stripe knows: each customer's subscriptions and checkout pages that are still open. */
  let customers: Map<string, { email: string; subscriptions: Subscription[]; open: string[] }>, calls: string[], down: boolean;
  const ids = () => randomUUID().replaceAll('-', '');

  async function stripe(url: string | URL | Request, init?: RequestInit) {
    const { host, pathname, searchParams } = new URL(url instanceof Request ? url.url : url), sent = new URLSearchParams(init?.body as string);
    if (host !== 'api.stripe.com') throw new Error(`A test tried to reach ${host}`);
    const call = `${init?.method} ${pathname.replace('/v1/', '')}`, customer = customers.get((searchParams.get('customer') ?? sent.get('customer'))!);
    calls.push(call);
    const answer = (body: object, status = 200) => Response.json(body, { status }), list = (data: object[]) => answer({ object: 'list', data, has_more: false });
    if (down) return answer({ error: { type: 'api_error', message: 'Down' } }, 400);
    if (call === 'POST customers') {
      const id = `cus_${ids()}`;
      customers.set(id, { email: sent.get('email')!, subscriptions: [], open: [] });
      return answer({ id });
    }
    if (call.startsWith('DELETE customers/')) return customers.delete(call.split('/')[1]) ? answer({ deleted: true })
      : answer({ error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such customer' } }, 404);
    if (call === 'GET subscriptions') return list(customer!.subscriptions.map(({ id, status, plan }) => ({ id, status, items: { data: [{ price: { metadata: plan ? { plan } : {} } }] } })));
    if (call === 'GET prices') return list([{ id: `price_${searchParams.get('lookup_keys[0]')}` }]);
    if (call === 'GET checkout/sessions') return list(customer!.open.map(id => ({ id })));
    if (call === 'POST checkout/sessions') {
      const id = `cs_${ids()}`;
      customer!.open.push(id);
      return answer({ id, url: `https://checkout.stripe.test/${sent.get('line_items[0][price]')}` });
    }
    if (call.endsWith('/expire')) {
      for (const { open } of customers.values()) if (open.includes(call.split('/')[2])) open.splice(open.indexOf(call.split('/')[2]), 1);
      return answer({});
    }
    if (call === 'POST billing_portal/sessions') return answer({ url: 'https://portal.stripe.test/' });
    throw new Error(`Stripe isn't played for ${call}`);
  }

  beforeEach(() => {
    [customers, calls, down] = [new Map(), [], false];
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_only');
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', SECRET);
    vi.stubGlobal('fetch', stripe);
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  /** Tells Glacier about a customer, signed like Stripe does. */
  function tell(customer: string, secret = SECRET, type = 'customer.subscription.updated') {
    const payload = JSON.stringify({ id: 'evt_1', object: 'event', type, data: { object: { customer } } });
    const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
    return webhook(new Request('https://glacier.test/billing/webhook', { method: 'POST', body: payload, headers: { 'stripe-signature': signature } }));
  }
  const row = async (id: string) => (await db`select plan, ai_budget::float8 as ai, storage_limit::float8 as storage, stripe_customer as customer, stripe_subscription as subscription from workspaces where id = ${id}`)[0];
  /** Someone on Free who opened checkout for Creator. */
  async function shopper(name: string) {
    const own = await customer(name, 'free');
    expect(await as(own.owner, () => subscribe('creator'))).toEqual({ url: 'https://checkout.stripe.test/price_glacier_creator' });
    const { customer: id } = await row(own.owner.workspace);
    return { ...own, id: id as string, at: customers.get(id)!, now: () => row(own.owner.workspace) };
  }

  test('a plan starts when it is paid, changes with the subscription, and ends in Free', async () => {
    const { id, at, now } = await shopper('payer');
    expect(at.email).toBe('owner@payer.test');
    // Opening the page isn't paying.
    expect((await tell(id)).status).toBe(200);
    expect(await now()).toMatchObject({ plan: 'free', subscription: null });
    at.subscriptions = [{ id: 'sub_payer', status: 'incomplete', plan: 'creator' }];
    await tell(id);
    expect(await now()).toMatchObject({ plan: 'free' });
    for (const [status, plan, ai, storage] of [['active', 'creator', 1, 2e9], ['active', 'team', 6, 1e10], ['past_due', 'team', 6, 1e10]] as const) {
      at.subscriptions = [{ id: 'sub_payer', status, plan }];
      await tell(id);
      expect(await now()).toMatchObject({ plan, ai, storage, subscription: 'sub_payer' });
    }
    at.subscriptions = [];
    await tell(id, SECRET, 'customer.subscription.deleted');
    expect(await now()).toMatchObject({ plan: 'free', ai: 0.25, storage: 5e8, subscription: null, customer: id });
  });

  test('coming back from Stripe counts without the webhook', async () => {
    const { owner, at, now } = await shopper('returning');
    at.subscriptions = [{ id: 'sub_returning', status: 'active', plan: 'team' }];
    const request = new Request('https://glacier.test/billing/return', { headers: { host: 'glacier.test', 'x-forwarded-proto': 'https' } });
    const answer = await as(owner, () => comeBack(request as Parameters<typeof comeBack>[0]));
    expect(answer.headers.get('location')).toBe('https://glacier.test/settings');
    expect(await now()).toMatchObject({ plan: 'team' });
  });

  test('only Stripe can say that someone paid', async () => {
    const { id, at, now } = await shopper('forged');
    at.subscriptions = [{ id: 'sub_forged', status: 'active', plan: 'team' }];
    expect((await tell(id, 'whsec_guessed')).status).toBe(400);
    expect((await webhook(new Request('https://glacier.test/billing/webhook', { method: 'POST', body: '{}' }))).status).toBe(400);
    expect(await now()).toMatchObject({ plan: 'free' });
    // Someone who isn't here, such as a removed workspace, is nothing to retry.
    expect((await tell('cus_unknown')).status).toBe(200);
  });

  test('when Stripe can’t answer, or a price has no plan, people keep theirs and Stripe tries again', async () => {
    const { id, at, now } = await shopper('outage');
    at.subscriptions = [{ id: 'sub_outage', status: 'active', plan: 'team' }];
    await tell(id);
    down = true;
    expect((await tell(id)).status).toBe(500);
    down = false;
    at.subscriptions = [{ id: 'sub_outage', status: 'active' }];
    expect((await tell(id)).status).toBe(500);
    expect(await now()).toMatchObject({ plan: 'team', subscription: 'sub_outage' });
  });

  test('a renewal keeps limits the operator changed', async () => {
    const { owner, id, at, now } = await shopper('renewal');
    at.subscriptions = [{ id: 'sub_renewal', status: 'active', plan: 'creator' }];
    await tell(id);
    await db`update workspaces set storage_limit = 3000000000 where id = ${owner.workspace}`;
    await tell(id);
    expect(await now()).toMatchObject({ plan: 'creator', storage: 3e9 });
  });

  test('nobody ends up paying twice', async () => {
    const { owner, id, at } = await shopper('twice');
    // Two tabs at once: only the page opened last can still be paid.
    await Promise.all([1, 2].map(() => as(owner, () => subscribe('team'))));
    expect(at.open).toHaveLength(1);
    expect(customers.size).toBe(1);
    at.subscriptions = [{ id: 'sub_twice', status: 'active', plan: 'creator' }];
    await tell(id);
    expect(await as(owner, () => subscribe('team'))).toEqual({ url: 'https://portal.stripe.test/' });
    expect(await as(owner, manageBilling)).toEqual({ url: 'https://portal.stripe.test/' });
  });

  test('beta has nothing to buy, and neither does a Glacier without Stripe', async () => {
    const beta = await customer('beta-shopper', 'beta'), free = await customer('free-shopper', 'free');
    expect(await as(beta.owner, () => subscribe('team'))).toHaveProperty('problem');
    expect(await as(free.owner, () => subscribe('beta' as 'team'))).toHaveProperty('problem');
    expect(await as(free.owner, manageBilling)).toHaveProperty('problem');
    expect(forSale().map(offer => [offer.name, offer.usd_a_month])).toEqual([['Creator', 5], ['Team', 20]]);
    vi.stubEnv('STRIPE_SECRET_KEY', '');
    expect(forSale()).toEqual([]);
    expect(await as(free.owner, () => subscribe('team'))).toHaveProperty('problem');
    expect((await tell('cus_any')).status).toBe(404);
    expect(calls).toEqual([]);
  });

  test('the operator can’t change a paid plan, and removing someone ends their subscription', async () => {
    const [{ id: workspace }] = await db`select id from workspaces where studio`;
    const operator: Person = { workspace, member: (await db`select id from members where workspace_id = ${workspace} and role = 'owner'`)[0].id, role: 'owner', studio: true };
    const { owner, id, at, now } = await shopper('leaver');
    at.subscriptions = [{ id: 'sub_leaver', status: 'active', plan: 'creator' }];
    await tell(id);
    expect(await as(operator, () => changePlan(owner.workspace, 'free'))).toMatch(/They pay for their plan/);
    const remove = () => as(operator, () => removePerson('', form({ id: owner.workspace, confirm: 'on' })));
    down = true;
    expect(await remove()).not.toBe('');
    expect(await now()).toMatchObject({ plan: 'creator' });
    down = false;
    expect(await remove()).toBe('');
    expect(customers.has(id)).toBe(false);
    expect(await now()).toBeUndefined();
  });
});
