// What may be posted where, and by whom.
import { randomUUID } from 'node:crypto';
import { beforeAll, expect, test } from 'vitest';
import { changePost, saveVideo } from '../../app/publishing/actions';
import { publish } from '../../app/publishing/new/actions';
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
