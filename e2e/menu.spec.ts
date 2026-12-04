import { expect, test } from './app.ts';

test('a person goes from one section to another through the menu', async ({ page }) => {
  await page.goto('/lessons');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();

  await menu.getByRole('link', { name: 'Students' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Students' })).toBeVisible();
  await expect(page).toHaveURL(/\/students$/);
  await expect(menu.getByRole('link', { name: 'Students' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('the menu of a learner stays when a learner opens the library', async ({ page }) => {
  await page.goto('/today');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(page.getByRole('heading', { level: 1, name: 'Daily queue' })).toBeVisible();

  await menu.getByRole('link', { name: 'Library' }).click();

  await expect(page.getByRole('heading', { level: 1, name: "Author's library" })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Today' })).toBeVisible();
  await expect(menu.getByRole('link', { name: 'Lessons' })).toHaveCount(0);
});

test('an unknown address says that nothing is found and keeps the menu', async ({ page }) => {
  await page.goto('/no-such-page');

  await expect(page.getByRole('heading', { level: 1, name: 'Nothing found' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
});
