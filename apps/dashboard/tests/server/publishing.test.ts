// What may be posted where, by whom, and how much of it a plan allows.
import { randomUUID } from 'node:crypto';
import { PLANS, type Plan } from '@glacier/database/plans';
import { beforeAll, expect, test } from 'vitest';
import { parseRange } from '../../app/analytics/range';
import { createBrand, moveChannel } from '../../app/brands/actions';
import { changePost, changePosts, saveVideo } from '../../app/publishing/actions';
import { publish } from '../../app/publishing/new/actions';
import { addTeammate, changePlan } from '../../app/settings/actions';
import { historyDays, planUsage } from '../../lib/plan';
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
  expect(await as(owner, planUsage)).toMatchObject({ name: 'Creator', brands: { used: 1, limit: 3 }, scheduled_videos: { used: 0, limit: null }, ai_usd_this_month: { used: 0, limit: 1 } });
  expect(await as(studio.owner, () => changePlan(owner.workspace, 'beta'))).toBe('');
  expect(await row()).toEqual(before);
});
