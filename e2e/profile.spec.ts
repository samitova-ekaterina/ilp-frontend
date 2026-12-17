import { expect, learner, test, withTheToken } from './app.ts';

test.use({ user: learner });

test('a learner signs in, opens the profile and signs out', async ({ page }) => {
  await withTheToken(page);
  let signedIn = false;
  await page.route('**/api/v1/sessions', (route) => {
    signedIn = true;
    return route.fulfill({ status: 201 });
  });
  await page.route('**/api/v1/sessions/current', (route) => {
    signedIn = false;
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/users/me', (route) =>
    signedIn
      ? route.fulfill({ json: learner })
      : route.fulfill({
          status: 401,
          json: { code: 'auth.unauthenticated', requestId: 'prepared' },
        }),
  );
  await page.goto('/sign-in');
  await page.getByLabel('E-mail').fill('learner@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a long password of the learner');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Profile' })
    .click();

  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'My groups 0 groups' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'I teach' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a learner opens the groups from the profile and goes back', async ({ page }) => {
  await page.goto('/profile');

  await page.getByRole('link', { name: /^My groups/ }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'My groups' })).toBeVisible();
  await expect(page.getByText('You are not in any group yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});
