import type { Page } from '@playwright/test';
import type { MeResponse } from '../src/shared/models/api/index.ts';
import { expect, GUEST, learner, teacherAndLearner, test, withTheToken } from './app.ts';
import { anna, heldBack, Server, signIn } from './twoUsers.ts';

const PASSWORD = 'a password of the test';
const PAUSE = /Too many attempts\. Try again in/;
const unconfirmed: MeResponse = { ...teacherAndLearner, emailConfirmed: false };

function pauseOf(seconds: number) {
  return {
    status: 429,
    headers: { 'Retry-After': String(seconds) },
    json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
  };
}

const submit = (page: Page) => page.locator('form button[type=submit]');

async function fillTheRegistration(page: Page): Promise<void> {
  await page.getByLabel('E-mail').fill('anna@example.com');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Country').selectOption('LT');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Age', { exact: true }).selectOption('adult');
  await page.getByLabel('Role').selectOption('teacher');
  await page
    .getByRole('region', { name: 'Terms and policy' })
    .evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await page.getByRole('checkbox', { name: 'I agree to the Terms and policy' }).check();
}

// Every form with the place of the button at the bottom of a phone.
const FORMS: {
  name: string;
  user: MeResponse | null;
  path: string;
  api: string;
  fill: (page: Page) => Promise<unknown>;
  field?: { name: string; code: string; text: string };
}[] = [
  {
    name: 'the sign-in',
    user: GUEST,
    path: '/sign-in',
    api: '**/api/v1/sessions',
    fill: async (page) => {
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    },
  },
  {
    name: 'the registration',
    user: GUEST,
    path: '/create-account',
    api: '**/api/v1/users',
    fill: fillTheRegistration,
  },
  {
    name: 'a forgotten password',
    user: GUEST,
    path: '/forgot-password',
    api: '**/api/v1/password-reset-letters',
    fill: (page) => page.getByLabel('E-mail').fill('anna@example.com'),
    field: { name: 'email', code: 'size', text: 'At most 254 characters' },
  },
  {
    name: 'a new password by a letter',
    user: GUEST,
    path: '/password-reset#a-letter',
    api: '**/api/v1/password-resets',
    fill: (page) => page.getByLabel('New password', { exact: true }).fill(PASSWORD),
    field: { name: 'password', code: 'compromised', text: 'Found among leaked passwords' },
  },
  {
    name: 'the name',
    user: unconfirmed,
    path: '/profile/name',
    api: '**/api/v1/users/me',
    fill: (page) => page.getByRole('textbox', { name: 'Name' }).fill('Nina'),
    field: { name: 'displayName', code: 'size', text: 'At most 100 characters' },
  },
  {
    name: 'the time zone',
    user: unconfirmed,
    path: '/profile/time-zone',
    api: '**/api/v1/users/me',
    fill: (page) => page.getByLabel('Time zone').selectOption('Europe/Paris'),
  },
  {
    name: 'the language',
    user: unconfirmed,
    path: '/profile/language',
    api: '**/api/v1/users/me',
    fill: (page) => page.getByLabel('Language').selectOption('ru'),
  },
  {
    name: 'the e-mail',
    user: unconfirmed,
    path: '/profile/email',
    api: '**/api/v1/users/me/email',
    fill: async (page) => {
      await page.getByLabel('New e-mail').fill('new@example.com');
      await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    },
    field: { name: 'currentPassword', code: 'incorrect', text: 'Current password is incorrect' },
  },
  {
    name: 'the password',
    user: unconfirmed,
    path: '/profile/password',
    api: '**/api/v1/users/me/password',
    fill: async (page) => {
      await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
      await page.getByLabel('New password', { exact: true }).fill(`${PASSWORD} anew`);
    },
    field: { name: 'password', code: 'compromised', text: 'Found among leaked passwords' },
  },
];

test.describe('a line that appears on a low screen of a phone', () => {
  test.skip(
    ({ viewport }) => (viewport?.width ?? 0) >= 768,
    'On a computer the button stands under the form',
  );

  for (const form of FORMS) {
    for (const height of [740, 680, 440]) {
      test.describe(`${form.name}, ${height} px high`, () => {
        test.use({ user: form.user });

        for (const refused of form.field ? (['a pause', 'a field'] as const) : ['a pause']) {
          test(`stands above the button: ${refused}`, async ({ page }) => {
            await page.setViewportSize({ width: 360, height });
            await withTheToken(page);
            await page.route(form.api, (route) =>
              route.request().method() === 'GET'
                ? route.fallback()
                : route.fulfill(
                    refused === 'a pause'
                      ? pauseOf(60)
                      : {
                          status: 400,
                          json: {
                            code: 'common.validation',
                            requestId: 'prepared',
                            errors: [{ field: form.field?.name, code: form.field?.code }],
                          },
                        },
                  ),
            );
            await page.goto(form.path);
            await form.fill(page);
            await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));

            await submit(page).click();

            const line = page.getByText(refused === 'a pause' ? PAUSE : form.field!.text);
            await expect(line).toBeVisible();
            // Visible for Playwright is also what stands under another element: the two edges are compared.
            await expect(async () => {
              const [text, button] = await Promise.all([
                line.boundingBox(),
                submit(page).boundingBox(),
              ]);
              expect(text!.y).toBeGreaterThanOrEqual(0);
              expect(text!.y + text!.height).toBeLessThanOrEqual(button!.y);
            }).toPass({ timeout: 5_000 });
          });
        }
      });
    }
  }
});

test.describe('why no account was created', () => {
  test.use({ user: GUEST });

  for (const { name, answer, words } of [
    { name: 'a pause', answer: pauseOf(60), words: PAUSE },
    {
      name: 'changed terms',
      answer: {
        status: 400,
        json: {
          code: 'common.bad-request',
          requestId: 'prepared',
          errors: [{ field: 'acceptedPolicyVersion', code: 'outdated' }],
        },
      },
      words: 'The terms have changed. Read them again and agree.',
    },
  ]) {
    test(`is told on the first screen after Back: ${name}`, async ({ page }) => {
      await withTheToken(page);
      const held = heldBack();
      let sent = 0;
      await page.route('**/api/v1/users', async (route) => {
        sent += 1;
        await held.done;
        return route.fulfill(answer);
      });
      await page.goto('/create-account');
      await fillTheRegistration(page);
      await submit(page).click();
      await expect.poll(() => sent).toBe(1);
      await page.goBack();
      await expect(page.getByText('1/2')).toBeVisible();

      held.letGo();

      await expect(page.getByText(words)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
    });
  }
});

test.describe('a refused field of the second screen of the registration', () => {
  test.use({ user: GUEST });

  for (const { field, code, text } of [
    { field: 'role', code: 'teacher-under-18', text: /^Role: / },
    { field: 'birthMonth', code: 'out-of-range', text: /^Birth month and year: / },
    { field: 'ageGroup', code: 'below-consent-age', text: /^Age: .*14/ },
  ]) {
    test(`is told by its name on the first screen after Back: ${field}`, async ({ page }) => {
      await withTheToken(page);
      const held = heldBack();
      let sent = 0;
      await page.route('**/api/v1/users', async (route) => {
        sent += 1;
        await held.done;
        return route.fulfill({
          status: 400,
          json: { code: 'common.validation', requestId: 'prepared', errors: [{ field, code }] },
        });
      });
      await page.goto('/create-account');
      await fillTheRegistration(page);
      await submit(page).click();
      await expect.poll(() => sent).toBe(1);
      await page.goBack();
      await expect(page.getByText('1/2')).toBeVisible();

      held.letGo();

      await expect(page.getByRole('main').getByText(text)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
    });
  }
});

test.describe('a refusal of the age or of the role after another choice', () => {
  test.use({ user: GUEST });

  async function isRefused(page: Page, field: string, code: string): Promise<void> {
    await withTheToken(page);
    await page.route('**/api/v1/users', (route) =>
      route.fulfill({
        status: 400,
        json: { code: 'common.validation', requestId: 'prepared', errors: [{ field, code }] },
      }),
    );
    await page.goto('/create-account');
    await fillTheRegistration(page);
    await submit(page).click();
  }
  const back = async (page: Page) => {
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page.getByText('1/2')).toBeVisible();
  };

  test('is not told of another age', async ({ page }) => {
    await isRefused(page, 'role', 'unknown');
    await expect(page.getByText('Check this field')).toBeVisible();
    await page.getByLabel('Age', { exact: true }).selectOption('14-17');

    await back(page);

    await expect(page.getByText(/^Role: /)).toHaveCount(0);
  });

  test('is not told of the month of birth with another country', async ({ page }) => {
    await isRefused(page, 'birthMonth', 'out-of-range');
    await back(page);
    await expect(page.getByText(/^Birth month and year: /)).toBeVisible();

    await page.getByLabel('Country').selectOption('PL');

    await expect(page.getByText(/^Birth month and year: /)).toHaveCount(0);
  });

  test('is not told of another country', async ({ page }) => {
    await isRefused(page, 'ageGroup', 'below-consent-age');
    await expect(page.getByText(/from the age of 14\.$/)).toBeVisible();
    await back(page);
    await expect(page.getByText(/^Age: /)).toBeVisible();

    await page.getByLabel('Country').selectOption('PL');

    await expect(page.getByText(/^Age: /)).toHaveCount(0);
  });
});

test.describe('the second screen of the registration without a country', () => {
  test.use({ user: GUEST });

  test('leads back to the first one, which has the country to choose', async ({ page }) => {
    await page.goto('/create-account');
    await page.getByLabel('E-mail').fill('anna@example.com');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByLabel('Country').selectOption('LT');
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('2/2')).toBeVisible();
    await page.goBack();
    await page.getByLabel('Country').selectOption('');

    await page.goForward();

    await expect(page.getByLabel('Country')).toBeVisible();
    await expect(page.getByText('1/2')).toBeVisible();
    await expect(page.getByText('Under 0')).toHaveCount(0);
  });
});

test.describe('a pause of no seconds', () => {
  test.use({ user: GUEST });

  test('is still told', async ({ page }) => {
    await withTheToken(page);
    await page.route('**/api/v1/sessions', (route) => route.fulfill(pauseOf(0)));
    await page.goto('/sign-in');
    await FORMS[0].fill(page);
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));

    await submit(page).click();

    await expect(page.getByText('Too many attempts. Try again in 1 second.')).toBeVisible();
  });
});

test.describe('a pause that is over', () => {
  test.use({ user: { ...learner, emailConfirmed: false } });

  test('takes the message of Send again away, and the letter is sent again', async ({ page }) => {
    await withTheToken(page);
    await page.clock.install();
    const answers = [pauseOf(50), { status: 204 }];
    await page.route('**/api/v1/email-confirmation-letters', (route) =>
      route.fulfill(answers.shift()),
    );
    await page.goto('/profile');
    const again = page.getByRole('button', { name: 'Send again' });
    await again.click();
    await expect(page.getByText('Try again in 50 seconds.')).toBeVisible();

    await page.clock.runFor(40_000);
    await expect(page.getByText('Try again in 50 seconds.')).toBeVisible();
    await page.clock.runFor(10_000);

    await expect(page.getByText('Try again in 50 seconds.')).toHaveCount(0);
    await again.click();
    await expect(page.getByText('Letter sent.')).toBeVisible();
  });
});

test.describe('the pause of the sign-in after a new password by a letter', () => {
  test.use({ user: GUEST });

  // The server lifts the pause for the owner of the letter; for anyone else it says the pause again.
  for (const own of [true, false]) {
    test(`is asked from the server: the letter of ${own ? 'the same' : 'another'} account`, async ({
      page,
    }) => {
      const server = new Server();
      await server.serve(page);
      let paused = true;
      await page.route('**/api/v1/sessions', (route) =>
        paused ? route.fulfill(pauseOf(600)) : route.fallback(),
      );
      await page.route('**/api/v1/password-resets', (route) => {
        paused = !own;
        return route.fulfill({ status: 204 });
      });
      await page.goto('/sign-in');
      await signIn(page, anna);
      await expect(page.getByText(PAUSE)).toBeVisible();
      await expect(submit(page)).toBeDisabled();
      await page.evaluate(() => {
        window.history.pushState({ idx: 1, key: 'letter', usr: null }, '', '/password-reset#own');
        window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
      });
      await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
      await page.getByRole('button', { name: 'Save password' }).click();
      await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
      await expect(submit(page)).toBeEnabled();

      await signIn(page, anna);

      if (own) {
        await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
      } else {
        await expect(page.getByText(PAUSE)).toBeVisible();
        await expect(submit(page)).toBeDisabled();
      }
    });
  }
});

test.describe('an answer 401 without a body to a guest', () => {
  test.use({ user: GUEST });

  for (const form of FORMS.filter(({ user }) => user === GUEST)) {
    test(`is told once by the form: ${form.name}`, async ({ page }) => {
      await withTheToken(page);
      await page.route(form.api, (route) => route.fulfill({ status: 401 }));
      await page.goto(form.path);
      await form.fill(page);

      await submit(page).click();

      await expect(page.getByText('It did not work.')).toHaveCount(1);
      await expect(page.getByText('It did not work.')).toBeVisible();
      await expect(submit(page)).toBeEnabled();
      await expect(page.getByText(/Your session has ended/)).toHaveCount(0);
    });
  }

  test('is told on the page of a link that confirms the e-mail, with Try again', async ({
    page,
  }) => {
    await withTheToken(page);
    const answers = [{ status: 401 }, { status: 204 }];
    await page.route('**/api/v1/email-confirmations', (route) => route.fulfill(answers.shift()));
    await page.goto('/email-confirmation#of-the-letter');
    await expect(page.getByText('It did not work.')).toHaveCount(1);

    await page.getByRole('button', { name: 'Try again' }).click();

    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
  });
});

test.describe('the pause of the links that confirm an e-mail', () => {
  test.use({ user: GUEST });

  test('holds the next link too, which is checked by itself at the end', async ({ page }) => {
    await withTheToken(page);
    await page.clock.install();
    const sent: unknown[] = [];
    await page.route('**/api/v1/email-confirmations', (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill(sent.length === 1 ? pauseOf(300) : { status: 204 });
    });
    await page.goto('/email-confirmation#one');
    await expect(page.getByText('Try again in 5 minutes.')).toBeVisible();

    await page.evaluate(() => {
      window.location.hash = '#two';
    });
    await expect(page).toHaveURL(/\/email-confirmation$/);
    await expect(page.getByText(/This link will then be checked by itself/)).toBeVisible();
    await page.clock.runFor(240_000);
    await expect(
      page.getByText(/Try again in 1 minute\.|Try again in \d+ seconds\./),
    ).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }]);
    await page.clock.runFor(61_000);

    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }, { value: 'two' }]);
  });
});

test.describe('a month of birth no longer offered when the network is back', () => {
  test.use({ user: GUEST });

  for (const left of [false, true]) {
    test(`is not sent: the user ${left ? 'on the first screen reads why' : 'is back at its field'}`, async ({
      page,
    }) => {
      await withTheToken(page);
      let sent = 0;
      await page.route('**/api/v1/users', (route) => {
        sent += 1;
        return route.fulfill({ status: 201 });
      });
      await page.clock.install({ time: new Date('2026-12-31T23:59:00Z') });
      await page.goto('/create-account');
      await fillTheRegistration(page);
      await page.getByLabel('Age', { exact: true }).selectOption('14-17');
      await page.getByLabel('Birth month and year').selectOption('2008-12');
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await submit(page).click();
      await expect(submit(page)).toBeDisabled();
      await page.goBack();
      if (!left) {
        await page.goForward();
        await expect(page.getByText('2/2')).toBeVisible();
      }

      await page.clock.runFor(120_000);
      await page.evaluate(() => window.dispatchEvent(new Event('online')));

      const words = /This month does not fit the age you chose/;
      await expect(page.getByText(words)).toBeVisible();
      if (left) {
        await expect(page.getByText(/^Birth month and year: This month/)).toBeVisible();
      } else {
        await expect(page.getByLabel('Birth month and year')).toBeFocused();
        await expect(submit(page)).toBeEnabled();
      }
      expect(sent).toBe(0);
    });
  }
});
