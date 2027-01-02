// The things people come to Glacier to do, done the way they do them.
import { randomUUID } from 'node:crypto';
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
  // YouTube's API terms want these words beside the button.
  const notice = page.getByText(/^By clicking 'upload,' you certify that the content you are uploading complies with the YouTube Terms of Service/);
  await expect(notice).toBeVisible();
  await page.getByRole('button', { name: /^YouTube, / }).click();
  await expect(notice).toHaveCount(0);
  await page.getByRole('button', { name: /^YouTube, / }).click();
  await page.getByRole('button', { name: 'Schedule 3 posts' }).click();
  await expect(page.getByRole('heading', { name: '3 posts scheduled' })).toBeVisible();
  const posts = await postsOf(workspace);
  expect(posts.map(p => [p.platform, p.state])).toEqual([['facebook', 'queued'], ['instagram', 'queued'], ['youtube', 'queued']]);
  expect(posts.every(p => p.publish_at > new Date())).toBe(true);

  await page.getByRole('button', { name: 'View in Publishing' }).click();
  await page.getByRole('button', { name: /^Crux Lab, .* 1 video/ }).click();
  await page.getByRole('button', { name: /^Quiet feet/ }).click();
  await expect(notice).toBeVisible();
  await page.getByLabel('Caption').fill('A better caption');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  for (const post of await postsOf(workspace)) expect(post).toMatchObject({ state: 'queued', caption: expect.stringContaining('A better caption') });
});

test('a video goes to TikTok as a draft, or directly once someone chose who sees it', async ({ signIn, workspace }) => {
  const [{ id: account }] = await db`insert into accounts (workspace_id, platform, external_id, name, username) values (${workspace.id}, 'tiktok', ${randomUUID()}, 'Crux Lab', 'cruxlab') returning id`;
  await db`insert into channels (niche_id, platform, integration_id) values (${workspace.brand}, 'tiktok', ${account})`;
  const sent = async (title: string) => (await db`select options from posts where account_id = ${account} and caption like ${`${title}%`}`).map(p => p.options);
  const { page } = await signIn('editor');
  await page.route(url => url.pathname === '/publishing/tiktok', route => route.fulfill({ json: {
    nickname: 'Crux Lab on TikTok', username: 'cruxlab', picture: '', privacy: ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'], comments: true, duet: true, stitch: false, seconds: 600,
  } }));
  const schedule = page.getByRole('button', { name: 'Schedule 4 posts' }), tiktok = page.getByRole('region', { name: 'TikTok' });

  await compose(page, 'Quiet feet');
  await expect(tiktok).toBeVisible();
  await schedule.click();
  await expect(page.getByRole('heading', { name: '4 posts scheduled' })).toBeVisible();
  expect(await sent('Quiet feet')).toEqual([{}]);

  await compose(page, 'Straight arms');
  await tiktok.getByText('Post directly', { exact: true }).click();
  await expect(tiktok.getByText('Crux Lab on TikTok')).toBeVisible();
  await expect(tiktok.getByText('Music Usage Confirmation')).toBeVisible();
  // It only says this once the video is uploaded, so nothing else holds the button back.
  await expect(page.getByRole('status').filter({ hasText: 'Choose who can see this on TikTok.' })).toBeVisible();
  await expect(schedule).toBeDisabled();
  const level = tiktok.getByRole('combobox');
  await expect(level).toHaveValue('');
  await expect(level.getByRole('option')).toHaveText(['Choose who can see it', 'Everyone', 'Only me']);
  await expect(tiktok.getByRole('switch', { name: /comment/i })).not.toBeChecked();
  await expect(tiktok.getByRole('switch', { name: /stitch/i })).toBeDisabled();
  await level.selectOption('Everyone');
  await schedule.click();
  await expect(page.getByRole('heading', { name: '4 posts scheduled' })).toBeVisible();
  expect(await sent('Straight arms')).toEqual([{ tiktok: { privacy: 'PUBLIC_TO_EVERYONE' } }]);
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

/** Asks something, but the answer is cut off right away. `read` is what the server then says about the chat, given how often it was asked. */
async function cutOff(page: Page, read: (times: number) => Promise<{ running: boolean; answer?: string }>) {
  const asked = { role: 'user', text: 'How are we doing?' };
  let times = 0;
  await page.route(url => url.pathname === '/chat', async route => {
    const method = route.request().method();
    if (method === 'POST') return route.abort();
    if (method === 'PATCH') return route.fulfill({ json: { stopped: true } });
    const { running, answer } = await read(++times);
    const messages = answer ? [asked, { role: 'assistant', steps: [], parts: [{ type: 'text', text: answer }] }] : [asked];
    // The page may have given up on this read.
    await route.fulfill({ json: { title: 'Numbers', messages, running, changes: {} } }).catch(() => {});
  });
  await page.goto('/');
  await expect(async () => {
    await page.getByLabel('Message').fill(asked.text);
    await page.getByRole('button', { name: 'Send', exact: true }).click({ timeout: 1000 });
  }).toPass();
}

test('a chat reply that was cut off still arrives', async ({ signIn }) => {
  const { page } = await signIn('viewer');
  await cutOff(page, async times => times < 3 ? { running: true } : { running: false, answer: 'Views are up.' });
  await expect(page.getByText('Views are up.').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
});

test('a chat reply that was stopped stays stopped when an older answer comes in late', async ({ signIn }) => {
  const { page } = await signIn('viewer');
  const late = Promise.withResolvers<void>();
  let reads = 0;
  await cutOff(page, async times => {
    reads = times;
    if (times > 1) await late.promise;
    return { running: true };
  });
  await expect.poll(() => reads).toBe(2);
  await page.getByRole('button', { name: 'Stop' }).click();
  late.resolve();
  // Long enough for the late answer to be shown, if it were used.
  await page.waitForTimeout(500);
  await expect(page.getByText('You stopped this reply.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toHaveCount(0);
});

test('a video’s numbers can be tried again, and keep up with the page', async ({ signIn, workspace }) => {
  const [{ id: account }] = await db`select id from accounts where workspace_id = ${workspace.id} and platform = 'youtube'`;
  const [{ id: post }] = await db`insert into posts (workspace_id, account_id, title, media_url, state, publish_at, published_at, release_id)
    values (${workspace.id}, ${account}, 'Quiet feet', 'https://media.test/a.mp4', 'published', now() - interval '1 day', now() - interval '1 day', 'quiet') returning id`;
  await db`insert into youtube_videos (post_id, integration_id, video_id, published_at, views) values (${post}, ${account}, 'quiet', now() - interval '1 day', 4321)`;
  const { page } = await signIn('viewer');
  let asked = 0;
  await page.route(url => url.pathname === '/analytics/posts', route => ++asked === 1 ? route.fulfill({ status: 404 }) : route.continue());
  await page.clock.install();
  await page.goto('/analytics?view=videos');
  await expect(async () => {
    await page.getByRole('button', { name: /Quiet feet/ }).first().click({ timeout: 1000 });
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('dialog').getByText('4,321')).toBeVisible();
  expect(asked).toBe(2);
  // The page updates itself now and then, and the open video has to follow.
  await db`update youtube_videos set views = 5432 where post_id = ${post}`;
  await page.clock.fastForward('30:00');
  await expect(page.getByRole('dialog').getByText('5,432')).toBeVisible();

  // YouTube's rules don't allow adding its numbers to the other platforms'.
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Facebook and Instagram' }).click();
  await expect(page.getByText(/^No videos published/)).toBeVisible();
  await page.getByRole('link', { name: 'YouTube', exact: true }).click();
  await expect(page.getByRole('button', { name: /Quiet feet/ }).first()).toBeVisible();
});

test('a post that is tried again shows what became of it, without a reload', async ({ signIn, workspace }) => {
  const [{ id: account }] = await db`select id from accounts where workspace_id = ${workspace.id} and platform = 'facebook'`;
  const [{ id: post }] = await db`insert into posts (workspace_id, account_id, title, media_url, state, publish_at, error)
    values (${workspace.id}, ${account}, 'Quiet feet', 'https://media.test/a.mp4', 'failed', now() - interval '1 minute', 'It broke.') returning id`;
  const { page } = await signIn('editor');
  await page.clock.install();
  await page.goto('/publishing');
  const panel = page.getByRole('dialog', { name: 'Crux Lab' });
  await expect(async () => {
    await page.getByRole('button', { name: /^Crux Lab, .* 1 video/ }).click({ timeout: 1000 });
    await expect(panel).toBeVisible({ timeout: 1000 });
  }).toPass();
  const again = async () => {
    await panel.getByRole('button', { name: 'Try again' }).click();
    await page.getByRole('dialog', { name: 'Try again' }).getByRole('button', { name: 'Try again' }).click();
    await expect(panel.getByText('Trying it again.')).toBeVisible();
    await expect(panel.getByText('Scheduled')).toBeVisible();
  };
  await again();
  await db`update posts set state = 'failed', error = 'It broke again.' where id = ${post}`;
  await page.clock.fastForward('00:11');
  await expect(panel.getByText('It broke again.')).toBeVisible();
  await expect(panel.getByText('Trying it again.')).toHaveCount(0);
  await again();
  await db`update posts set state = 'published', published_at = now() where id = ${post}`;
  await page.clock.fastForward('00:11');
  await expect(panel.getByText('Published', { exact: true })).toBeVisible();
  await expect(panel.getByText('Trying it again.')).toHaveCount(0);
});

test('a visitor sees the demo and can’t change it', async ({ page }) => {
  await page.goto('/publishing');
  await expect(page.getByText('Demo.')).toBeVisible();
  const response = await page.request.post('/publishing/new/upload', { data: { name: 'a.mp4', size: 5000 }, headers: { origin: new URL(page.url()).origin } });
  expect(response.status()).toBe(401);
});

test('a page that breaks is written down', async ({ signIn }) => {
  const { page } = await signIn('viewer');
  await page.goto('/settings');
  await expect(async () => {
    await page.evaluate(() => { window.dispatchEvent(new ErrorEvent('error', { error: new Error('A test broke this page') })); });
    expect(await db`select place from app_errors where message = 'A test broke this page'`).toEqual([{ place: 'browser: /settings' }]);
  }).toPass();
});
