import type { Page } from '@playwright/test';
import { expect, learner, test } from './app.ts';

// Another tab of the same browser tells of a sign-in or a sign-out, as the application does after one.
async function anotherTabSignsInOrOut(page: Page): Promise<void> {
  const other = await page.context().newPage();
  await other.goto('/locales/en/common.json');
  await other.evaluate(() => {
    const channel = new BroadcastChannel('ilp.user');
    channel.postMessage('user-changed');
    channel.close();
  });
  await other.close();
}

test('a form opened for one user starts anew for the user who has signed in in another tab', async ({
  page,
}) => {
  await page.goto('/profile/name');
  const field = page.getByRole('textbox', { name: 'Name' });
  await field.fill('A name typed for Anna');
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ json: { ...learner, displayName: 'Bob Brown' } }),
  );

  await anotherTabSignsInOrOut(page);

  await expect(field).toHaveValue('Bob Brown');
  await expect(page.getByRole('heading', { level: 1, name: 'Name' })).toBeVisible();
});

test('a user who has signed out in another tab is taken to the sign-in and told that the session has ended', async ({
  page,
}) => {
  await page.goto('/profile/name');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ status: 401, json: { code: 'auth.unauthenticated', requestId: 'prepared' } }),
  );

  await anotherTabSignsInOrOut(page);

  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in\?from=%2Fprofile%2Fname$/);
  await expect(page.getByRole('alert')).toContainText('session');
});
