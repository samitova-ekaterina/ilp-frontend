import type { Page } from '@playwright/test';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';
import { bob, heldBack, Server, signIn } from './twoUsers.ts';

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

test('a learner corrects the name and reads it in the profile', async ({ page }) => {
  await withTheToken(page);
  let name = 'Liza';
  await page.route('**/api/v1/users/me', (route) =>
    route.request().method() === 'PATCH'
      ? ((name = (route.request().postDataJSON() as { displayName: string }).displayName),
        route.fulfill({ status: 204 }))
      : route.fulfill({ json: { ...learner, displayName: name } }),
  );
  await page.goto('/profile');

  await page.getByRole('link', { name: 'Name Liza' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Liza K.');
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Name Liza K.' })).toBeVisible();
  await expect(page.getByText('Name saved.')).toBeVisible();
});

test('the password is changed on a screen of its own on a phone and in the row of the profile on a computer', async ({
  page,
}, testInfo) => {
  await page.goto('/profile');

  await page.getByRole('link', { name: 'Change password' }).click();

  await expect(page).toHaveURL(/\/profile\/password$/);
  if (testInfo.project.name.endsWith('computer')) {
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    const form = page.getByRole('form', { name: 'Change password' });
    await expect(form.getByLabel('Current password')).toBeVisible();
    await form.getByRole('button', { name: 'Cancel' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('form')).toHaveCount(0);
  } else {
    await expect(page.getByRole('heading', { level: 1, name: 'Change password' })).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/profile$/);
  }
});

test('an error of an action in a question window is closed from the window, by the mouse and by the keyboard', async ({
  page,
}) => {
  await withTheToken(page);
  await page.route('**/api/v1/users/me/teaching', (route) =>
    route.fulfill({ status: 503, json: { code: 'common.internal-error', requestId: 'prepared' } }),
  );
  await page.goto('/profile');
  await page.getByRole('button', { name: 'I teach' }).click();
  const question = page.getByRole('dialog', { name: 'Start teaching?' });
  await question.getByRole('button', { name: 'Start teaching' }).click();
  const close = page.getByRole('button', { name: 'Close the message' });
  await expect(close).toBeVisible();

  await close.click();
  await expect(close).toHaveCount(0);
  await expect(question).toBeVisible();

  await question.getByRole('button', { name: 'Start teaching' }).click();
  await expect(close).toBeVisible();
  // Tab goes round the places of the open window, so the close part of the message is reached from the keyboard.
  for (
    let step = 0;
    step < 6 && !(await close.evaluate((element) => element === document.activeElement));
    step++
  ) {
    await page.keyboard.press('Tab');
  }
  await expect(close).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(close).toHaveCount(0);
  await expect(question).toBeVisible();
});

for (const presses of [1, 2]) {
  test(`the user who signs out gets to the sign-in page also with Back pressed ${presses} time(s) while it loads`, async ({
    page,
  }) => {
    const server = new Server();
    server.accounts = [bob];
    server.signedIn = learner;
    await server.serve(page);
    const deletions: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'DELETE') {
        deletions.push(request.url());
      }
    });
    const code = heldBack();
    let asked = false;
    await page.route('**/assets/SignInPage-*.js', async (route) => {
      asked = true;
      await code.done;
      return route.fallback();
    });
    const sections = page.getByRole('navigation', { name: 'Sections' });
    await page.goto('/today');
    await sections.getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await sections.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await sections.getByRole('link', { name: 'Profile' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => asked).toBe(true);

    for (let press = 0; press < presses; press += 1) {
      await page.goBack();
    }
    code.letGo();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    expect(deletions).toHaveLength(1);
    await signIn(page, bob);
    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  });
}

// The user leaves for the sign-in page from a page that has been loaded anew, and turns Back and Forward on the way.
test.describe('Back and Forward pressed while the sign-in page is loading', () => {
  test.use({ user: GUEST });

  for (const { name, leave, url } of [
    {
      name: 'a sign-out',
      leave: (page: Page) => page.getByRole('button', { name: 'Sign out' }).click(),
      url: /\/sign-in$/,
    },
    {
      name: 'the end of the session',
      leave: (page: Page) => page.getByRole('switch', { name: 'Statistics' }).click(),
      url: /\/sign-in\?from=%2Fprofile$/,
    },
  ]) {
    test(`${name} still ends at the sign-in page`, async ({ page }) => {
      const server = new Server();
      server.signedIn = { ...bob, roles: ['teacher', 'learner'] };
      await server.serve(page);
      await page.route('**/api/v1/users/me/statistics-consent', (route) => {
        server.signedIn = null;
        return route.fulfill({
          status: 401,
          json: { code: 'auth.unauthenticated', requestId: 'prepared' },
        });
      });
      const files = heldBack();
      const asked = new Set<string>();
      await page.goto('/lessons');
      await page
        .getByRole('navigation', { name: 'Sections' })
        .getByRole('link', { name: 'Profile' })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
      await page.reload();
      await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
      await page.route(/\/assets\/(SignInPage|LessonsPage)-.*\.js$/, async (route) => {
        asked.add(route.request().url());
        await files.done;
        return route.continue();
      });

      await leave(page);
      await expect.poll(() => asked.size).toBe(1);
      await page.evaluate(() => window.history.back());
      await expect.poll(() => asked.size).toBe(2);
      await page.evaluate(() => window.history.forward());
      files.letGo();

      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await expect(page).toHaveURL(url);
      await signIn(page, bob);
      await expect(
        page.getByRole('heading', { level: 1, name: /^(Today|Profile)$/ }),
      ).toBeVisible();
    });
  }
});

test.describe('a sign-out when the session is over already', () => {
  test.use({ user: GUEST });

  test('ends at the sign-in page itself, with no message', async ({ page }) => {
    const server = new Server();
    server.signedIn = bob;
    await server.serve(page);
    await page.route('**/api/v1/sessions/current', (route) => {
      server.signedIn = null;
      return route.fulfill({
        status: 401,
        json: { code: 'auth.unauthenticated', requestId: 'prepared' },
      });
    });
    await page.goto('/profile');

    await page.getByRole('button', { name: 'Sign out' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByText('Your session has ended')).toHaveCount(0);
  });
});
