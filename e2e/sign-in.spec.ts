import { expect, GUEST, learner, test, withTheToken } from './app.ts';
import { anna, Server, signIn } from './twoUsers.ts';

test.describe('a guest', () => {
  test.use({ user: GUEST });

  test('the sign-in page opens at the address of the application', async ({ page }) => {
    await page.goto('/');

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page).toHaveTitle('Sign in - ILP');
    await expect(page.getByRole('navigation', { name: 'Sections' })).toHaveCount(0);
  });

  test('a user chooses Russian on the sign-in page and reads the page in Russian', async ({
    page,
  }) => {
    await page.goto('/sign-in');
    const russian = page.getByRole('button', { name: 'Русский' });
    await expect(russian).toHaveAttribute('lang', 'ru');

    await russian.click();

    await expect(page.getByRole('heading', { level: 1, name: 'Вход' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.getByRole('button', { name: 'English' })).toHaveAttribute('lang', 'en');
  });

  test('a guest who opens a closed page gets to the sign-in page', async ({ page }) => {
    await page.goto('/library/upload');

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in\?from=%2Flibrary%2Fupload$/);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toHaveCount(0);
  });

  test('a guest signs in and gets to the page that was opened before the sign-in', async ({
    page,
  }) => {
    await withTheToken(page);
    let signedIn = false;
    await page.route('**/api/v1/sessions', (route) => {
      signedIn = true;
      return route.fulfill({ status: 201 });
    });
    await page.route('**/api/v1/users/me', (route) =>
      signedIn
        ? route.fulfill({ json: learner })
        : route.fulfill({
            status: 401,
            json: { code: 'auth.unauthenticated', requestId: 'prepared' },
          }),
    );
    await page.goto('/today');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.getByLabel('E-mail').fill('learner@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a long password of the learner');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });

  test('a guest reads wrong data under the password, and both fields are red', async ({ page }) => {
    await withTheToken(page);
    await page.route('**/api/v1/sessions', (route) =>
      route.fulfill({
        status: 401,
        json: { code: 'auth.invalid-credentials', requestId: 'prepared' },
      }),
    );
    await page.goto('/sign-in');
    const email = page.getByLabel('E-mail');
    const password = page.getByLabel('Password', { exact: true });

    await email.fill('liza@example.com');
    await password.fill('a wrong password');
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: 'Incorrect e-mail or password.' }),
    ).toBeVisible();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveAttribute('aria-invalid', 'true');
    await expect(password).toHaveValue('');
    await expect(page.getByRole('alert').filter({ hasText: 'It did not work.' })).toHaveCount(0);
  });

  test('a guest waits out a pause: the button stays closed and opens again at the end', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.clock.install();
    await page.route('**/api/v1/sessions', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': '40' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      }),
    );
    await page.goto('/sign-in');
    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');
    const button = page.getByRole('button', { name: 'Sign in' });

    await button.click();

    await expect(page.getByText(/^Too many attempts\. Try again in \d+ seconds\.$/)).toBeVisible();
    await expect(button).toBeDisabled();
    await page.clock.runFor(40_000);
    await expect(page.getByText(/Too many attempts/)).toHaveCount(0);
    await expect(button).toBeEnabled();
  });

  test('a guest moves between the two pages of a guest with the address to return to', async ({
    page,
  }, testInfo) => {
    await page.goto('/sign-in?from=%2Ftoday');
    const menu = page.getByRole('navigation', { name: 'Account' });

    await menu.getByRole('link', { name: 'Create account' }).filter({ visible: true }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Create account' })).toBeVisible();
    await expect(page).toHaveURL(/\/create-account\?from=%2Ftoday$/);
    const computer = testInfo.project.name.endsWith('computer');
    await expect(menu.getByRole('list')).toBeVisible({ visible: !computer });
  });
});

test('a user who is signed in gets from the address of the application to the home page', async ({
  page,
}) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await expect(page).toHaveURL(/\/lessons$/);
});

test.describe('a learner', () => {
  test.use({ user: learner });

  test('a learner who opens a page of a teacher gets to the daily queue', async ({ page }) => {
    await page.goto('/students');

    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
    await expect(
      page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Lessons' }),
    ).toHaveCount(0);
  });

  test('a page of a teacher stays closed to a learner when its address is spelled in capitals', async ({
    page,
  }) => {
    await page.goto('/Students/7');

    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });
});

const MONTH =
  /^(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}$/;

// The texts are in English and in Russian: a browser in another language reads the English ones.
for (const locale of ['lt-LT', 'pl-PL']) {
  test.describe(`a guest whose browser is in ${locale}`, () => {
    test.use({ user: GUEST, locale });

    test('reads a pause of the server wholly in English', async ({ page }) => {
      await withTheToken(page);
      await page.route('**/api/v1/sessions', (route) =>
        route.fulfill({
          status: 429,
          headers: { 'Retry-After': '60' },
          json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
        }),
      );
      await page.goto('/sign-in');
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill('a password of the test');

      await page.getByRole('button', { name: 'Sign in' }).click();

      await expect(page.getByText('Too many attempts. Try again in 1 minute.')).toBeVisible();
    });

    test('chooses the month of birth by its English name', async ({ page }) => {
      await page.goto('/create-account');
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill('a password of the test');
      await page.getByLabel('Country').selectOption('LT');
      await page.getByRole('button', { name: 'Next' }).click();
      await page.getByLabel('Age', { exact: true }).selectOption('14-17');

      const months = page.getByLabel('Birth month and year').getByRole('option');

      await expect(months.filter({ hasText: /^January \d{4}$/ }).first()).toBeAttached();
      // Firefox of Playwright crashes when code run in the page reads an element found by its label: only checks here.
      // Only the first line, which asks to choose, is not a month in English.
      await expect(months.filter({ hasNotText: MONTH })).toHaveCount(1);
      await expect(months.first()).not.toHaveText(MONTH);
    });
  });
}

test.describe('a learner who opened a page of a teacher as a guest', () => {
  test.use({ user: GUEST });

  for (const from of ['/lessons', '/students/7']) {
    test(`gets to the own home page after the sign-in: ${from}`, async ({ page }) => {
      const server = new Server();
      await server.serve(page);
      await page.goto(from);
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

      await signIn(page, anna);

      await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
      await expect(page).toHaveURL(/\/today$/);
    });
  }
});
