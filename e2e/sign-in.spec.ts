import { expect, GUEST, learner, test } from './app.ts';

test.describe('a guest', () => {
  test.use({ person: GUEST });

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

  test('a guest who opens a closed page gets to the sign-in page', async ({ page }) => {
    await page.goto('/library/upload');

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in\?from=%2Flibrary%2Fupload$/);
    await expect(page.getByRole('navigation')).toHaveCount(0);
  });
});

test('a person who is signed in gets from the address of the application to the home page', async ({
  page,
}) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await expect(page).toHaveURL(/\/lessons$/);
});

test.describe('a learner', () => {
  test.use({ person: learner });

  test('a learner who opens a page of a teacher gets to the daily queue', async ({ page }) => {
    await page.goto('/students');

    await expect(page.getByRole('heading', { level: 1, name: 'Daily queue' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
    await expect(
      page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Lessons' }),
    ).toHaveCount(0);
  });

  test('a page of a teacher stays closed to a learner when its address is spelled in capitals', async ({
    page,
  }) => {
    await page.goto('/Students/7');

    await expect(page.getByRole('heading', { level: 1, name: 'Daily queue' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });
});
