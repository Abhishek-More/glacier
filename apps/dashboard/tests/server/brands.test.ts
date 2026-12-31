// What the Brands page and the chat say each brand has posted.
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';
import { disconnect } from '../../app/brands/actions';
import { directory, TOOLS, type Context } from '../../lib/assistant-tools';
import { postedVideos } from '../../lib/brands';
import type { Role } from '../../lib/session';
import { as, brand, db, team, type Person } from './people';

async function channel({ workspace }: Person, brandId: string, platform: string) {
  const [{ id }] = await db`insert into accounts (workspace_id, platform, external_id, name) values (${workspace}, ${platform}, ${randomUUID()}, 'Another') returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${brandId}, ${platform}, ${id})`;
  return id as string;
}

async function post({ workspace }: Person, account: string, file: string, state = 'published', video: string | null = null) {
  await db`insert into posts (workspace_id, account_id, video_id, media_url, state, publish_at)
    values (${workspace}, ${account}, ${video}, ${`https://media.test/${file}.mp4`}, ${state}, now())`;
}

test('each brand counts the videos that went out on its channels, once each', async () => {
  const ours: Record<Role, Person> = await team('counting'), theirs: Record<Role, Person> = await team('elsewhere');
  const main = await brand(ours.owner, 'main'), other = await brand(ours.owner, 'other'), quiet = await brand(ours.owner, 'quiet');
  const foreign = await brand(theirs.owner, 'abroad');
  const instagram = await channel(ours.owner, main.id, 'instagram'), facebook = await channel(ours.owner, main.id, 'facebook');

  // One library video on three channels, under different files.
  const [{ id: tip }] = await db`insert into tips (niche_id, slug, mistake, fix, why, source_url)
    values (${main.id}, 'tip', 'A mistake', 'A fix', 'A reason', 'https://example.test') returning id`;
  const [{ id: video }] = await db`insert into videos (tip_id, status) values (${tip}, 'scheduled') returning id`;
  for (const [account, file] of [[main.channel, 'a'], [instagram, 'b'], [facebook, 'c']]) await post(ours.owner, account, file, 'published', video);
  // An upload that was repeated, and another one that only partly went out.
  await post(ours.owner, main.channel, 'repeated');
  await post(ours.owner, main.channel, 'repeated');
  await post(ours.owner, main.channel, 'partly');
  await post(ours.owner, instagram, 'partly', 'failed');
  for (const state of ['draft', 'queued', 'publishing', 'failed']) await post(ours.owner, main.channel, state, state);
  await post(ours.owner, other.channel, 'repeated');
  await post(theirs.owner, foreign.channel, 'theirs');

  const counts = () => as(ours.viewer, postedVideos);
  expect(await counts()).toEqual(new Map([[main.id, 3], [other.id, 1]]));
  expect((await counts()).has(quiet.id)).toBe(false);
  expect(await as(theirs.viewer, postedVideos)).toEqual(new Map([[foreign.id, 1]]));

  // The chat and AI apps are told the same, with 0 for a brand that has posted nothing.
  const told = await as(ours.viewer, async () => TOOLS.read_brands.run({}, { brands: await directory() } as Context));
  expect(told).toMatchObject({ brands: [{ brand: 'main', videos_posted: 3 }, { brand: 'other', videos_posted: 1 }, { brand: 'quiet', videos_posted: 0 }] });

  const form = new FormData();
  form.set('id', other.channel);
  form.set('confirm', 'on');
  await as(ours.owner, () => disconnect('', form));
  expect(await counts()).toEqual(new Map([[main.id, 3]]));
});

test('a visitor’s demo has videos posted too', async () => {
  const counts = [...(await postedVideos()).values()];
  expect(counts.length).toBeGreaterThan(0);
  expect(counts.every(n => n > 0)).toBe(true);
});
