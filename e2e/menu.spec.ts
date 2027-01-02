import { expect, test } from './app.ts';

test('a user goes from one section to another through the menu', async ({ page }) => {
  await page.goto('/lessons');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();

  await menu.getByRole('link', { name: 'Profile' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(menu.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
});

test('the menu of a learner stays when a learner opens the profile', async ({ page }) => {
  await page.goto('/today');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

  await menu.getByRole('link', { name: 'Profile' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Today' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Lessons' })).toHaveCount(0);
});

test('the menu has only the sections that work, the other pages open by their address', async ({
  page,
}) => {
  await page.goto('/students');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(page.getByRole('heading', { level: 1, name: 'Students' })).toBeVisible();

  const items = menu.getByRole('link');

  await expect(items).toHaveText(['Lessons', 'Library', 'Profile']);
});

test('an unknown address says that nothing is found and keeps the menu', async ({ page }) => {
  await page.goto('/no-such-page');

  await expect(page.getByRole('heading', { level: 1, name: 'Nothing found' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
});
