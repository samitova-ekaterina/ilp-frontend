import type { Page } from '@playwright/test';
import { expect, learner, test, withTheToken } from './app.ts';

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

// Another tab of the same browser that only listens: what it hears is what the application has told it.
async function aListeningTab(page: Page): Promise<() => Promise<unknown[]>> {
  const other = await page.context().newPage();
  await other.goto('/locales/en/common.json');
  await other.evaluate(() => {
    const heard: unknown[] = [];
    Object.assign(window, { heard });
    new BroadcastChannel('ilp.user').addEventListener('message', (event) => heard.push(event.data));
  });
  return () => other.evaluate(() => (window as unknown as { heard: unknown[] }).heard);
}

test('the application itself tells the other tabs after a sign-in and after a sign-out', async ({
  page,
}) => {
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
  const heard = await aListeningTab(page);
  await page.goto('/sign-in');

  await page.getByLabel('E-mail').fill('learner@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a long password of the learner');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect.poll(heard).toEqual(['user-changed']);

  await page.goto('/profile');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await expect.poll(heard).toEqual(['user-changed', 'user-changed']);
});
