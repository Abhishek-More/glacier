// The things people come to Glacier to do, done the way they do them.
import { type Page } from '@playwright/test';
import { REVIEWER } from './env';
import { db, expect, makeWorkspace, postsOf, test, VIDEO } from './glacier';

/** Uploads a video in Compose and fills in its words. */
async function compose(page: Page, title: string) {
  await page.goto('/publishing/new');
  // The button does nothing until the page has finished loading, so it is pressed until it does.
  await expect(async () => {
    const chooser = page.waitForEvent('filechooser', { timeout: 1000 });
    await page.getByRole('button', { name: 'Choose files' }).click();
    await (await chooser).setFiles(VIDEO);
  }).toPass();
  await page.getByLabel('Title').first().fill(title);
  await page.getByLabel('Caption').first().fill(`${title}, the caption`);
}

test('signing in, and out again', async ({ page }) => {
  await makeWorkspace(REVIEWER.email);
  await page.goto('/auth/login?reviewer=1');
  await page.getByLabel('Email').fill(REVIEWER.email);
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('That email or password is wrong.')).toBeVisible();
  await page.getByLabel('Email').fill(REVIEWER.email);
  await page.getByLabel('Password').fill(REVIEWER.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/brands');
  await expect(page.getByText('Crux Lab').first()).toBeVisible();
  await expect(page.getByText('Demo.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reviewer' }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByText('You’re signed out.')).toBeVisible();
  await page.goto('/brands');
  await expect(page.getByText('Demo.')).toBeVisible();
});

test('an editor uploads a video, schedules it and changes it', async ({ signIn, workspace }) => {
  const { page } = await signIn('editor');
  await compose(page, 'Quiet feet');
  await page.getByRole('button', { name: 'Schedule 3 posts' }).click();
  await expect(page.getByRole('heading', { name: '3 posts scheduled' })).toBeVisible();
  const posts = await postsOf(workspace);
  expect(posts.map(p => [p.platform, p.state])).toEqual([['facebook', 'queued'], ['instagram', 'queued'], ['youtube', 'queued']]);
  expect(posts.every(p => p.publish_at > new Date())).toBe(true);

  await page.getByRole('button', { name: 'View in Publishing' }).click();
  await page.getByRole('button', { name: /^Crux Lab, .* 1 video/ }).click();
  await page.getByRole('button', { name: /^Quiet feet/ }).click();
  await page.getByLabel('Caption').fill('A better caption');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  for (const post of await postsOf(workspace)) expect(post).toMatchObject({ state: 'queued', caption: expect.stringContaining('A better caption') });
});

test('a contributor sends a video for approval and an editor approves it', async ({ signIn, workspace }) => {
  const writer = await signIn('contributor'), editor = await signIn('editor');
  await compose(writer.page, 'Straight arms');
  await writer.page.getByRole('button', { name: 'Send 3 posts for approval' }).click();
  await expect(writer.page.getByRole('heading', { name: '3 posts sent for approval' })).toBeVisible();
  expect((await postsOf(workspace)).map(p => [p.state, p.needs_approval])).toEqual(Array(3).fill(['draft', true]));

  await writer.page.goto('/publishing?view=drafts');
  await writer.page.getByRole('button', { name: /Straight arms/ }).first().click();
  await expect(writer.page.getByRole('button', { name: 'Save draft' })).toBeVisible();
  await expect(writer.page.getByRole('button', { name: 'Approve and schedule' })).toHaveCount(0);

  await editor.page.goto('/publishing?view=drafts');
  await editor.page.getByRole('button', { name: /Straight arms/ }).first().click();
  await expect(editor.page.getByText(`Made by ${writer.email}`)).toBeVisible();
  await editor.page.getByRole('button', { name: 'Approve and schedule' }).click();
  await expect(editor.page.getByText('Scheduled.')).toBeVisible();
  expect((await postsOf(workspace)).map(p => [p.state, p.needs_approval])).toEqual(Array(3).fill(['queued', false]));
});

test('a visitor sees the demo and can’t change it', async ({ page }) => {
  await page.goto('/publishing');
  await expect(page.getByText('Demo.')).toBeVisible();
  const before = await db`select count(*)::int as posts from posts`;
  const response = await page.request.post('/publishing/new/upload', { data: { name: 'a.mp4', size: 5000 }, headers: { origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(401);
  expect(await db`select count(*)::int as posts from posts`).toEqual(before);
});

test('a page that breaks is written down', async ({ signIn }) => {
  const { page } = await signIn('viewer');
  await page.goto('/settings');
  await expect(async () => {
    await page.evaluate(() => { window.dispatchEvent(new ErrorEvent('error', { error: new Error('A test broke this page') })); });
    expect(await db`select place from app_errors where message = 'A test broke this page'`).toEqual([{ place: 'browser: /settings' }]);
  }).toPass();
});
