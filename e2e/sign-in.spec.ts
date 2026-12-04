import { expect, test } from './app.ts';

test('the sign-in page opens at the address of the application', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page).toHaveTitle('Sign in - ILP');
  await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('a person chooses Russian on the sign-in page and reads the page in Russian', async ({
  page,
}) => {
  await page.goto('/sign-in');
  const languages = page.getByRole('group', { name: 'Interface language' });
  await expect(languages.getByRole('button', { name: 'English' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await languages.getByRole('button', { name: 'Русский' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Вход' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('button', { name: 'Русский' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
