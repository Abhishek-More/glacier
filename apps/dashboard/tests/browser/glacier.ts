import { createHmac, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import postgres from 'postgres';
import type { Role } from '../../lib/session';
import { ORIGIN, SECRET } from './env';

export { expect };
export const VIDEO = join(import.meta.dirname, 'video.mp4');
export const db = postgres(process.env.DATABASE_URL!, { idle_timeout: 1, onnotice: () => {} });

/** Fails a test when the page it is on breaks, even if the test itself didn't notice. */
async function watch(page: Page) {
  const problems: string[] = [];
  // The demo's videos and channel pictures come from elsewhere, which would make a slow connection fail a test.
  await page.route(url => url.protocol.startsWith('http') && url.origin !== ORIGIN, route => route.abort());
  page.on('pageerror', error => problems.push(error.message));
  page.on('response', response => { if (response.status() >= 500) problems.push(`${response.status()} ${response.url()}`); });
  return problems;
}

type Person = { email: string; role: Role; page: Page };
type Fixtures = {
  /** A page that is signed in with this role, to a workspace only this test uses. */
  signIn: (role: Role) => Promise<Person>;
  workspace: { id: string; brand: string };
};

export const test = base.extend<Fixtures>({
  page: async ({ page }, provide) => {
    const problems = await watch(page);
    await provide(page);
    expect(problems).toEqual([]);
  },
  // eslint-disable-next-line no-empty-pattern
  workspace: async ({}, provide) => provide(await makeWorkspace(`owner-${randomUUID()}@glacier.test`)),
  signIn: async ({ browser, workspace }, provide) => {
    const open: { context: BrowserContext; problems: string[] }[] = [];
    await provide(async role => {
      const context = await browser.newContext(), page = await context.newPage();
      open.push({ context, problems: await watch(page) });
      const email = role === 'owner' ? (await db`select email from workspaces where id = ${workspace.id}`)[0].email : `${role}-${randomUUID()}@glacier.test`;
      if (role !== 'owner') await db`insert into members (workspace_id, email, role) values (${workspace.id}, ${email}, ${role})`;
      await context.addCookies([{ name: 'glacier.session_token', value: await session(email), url: ORIGIN, httpOnly: true, sameSite: 'Lax' }]);
      return { email, role, page };
    });
    for (const { context, problems } of open) {
      await context.close();
      expect(problems).toEqual([]);
    }
  },
});

/** A workspace whose one brand has a channel on every platform. */
export async function makeWorkspace(email: string) {
  const [{ id }] = await db`insert into workspaces (name, email) values ('Test', ${email}) returning id`;
  const [{ id: brand }] = await db`insert into niches (workspace_id, slug, name, brand_name, voice, publish_times) values (${id}, 'crux', 'Crux Lab', 'Crux Lab', '', '{09:00,17:00}') returning id`;
  for (const platform of ['youtube', 'instagram', 'facebook']) {
    const [{ id: account }] = await db`insert into accounts (workspace_id, platform, external_id, name, username) values (${id}, ${platform}, ${randomUUID()}, 'Crux Lab', 'cruxlab') returning id`;
    await db`insert into channels (niche_id, platform, integration_id) values (${brand}, ${platform}, ${account})`;
  }
  // The timer was just here, so pages don't warn that it stopped.
  await db`insert into publisher_health default values on conflict (singleton) do update set last_seen = now()`;
  return { id: id as string, brand: brand as string };
}

/** A session cookie like the one signing in gives. Google can't be part of a test, so this skips it. */
async function session(email: string) {
  const token = randomUUID();
  const [{ id }] = await db`insert into better_auth."user" (name, email, "emailVerified") values ('Test', ${email}, true) returning id`;
  await db`insert into better_auth."session" (token, "userId", "expiresAt", "updatedAt") values (${token}, ${id}, now() + interval '1 hour', now())`;
  return encodeURIComponent(`${token}.${createHmac('sha256', SECRET).update(token).digest('base64')}`);
}

export const postsOf = (workspace: { id: string }) => db<{ state: string; needs_approval: boolean; title: string; caption: string; publish_at: Date; platform: string }[]>`
  select p.state, p.needs_approval, p.title, p.caption, p.publish_at, a.platform from posts p join accounts a on a.id = p.account_id where p.workspace_id = ${workspace.id} order by a.platform`;
