import type { Page } from '@playwright/test';
import type { MeResponse } from '../src/shared/models/api/index.ts';
import { expect, GUEST, learner, teacherAndLearner, test, withTheToken } from './app.ts';
import { heldBack } from './twoUsers.ts';

const COMPUTER_FROM = 900;

function onAComputer(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= COMPUTER_FROM;
}

// The answers to one address: each request waits until the test lets it go, and what was sent is kept.
async function heldAnswers(page: Page, address: string, method: string, status = 204) {
  const answer = heldBack();
  const sent: unknown[] = [];
  await page.route(address, async (route) => {
    if (route.request().method() !== method) {
      return route.fallback();
    }
    sent.push(route.request().postDataJSON() ?? null);
    await answer.done;
    return route.fulfill({ status });
  });
  return { answer, sent };
}

async function signedInAs(page: Page, user: MeResponse) {
  await withTheToken(page);
  await page.route('**/api/v1/users/me', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: user }) : route.fallback(),
  );
}

test.describe('a change of the profile on its way', () => {
  const forms = [
    {
      row: /^Name/,
      address: '**/api/v1/users/me',
      method: 'PATCH',
      fill: (page: Page) => page.getByRole('textbox', { name: 'Name' }).fill('First name'),
    },
    {
      row: /^Time zone/,
      address: '**/api/v1/users/me',
      method: 'PATCH',
      fill: (page: Page) => page.getByLabel('Time zone').selectOption('Europe/Paris'),
    },
    {
      row: /^E-mail/,
      address: '**/api/v1/users/me/email',
      method: 'PUT',
      fill: async (page: Page) => {
        await page.getByLabel('New e-mail').fill('anna.first@example.com');
        await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
      },
    },
  ];

  for (const form of forms) {
    test(`is not sent once more from ${form.row.source} opened again`, async ({ page }) => {
      await signedInAs(page, { ...teacherAndLearner, emailConfirmed: false });
      const { answer, sent } = await heldAnswers(page, form.address, form.method);
      await page.goto('/profile');
      await page.getByRole('link', { name: form.row }).click();
      await form.fill(page);
      await page.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => sent.length).toBe(1);
      await page.getByRole('link', { name: 'Back' }).click();

      await page.getByRole('link', { name: form.row }).click();

      await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
      answer.letGo();
      await expect(page.getByRole('button', { name: 'Save' })).toBeEnabled();
      expect(sent).toHaveLength(1);
    });
  }

  test('the new password is not sent once more from the form opened again', async ({ page }) => {
    test.skip(onAComputer(page), 'On a computer the form stands in the row of the profile');
    await signedInAs(page, teacherAndLearner);
    const { answer, sent } = await heldAnswers(page, '**/api/v1/users/me/password', 'PUT');
    await page.goto('/profile/password');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.getByRole('link', { name: 'Back' }).click();

    await page.getByRole('link', { name: /^Change password/ }).click();

    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    answer.letGo();
    expect(sent).toHaveLength(1);
  });

  test('the switch of the statistics on the profile opened again waits for its answer', async ({
    page,
  }) => {
    await signedInAs(page, teacherAndLearner);
    const { answer, sent } = await heldAnswers(
      page,
      '**/api/v1/users/me/statistics-consent',
      'PUT',
    );
    await page.goto('/profile');
    await page.getByRole('switch', { name: 'Statistics' }).click();
    await expect.poll(() => sent.length).toBe(1);
    await page.getByRole('link', { name: /^Name/ }).click();
    await page.getByRole('link', { name: 'Back' }).click();

    const statistics = page.getByRole('switch', { name: 'Statistics' });
    await expect(statistics).toBeDisabled();
    await expect(statistics).toBeChecked();
    answer.letGo();
    expect(sent).toEqual([{ given: true }]);
  });

  test('the answer of the question after 18 closed with Cancel holds the switch of the profile', async ({
    page,
  }) => {
    await signedInAs(page, { ...teacherAndLearner, statisticsConsentQuestionPending: true });
    const { answer, sent } = await heldAnswers(
      page,
      '**/api/v1/users/me/statistics-consent',
      'PUT',
    );
    await page.goto('/profile');
    const question = page.getByRole('dialog', { name: 'Count how you use ILP?' });
    await question.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => sent.length).toBe(1);
    await question.getByRole('button', { name: 'Cancel' }).click();
    await expect(question).toBeHidden();

    await expect(page.getByRole('switch', { name: 'Statistics' })).toBeDisabled();
    answer.letGo();
    expect(sent).toEqual([{ given: false }]);
  });
});

test.describe('a double click', () => {
  test('sends one sign-out', async ({ page }) => {
    await signedInAs(page, teacherAndLearner);
    const { answer, sent } = await heldAnswers(page, '**/api/v1/sessions/current', 'DELETE');
    await page.goto('/profile');

    await page.getByRole('button', { name: 'Sign out' }).dblclick();
    await expect.poll(() => sent.length).toBe(1);
    answer.letGo();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('sends one request for the role of a teacher', async ({ page }) => {
    await signedInAs(page, learner);
    const { answer, sent } = await heldAnswers(page, '**/api/v1/users/me/teaching', 'PUT');
    await page.goto('/profile');
    await page.getByRole('button', { name: 'I teach' }).click();

    await page.getByRole('button', { name: 'Start teaching' }).dblclick();
    await expect.poll(() => sent.length).toBe(1);
    answer.letGo();

    await expect(page.getByText('You can teach now.')).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  test('on the switch of the statistics sends one choice', async ({ page }) => {
    await signedInAs(page, teacherAndLearner);
    const { answer, sent } = await heldAnswers(
      page,
      '**/api/v1/users/me/statistics-consent',
      'PUT',
    );
    await page.goto('/profile');

    await page.getByRole('switch', { name: 'Statistics' }).dblclick();
    await expect.poll(() => sent.length).toBe(1);
    answer.letGo();

    await expect(page.getByRole('switch', { name: 'Statistics' })).toBeEnabled();
    expect(sent).toHaveLength(1);
  });
});

test.describe('an action not sent yet', () => {
  // The anti-forgery token is asked from the server first: until it comes, nothing has been sent.
  async function theTokenIsLate(page: Page) {
    const token = heldBack();
    await page.route('**/api/v1/languages', async (route) => {
      await token.done;
      await page
        .context()
        .addCookies([{ name: 'XSRF-TOKEN', value: 'a token', url: 'http://localhost:4173' }]);
      return route.fulfill({
        json: [
          { code: 'en', name: 'English' },
          { code: 'ru', name: 'Russian' },
        ],
      });
    });
    return token;
  }

  test('a new password is not sent after Cancel', async ({ page }) => {
    test.skip(!onAComputer(page), 'Cancel stands beside the button on a computer');
    let sent = 0;
    await page.route('**/api/v1/users/me/password', (route) => {
      sent += 1;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/password');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    const token = await theTokenIsLate(page);
    await page.getByRole('button', { name: 'Save password' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('New password', { exact: true })).toHaveCount(0);

    token.letGo();
    // The groups are asked after the token has come: a new password would have gone before them.
    const asked = page.waitForRequest('**/api/v1/learning-links');
    await page.getByRole('link', { name: /^My groups/ }).click();
    await asked;

    expect(sent).toBe(0);
  });

  test.describe('of a guest', () => {
    test.use({ user: GUEST });

    test('a sign-in is not sent after the page was left', async ({ page }) => {
      let sent = 0;
      await page.route('**/api/v1/sessions', (route) => {
        sent += 1;
        return route.fulfill({ status: 201 });
      });
      await page.goto('/sign-in');
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByLabel('Password', { exact: true }).fill('a password of the test');
      const token = await theTokenIsLate(page);
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByRole('link', { name: 'Forgot password?' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();

      token.letGo();
      // The letter is asked after the token has come: a sign-in would have gone before it.
      const asked = page.waitForRequest('**/api/v1/password-reset-letters');
      await page.route('**/api/v1/password-reset-letters', (route) =>
        route.fulfill({ status: 204 }),
      );
      await page.getByLabel('E-mail').fill('anna@example.com');
      await page.getByRole('button', { name: 'Send link' }).click();
      await asked;

      expect(sent).toBe(0);
    });
  });
});

test.describe('a pause of the server', () => {
  test.use({ user: GUEST });

  test('holds the sign-in also on the page opened again', async ({ page }) => {
    await withTheToken(page);
    let sent = 0;
    await page.route('**/api/v1/sessions', (route) => {
      sent += 1;
      return route.fulfill({
        status: 429,
        headers: { 'Retry-After': '120' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      });
    });
    await page.goto('/sign-in');
    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');

    await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    expect(sent).toBe(1);
  });

  test('that comes after the page was left holds the sign-in on the page opened again', async ({
    page,
  }) => {
    await withTheToken(page);
    const answer = heldBack();
    let sent = 0;
    await page.route('**/api/v1/sessions', async (route) => {
      sent += 1;
      await answer.done;
      return route.fulfill({
        status: 429,
        headers: { 'Retry-After': '120' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      });
    });
    await page.goto('/sign-in');
    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect.poll(() => sent).toBe(1);
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
    const answered = page.waitForResponse('**/api/v1/sessions');
    answer.letGo();
    await answered;

    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();

    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    expect(sent).toBe(1);
  });
});

test.describe('a sign-in on its way', () => {
  test.use({ user: GUEST });

  test('is not sent once more from the page opened again', async ({ page }) => {
    await withTheToken(page);
    const answer = heldBack();
    let sent = 0;
    await page.route('**/api/v1/sessions', async (route) => {
      sent += 1;
      await answer.done;
      return route.fulfill({
        status: 401,
        json: { code: 'auth.invalid-credentials', requestId: 'prepared' },
      });
    });
    await page.goto('/sign-in');
    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect.poll(() => sent).toBe(1);
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password');

    await expect(page.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    answer.letGo();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(sent).toBe(1);
  });
});

test.describe('a group left', () => {
  test.use({
    user: { ...learner, roles: ['learner'] },
  });

  test('is not offered to be left again while the list is asked again', async ({ page }) => {
    await withTheToken(page);
    const two = [
      {
        id: 'link-one',
        kind: 'with_teacher',
        groups: [
          { id: 'group-one', name: 'Group one' },
          { id: 'group-two', name: 'Group two' },
        ],
        startedAt: '2026-12-01T10:00:00Z',
        studyLanguage: 'ru',
        teacherName: 'Teacher Tina',
      },
    ];
    let left = false;
    const again = heldBack();
    let afterTheFailures = false;
    await page.route('**/api/v1/learning-links', async (route) => {
      if (!left) {
        return route.fulfill({ json: two });
      }
      if (!afterTheFailures) {
        return route.fulfill({ status: 503, json: { code: 'common.unavailable', requestId: 'r' } });
      }
      await again.done;
      return route.fulfill({ json: [{ ...two[0], groups: [two[0].groups[1]] }] });
    });
    await page.route('**/api/v1/groups/*/membership', (route) => {
      left = true;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).first().click();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    const tryAgain = page.getByRole('button', { name: 'Try again' });
    await expect(tryAgain).toBeVisible({ timeout: 15000 });
    afterTheFailures = true;

    await tryAgain.click();

    await expect(page.getByText('Group one')).toHaveCount(0);
    again.letGo();
    await expect(page.getByText('Group two')).toBeVisible();
  });
});

test.describe('a message of a done action behind an open window', () => {
  test.use({ user: { ...learner, roles: ['learner'] } });

  test('is shown for its time after the window has closed', async ({ page }) => {
    await withTheToken(page);
    await page.clock.install();
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({
        json: [
          {
            id: 'link-one',
            kind: 'with_teacher',
            groups: [{ id: 'group-one', name: 'Group one' }],
            startedAt: '2026-12-01T10:00:00Z',
            studyLanguage: 'ru',
            teacherName: 'Teacher Tina',
          },
        ],
      }),
    );
    const { answer } = await heldAnswers(page, '**/api/v1/groups/*/membership', 'DELETE');
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).click();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Leaving…' })).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'I teach' }).click();
    const question = page.getByRole('dialog', { name: 'Start teaching?' });
    await expect(question).toBeVisible();

    answer.letGo();
    // Behind the window already: only then the time that must not be counted goes by.
    await expect(page.getByText('You left the group.')).toBeAttached();
    await page.clock.runFor(6000);
    await question.getByRole('button', { name: 'Cancel' }).click();

    await expect(page.getByText('You left the group.')).toBeVisible();
  });
});

test.describe('a late translation', () => {
  // As the real server does: the profile read after the change has the new language.
  async function theProfileKeepsTheLanguage(page: Page) {
    let saved = 0;
    let user = teacherAndLearner;
    await page.route('**/api/v1/users/me', (route) => {
      if (route.request().method() !== 'PATCH') {
        return route.fulfill({ json: user });
      }
      saved += 1;
      user = { ...user, ...(route.request().postDataJSON() as Partial<MeResponse>) };
      return route.fulfill({ status: 204 });
    });
    return () => saved;
  }

  test('keeps the form closed until it has come: no other language is chosen in vain', async ({
    page,
  }) => {
    await withTheToken(page);
    const translation = heldBack();
    let asked = false;
    await page.route('**/locales/ru/**', async (route) => {
      asked = true;
      await translation.done;
      return route.fallback();
    });
    await theProfileKeepsTheLanguage(page);
    await page.goto('/profile/language');
    await page.getByLabel('Language').selectOption('ru');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => asked).toBe(true);

    await expect(page.getByLabel('Language')).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    translation.letGo();

    await expect(page.getByText('Язык сохранён.')).toBeVisible();
    await expect(page).toHaveURL(/\/profile$/);
  });

  test('does not close another form opened meanwhile', async ({ page }) => {
    await withTheToken(page);
    const translation = heldBack();
    await page.route('**/locales/ru/**', async (route) => {
      await translation.done;
      return route.fallback();
    });
    const saved = await theProfileKeepsTheLanguage(page);
    await page.goto('/profile/language');
    await page.getByLabel('Language').selectOption('ru');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(saved).toBe(1);
    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('link', { name: /^Name/ }).click();
    // The label of the field changes with the language: the field is found by its name in the form.
    const field = page.locator('input[name="displayName"]');
    await field.fill('A name not saved yet');

    translation.letGo();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');

    await expect(page).toHaveURL(/\/profile\/name$/);
    await expect(field).toHaveValue('A name not saved yet');
  });
});

test.describe('a link from a letter in the same tab', () => {
  test.use({ user: GUEST });

  test('a second link of a new password shows its own form, not the result of the first', async ({
    page,
  }) => {
    test.skip(
      onAComputer(page),
      'The menu of a guest with the sign-in stands at the bottom on a phone',
    );
    await withTheToken(page);
    await page.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
    await page.goto('/password-reset#first');
    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText('Password changed. Sign in with the new password.')).toBeVisible();
    await page.evaluate(() => {
      window.location.hash = 'second';
    });
    await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await page.goBack();

    await expect(page.getByText('Open the link from the letter again.')).toBeVisible();
    await expect(page.getByText('Password changed.')).toHaveCount(0);
  });

  test('the place of a refused first link does not show the success of the second', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/email-confirmations', (route) => {
      const { value } = route.request().postDataJSON() as { value: string };
      return value === 'first'
        ? route.fulfill({
            status: 400,
            json: {
              code: 'common.validation',
              requestId: 'r',
              errors: [{ field: 'value', code: 'unknown' }],
            },
          })
        : route.fulfill({ status: 204 });
    });
    await page.goto('/email-confirmation#first');
    await expect(page.getByText('This link does not work.')).toBeVisible();
    await page.evaluate(() => {
      window.location.hash = 'second';
    });
    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await page.goBack();
    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();

    await page.goBack();

    await expect(page.getByText('Your e-mail is confirmed.')).toHaveCount(0);
  });
});

test.describe('a refused link opened by a user whose address is confirmed', () => {
  test('tells why it was refused', async ({ page }) => {
    await withTheToken(page);
    await page.route('**/api/v1/email-confirmations', (route) =>
      route.fulfill({ status: 409, json: { code: 'auth.link-expired', requestId: 'r' } }),
    );

    await page.goto('/email-confirmation#an-old-link');

    await expect(page.getByText('The link has expired.')).toBeVisible();
    await expect(page.getByText('Your e-mail is already confirmed.')).toHaveCount(0);
  });
});

test.describe('an address written with a percent sign', () => {
  test('opens the password in the row of the profile on a computer', async ({ page }) => {
    test.skip(!onAComputer(page), 'The row holds the form on a computer');
    await page.goto('/profile/%70assword');

    await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
  });

  test('is remembered as the section of the role', async ({ page }) => {
    await page.goto('/%74oday');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('ilp.section')))
      .toBe('/today');
  });

  test.describe('of a guest', () => {
    test.use({ user: GUEST });

    test('offers the other page of a guest', async ({ page }) => {
      test.skip(!onAComputer(page), 'The menu of a guest shows its button on a computer');
      await page.goto('/%73ign-in');

      await expect(page.getByRole('link', { name: 'Create account' }).first()).toBeVisible();
    });
  });
});

test.describe('an address that cannot be one', () => {
  test.use({ user: GUEST });

  test('stops the first screen of a new account', async ({ page }) => {
    await page.goto('/create-account');
    await page.getByLabel('E-mail').fill('anna.example.org');
    await page.getByLabel('Password', { exact: true }).fill('a password long enough');
    await page.getByLabel('Country').selectOption('LT');

    await page.getByRole('button', { name: 'Next' }).click();

    await expect(page.getByText('Enter an e-mail address')).toBeVisible();
    await expect(page.getByText('1/2')).toBeVisible();
  });

  test('is not sent for a forgotten password', async ({ page }) => {
    await withTheToken(page);
    let sent = 0;
    await page.route('**/api/v1/password-reset-letters', (route) => {
      sent += 1;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/forgot-password');
    await page.getByLabel('E-mail').fill('a'.repeat(250) + '@example.org');

    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(page.getByText('At most 254 characters')).toBeVisible();
    expect(sent).toBe(0);
  });
});

test.describe('a correction of the address that cannot be one', () => {
  test.use({ user: { ...teacherAndLearner, emailConfirmed: false } });

  test('is not sent', async ({ page }) => {
    await withTheToken(page);
    let sent = 0;
    await page.route('**/api/v1/users/me/email', (route) => {
      sent += 1;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('anna.example.org');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByText('Enter an e-mail address')).toBeVisible();
    expect(sent).toBe(0);
  });
});

test.describe('the own address corrected with capitals', () => {
  test.use({ user: { ...teacherAndLearner, emailConfirmed: false } });

  test('is taken as the address the server keeps, not as another user', async ({ page }) => {
    await withTheToken(page);
    let user: MeResponse = { ...teacherAndLearner, emailConfirmed: false };
    await page.route('**/api/v1/users/me', (route) =>
      route.request().method() === 'GET' ? route.fulfill({ json: user }) : route.fallback(),
    );
    await page.route('**/api/v1/users/me/email', (route) => {
      const { email } = route.request().postDataJSON() as { email: string };
      // The server keeps an address without spaces around and in lower case.
      user = { ...user, email: email.trim().toLowerCase() };
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('Anna.New@Example.com');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(
      page.getByText('E-mail changed. Confirm it with the link from the new letter.'),
    ).toBeVisible();
    await expect(page.getByText('anna.new@example.com')).toBeVisible();
  });
});
