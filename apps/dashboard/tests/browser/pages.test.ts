// Every page opens without breaking, for visitors and signed-in people, on a computer and a phone.
import { globSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './glacier';
import type { Page } from '@playwright/test';

const app = join(import.meta.dirname, '../../app');
// Found by itself, so a new page is tested too. Pages about one brand or video need its id.
const pages = globSync('**/page.tsx', { cwd: app }).filter(path => !path.includes('[')).map(path => `/${path.replace(/\/?page\.tsx$/, '')}`).sort();
const SIZES = { computer: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };

async function open(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBeLessThan(400);
  await expect(page.locator('body')).toContainText(/\w{3}/);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('Couldn\'t load the dashboard')).toHaveCount(0);
  const beyond = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(beyond, `${path} runs ${beyond}px off the side`).toBeLessThanOrEqual(0);
}

for (const [size, viewport] of Object.entries(SIZES)) test.describe(`on a ${size}`, () => {
  test.use({ viewport });
  for (const path of pages) test(`the demo opens ${path}`, async ({ page }) => open(page, path));
  test('an owner can open every page', async ({ signIn, workspace }) => {
    const { page } = await signIn('owner');
    await page.setViewportSize(viewport);
    // Customers don't have the operator's pages.
    for (const path of [...pages.filter(path => !['/videos', '/costs'].includes(path)), `/brands/${workspace.brand}`, `/brands/${workspace.brand}/replies`]) await open(page, path);
  });
});
