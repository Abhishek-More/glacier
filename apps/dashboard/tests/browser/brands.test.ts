// What the Brands page shows about each brand.
import { db, expect, test } from './glacier';

test('each brand shows how many videos it has posted', async ({ signIn, workspace, page: visitor }) => {
  const { page } = await signIn('viewer');
  await db`insert into posts (workspace_id, account_id, media_url, state, publish_at)
    select ${workspace.id}, a.id, 'https://media.test/' || v || '.mp4', 'published', now()
    from accounts a cross join generate_series(1, 12) v where a.workspace_id = ${workspace.id}`;
  await page.goto('/brands');
  const row = page.getByRole('row', { name: /Crux Lab/ });
  await expect(page.getByRole('columnheader', { name: 'Posted' })).toBeVisible();
  await expect(row.getByRole('cell', { name: '12', exact: true })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 800 });
  await expect(row.getByText('12 videos posted')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await visitor.goto('/brands');
  await expect(visitor.getByText('Demo.')).toBeVisible();
  await expect(visitor.getByRole('row').nth(1).getByRole('cell', { name: /^[1-9][\d,]*$/ })).toBeVisible();
});
