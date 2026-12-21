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
  await expect(page.getByText('Saved.')).toBeVisible();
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
