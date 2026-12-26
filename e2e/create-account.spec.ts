import type { Page } from '@playwright/test';
import { problemsOn } from './axe.ts';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';
import { heldBack } from './twoUsers.ts';

test.use({ user: GUEST });

// The server answers "who am I" with the new user only after the registration.
async function aServerThatRegisters(
  page: Page,
  answer: { status: number; json?: object } = { status: 201 },
) {
  await withTheToken(page);
  const sent: unknown[] = [];
  await page.route('**/api/v1/users', async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill(answer);
  });
  await page.route('**/api/v1/users/me', (route) =>
    sent.length > 0 && answer.status === 201
      ? route.fulfill({ json: { ...learner, emailConfirmed: false } })
      : route.fulfill({
          status: 401,
          json: { code: 'auth.unauthenticated', requestId: 'prepared' },
        }),
  );
  return sent;
}

async function theFirstScreen(page: Page) {
  await page.goto('/create-account');
  await page.getByLabel('E-mail').fill('anna@example.com');
  await page.getByLabel('Password', { exact: true }).fill('a password long enough');
  await page.getByLabel('Country').selectOption('LT');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('2/2')).toBeVisible();
}

async function readAndAgree(page: Page) {
  const terms = page.getByRole('region', { name: 'Terms and policy' });
  await terms.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await page.getByRole('checkbox', { name: 'I agree to the Terms and policy' }).check();
}

test('a guest creates an account and gets to the home screen with the line about the e-mail', async ({
  page,
}) => {
  const sent = await aServerThatRegisters(page);
  await theFirstScreen(page);

  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('learner');
  await readAndAgree(page);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByText('Confirm your e-mail')).toBeVisible();
  expect(sent).toEqual([expect.objectContaining({ ageGroup: 'adult', role: 'learner' })]);
});

test('the second screen has no accessibility errors with the role, the terms and the checkboxes', async ({
  page,
}) => {
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await readAndAgree(page);

  expect(await problemsOn(page)).toEqual([]);
});

test('the second screen of a user up to 17 has no accessibility errors with the month of birth', async ({
  page,
}) => {
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('14-17');
  await expect(page.getByLabel('Birth month and year')).toBeVisible();

  expect(await problemsOn(page)).toEqual([]);
});

test('a guest cannot choose another language while the account is being created in this one', async ({
  page,
}) => {
  await withTheToken(page);
  const answer = heldBack();
  const sent: { interfaceLanguage?: string }[] = [];
  await page.route('**/api/v1/users', async (route) => {
    sent.push(route.request().postDataJSON() as { interfaceLanguage: string });
    await answer.done;
    return route.fulfill({
      status: 409,
      json: { code: 'user.email-taken', requestId: 'prepared', status: 409 },
    });
  });
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('teacher');
  await readAndAgree(page);
  const russian = page.locator('button[lang="ru"]');
  await expect(russian).toBeEnabled();

  await page.getByRole('button', { name: 'Create account' }).click();
  await expect.poll(() => sent.length).toBe(1);

  await expect(russian).toBeDisabled();
  expect(sent[0]?.interfaceLanguage).toBe('en');
  answer.letGo();
  await expect(russian).toBeEnabled();
});

test('an account created right after another language was chosen gets that language', async ({
  page,
}) => {
  const sent = await aServerThatRegisters(page);
  const texts = heldBack();
  let asked = false;
  await page.route('**/locales/ru/**', async (route) => {
    asked = true;
    await texts.done;
    return route.fallback();
  });
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('teacher');
  await readAndAgree(page);

  await page.locator('button[lang="ru"]').click();
  await expect.poll(() => asked).toBe(true);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ interfaceLanguage: 'ru' });
  texts.letGo();
});

test('a guest whose e-mail has an account is brought back to it, with the ways to sign in', async ({
  page,
}) => {
  await aServerThatRegisters(page, {
    status: 409,
    json: { code: 'user.email-taken', requestId: 'prepared', status: 409 },
  });
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('teacher');
  await readAndAgree(page);

  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByText('An account with this e-mail already exists.')).toBeVisible();
  await expect(page.getByLabel('E-mail')).toBeFocused();
  await expect(page.getByRole('link', { name: 'Forgot password?' })).toBeVisible();
});

test('a second refusal of the e-mail brings the guest back to it, also after the first came on the first screen', async ({
  page,
}) => {
  await withTheToken(page);
  const first = heldBack();
  let sent = 0;
  await page.route('**/api/v1/users', async (route) => {
    sent += 1;
    if (sent === 1) {
      await first.done;
    }
    return route.fulfill({
      status: 409,
      json: { code: 'user.email-taken', requestId: 'prepared', status: 409 },
    });
  });
  await page.route('**/api/v1/users/me', (route) =>
    route.fulfill({ status: 401, json: { code: 'auth.unauthenticated', requestId: 'prepared' } }),
  );
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('learner');
  await readAndAgree(page);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect.poll(() => sent).toBe(1);
  await page.goBack();
  await expect(page.getByText('1/2')).toBeVisible();
  first.letGo();
  await expect(page.getByText('An account with this e-mail already exists.')).toBeVisible();
  await page.getByLabel('E-mail').fill('anna.other@example.com');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('2/2')).toBeVisible();
  const create = page.getByRole('button', { name: 'Create account' });
  if (await create.isDisabled()) {
    await readAndAgree(page);
  }

  await create.click();

  await expect(page.getByText('1/2')).toBeVisible();
  await expect(page.getByLabel('E-mail')).toBeFocused();
  expect(sent).toBe(2);
});

test('a guest who gives up the way to another page finds the form open, and the account is asked for once by a new press', async ({
  page,
}) => {
  const sent = await aServerThatRegisters(page);
  const nextPage = heldBack();
  await page.route('**/assets/ForgotPasswordPage-*.js', async (route) => {
    await nextPage.done;
    return route.fallback();
  });
  await theFirstScreen(page);
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('learner');
  await readAndAgree(page);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  const create = page.locator('main form button[type=submit]');
  await create.click();
  await expect(create).toBeDisabled();
  await page.evaluate(() => {
    window.history.pushState({ idx: 100, key: 'next', usr: null }, '', '/forgot-password');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
  await expect(page.getByText('Loading…')).toBeVisible();

  await page.goBack();

  await expect(create).toBeEnabled();
  await expect(page.getByLabel('Role')).toBeEnabled();
  // What waited for the network goes at this event itself: it would stand before the one asked for below.
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await create.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  expect(sent).toHaveLength(1);
  nextPage.letGo();
});
