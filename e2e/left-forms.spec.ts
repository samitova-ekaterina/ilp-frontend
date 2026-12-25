import type { Page } from '@playwright/test';
import type { MeResponse } from '../src/shared/models/api/index.ts';
import { everythingHasGone } from './answers.ts';
import {
  comesBackToTheTab,
  expect,
  GUEST,
  inABusyBrowser,
  learner,
  openWithHistory,
  test,
  withTheToken,
} from './app.ts';
import { aLink, anna, heldBack, Server, signIn } from './twoUsers.ts';

const PASSWORD = 'a password of the test';
const PAUSE = {
  status: 429,
  headers: { 'Retry-After': '600' },
  json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
};
const PAUSE_TEXT = /Too many attempts\. Try again in/;
const WRONG = { status: 401, json: { code: 'auth.invalid-credentials', requestId: 'prepared' } };
const WRONG_TEXT = 'Sign in: Incorrect e-mail or password.';
const unconfirmed: MeResponse = { ...anna, emailConfirmed: false };

type Answer = { status: number; headers?: Record<string, string>; json?: unknown };

const messages = (page: Page) => page.getByRole('region', { name: /^(Messages|Сообщения)$/ });
const submit = (page: Page) => page.locator('form button[type=submit]');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const inTheMenu = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('link', { name, exact: true });

function refusedField(field: string, code: string): Answer {
  return {
    status: 400,
    json: { code: 'common.validation', requestId: 'prepared', errors: [{ field, code }] },
  };
}

// The answers in the order of the requests, the first held back until the test lets it go.
async function answersInTurn(page: Page, address: string, method: string, answers: Answer[]) {
  const first = heldBack();
  let sent = 0;
  await page.route(address, async (route) => {
    if (route.request().method() !== method) {
      return route.fallback();
    }
    const answer = answers.at(sent) ?? { status: 204 };
    sent += 1;
    if (sent === 1) {
      await first.done;
    }
    return route.fulfill(answer);
  });
  return { letGo: first.letGo, sent: () => sent };
}

// The file of a page not opened yet comes when the test lets it: until then the user is on the way to it.
async function heldPage(page: Page, name: string) {
  const file = heldBack();
  let asked = false;
  await page.route(`**/assets/${name}-*.js`, async (route) => {
    asked = true;
    await file.done;
    return route.continue();
  });
  return { letGo: file.letGo, asked: () => asked };
}

function onlyOnAPhone(page: Page): void {
  test.skip(
    (page.viewportSize()?.width ?? 0) >= 768,
    'The menu of a guest has the link this test needs only on a phone',
  );
}

async function fillThePasswords(page: Page): Promise<void> {
  await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill(`${PASSWORD} anew`);
}

async function fillTheRegistration(page: Page): Promise<void> {
  await page.getByLabel('E-mail').fill(anna.email);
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

test.describe('a refusal that comes while the next page is loading', () => {
  test.use({ user: GUEST });

  for (const { name, answer, text } of [
    { name: 'a pause', answer: PAUSE, text: PAUSE_TEXT },
    { name: 'wrong data', answer: WRONG, text: WRONG_TEXT },
  ]) {
    test(`is told on the next page: ${name} of the sign-in`, async ({ page }) => {
      await withTheToken(page);
      const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [answer]);
      const next = await heldPage(page, 'CreateAccountPage');
      await page.goto('/sign-in');
      await signIn(page, anna);
      await expect.poll(answers.sent).toBe(1);
      await inTheMenu(page, 'Create account').click();
      await expect.poll(next.asked).toBe(true);

      answers.letGo();
      await expect(messages(page).getByText(text)).toBeVisible();
      next.letGo();

      await expect(heading(page, 'Create account')).toBeVisible();
      await expect(messages(page).getByText(text)).toBeVisible();
    });
  }

  test('is told once, by the form opened with a slash at the end of its address', async ({
    page,
  }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [WRONG]);
    await page.goto('/sign-in/');
    // The form stands at that address before the menu gives it the other one.
    await page.getByLabel('E-mail').fill(anna.email);
    await inTheMenu(page, 'Sign in').click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await signIn(page, anna);
    await expect.poll(answers.sent).toBe(1);

    answers.letGo();

    await expect(page.getByRole('main').getByText('Incorrect e-mail or password.')).toBeVisible();
    // A message would stay on the next page: nothing is told later either.
    await inTheMenu(page, 'Create account').click();
    await expect(heading(page, 'Create account')).toBeVisible();
    await expect(messages(page).getByText(WRONG_TEXT)).toHaveCount(0);
  });

  test('is told on the next page: a pause of the password in the profile', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me/password', 'PUT', [PAUSE]);
    const next = await heldPage(page, 'DailyQueuePage');
    await page.goto('/profile/password');
    await fillThePasswords(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Today').click();
    await expect.poll(next.asked).toBe(true);

    answers.letGo();
    await expect(messages(page).getByText(PAUSE_TEXT)).toBeVisible();
    next.letGo();

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(messages(page).getByText(PAUSE_TEXT)).toBeVisible();
  });

  test('is told on the next page after the form was opened again and left again', async ({
    page,
  }) => {
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [PAUSE]);
    const next = await heldPage(page, 'ForgotPasswordPage');
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Create account').click();
    await expect(heading(page, 'Create account')).toBeVisible();
    await inTheMenu(page, 'Sign in').click();
    await expect(heading(page, 'Sign in')).toBeVisible();
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect.poll(next.asked).toBe(true);

    answers.letGo();
    next.letGo();

    await expect(heading(page, 'Forgot password')).toBeVisible();
    await expect(messages(page).getByText(PAUSE_TEXT)).toBeVisible();
  });

  test('is told once, by the form, when the user gives up the way', async ({ page }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [WRONG]);
    const next = await heldPage(page, 'CreateAccountPage');
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Create account').click();
    await expect.poll(next.asked).toBe(true);
    answers.letGo();
    await expect(messages(page).getByText(WRONG_TEXT)).toBeVisible();

    await inTheMenu(page, 'Sign in').click();

    await expect(messages(page).getByText(WRONG_TEXT)).toHaveCount(0);
    await expect(page.locator('form').getByText('Incorrect e-mail or password.')).toBeVisible();
    next.letGo();
  });
});

test.describe('a failure of the server that comes while the next page is loading', () => {
  test.use({ user: GUEST });

  test('stays when the user gives up the way: the form does not show it', async ({ page }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [
      { status: 503, json: { code: 'common.unavailable', requestId: 'prepared' } },
    ]);
    const next = await heldPage(page, 'CreateAccountPage');
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Create account').click();
    await expect.poll(next.asked).toBe(true);
    answers.letGo();
    const failure = messages(page).getByText('Sign in: It did not work. Try again in a minute.');
    await expect(failure).toBeVisible();

    await inTheMenu(page, 'Sign in').click();
    await expect(submit(page)).toBeEnabled();

    await expect(failure).toBeVisible();
    next.letGo();
  });
});

// The address is of the next page already, and the form left stays on the screen until the texts have come.
test.describe('an answer that comes while the texts of the next page are loading', () => {
  test.use({ user: GUEST });

  async function goesToToday(page: Page) {
    const texts = heldBack();
    let asked = false;
    await page.route('**/locales/en/today.json', async (route) => {
      asked = true;
      await texts.done;
      return route.continue();
    });
    return {
      letGo: texts.letGo,
      go: async () => {
        await inTheMenu(page, 'Today').click();
        await expect.poll(() => asked).toBe(true);
        await expect(page).toHaveURL(/\/today$/);
      },
    };
  }

  test('does not take the user back to the profile', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me', 'PATCH', [{ status: 204 }]);
    const today = await goesToToday(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await today.go();

    answers.letGo();
    await expect(messages(page).getByText('Name saved.')).toBeVisible();
    today.letGo();

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });

  test('is told once, by the form, when the user comes back before the page is drawn', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me', 'PATCH', [
      refusedField('displayName', 'size'),
    ]);
    const today = await goesToToday(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await today.go();
    answers.letGo();
    const told = messages(page).getByText('Name: At most 100 characters.');
    await expect(told).toBeVisible();

    await page.goBack();

    await expect(told).toHaveCount(0);
    await expect(page.locator('form').getByText('At most 100 characters')).toBeVisible();
    today.letGo();
  });

  for (const browser of ['quick', 'busy']) {
    test(`of an e-mail confirmed meanwhile is told also when the user comes back, in a ${browser} browser`, async ({
      page,
    }) => {
      if (browser === 'busy') {
        await inABusyBrowser(page);
      }
      const server = new Server();
      server.signedIn = unconfirmed;
      await server.serve(page);
      const held = heldBack();
      let asked = false;
      await page.route('**/api/v1/users/me/email', async (route) => {
        asked = true;
        await held.done;
        server.signedIn = anna;
        return route.fulfill({
          status: 409,
          json: { code: 'user.email-already-confirmed', requestId: 'prepared' },
        });
      });
      const today = await goesToToday(page);
      await page.goto('/profile/email');
      await page.getByLabel('New e-mail').fill('new@example.com');
      await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
      await submit(page).click();
      await expect.poll(() => asked).toBe(true);
      await today.go();
      held.letGo();
      const told = messages(page).getByText(/^E-mail: /);
      await expect(told).toBeVisible();
      await expect(page).toHaveURL(/\/today$/);

      await page.goBack();

      await expect(heading(page, 'Profile')).toBeVisible();
      await expect(told).toBeVisible();
      today.letGo();
    });
  }

  test('is not taken away by a form of the same action that has asked for nothing', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me', 'PATCH', [
      refusedField('displayName', 'size'),
    ]);
    const today = await goesToToday(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Profile').click();
    await expect(heading(page, 'Profile')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
    answers.letGo();
    const told = messages(page).getByText('Name: At most 100 characters.');
    await expect(told).toBeVisible();
    await today.go();

    await page.goBack();
    today.letGo();

    await expect(page).toHaveURL(/\/profile\/name$/);
    await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
    await expect(told).toBeVisible();
  });

  test('to a form sent from the page already left is told on the next page', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me', 'PATCH', [
      refusedField('displayName', 'size'),
    ]);
    const today = await goesToToday(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await today.go();
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);

    answers.letGo();
    today.letGo();

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(messages(page).getByText('Name: At most 100 characters.')).toBeVisible();
  });

  test('is told as a refusal of the form left', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me/password', 'PUT', [
      refusedField('currentPassword', 'incorrect'),
    ]);
    const today = await goesToToday(page);
    await page.goto('/profile/password');
    await fillThePasswords(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await today.go();

    answers.letGo();
    today.letGo();

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(
      messages(page).getByText('Change password: Current password is incorrect.'),
    ).toBeVisible();
  });
});

// The page that leads the user somewhere itself does not do it once the user has chosen another way.
test.describe('a page left before its own answer', () => {
  test.use({ user: GUEST });

  for (const { name, answer } of [
    {
      name: 'a taken e-mail',
      answer: { status: 409, json: { code: 'user.email-taken', requestId: 'prepared' } },
    },
    { name: 'a refused password', answer: refusedField('password', 'compromised') },
  ]) {
    test(`the registration does not bring the user back: ${name}`, async ({ page }) => {
      await withTheToken(page);
      const answers = await answersInTurn(page, '**/api/v1/users', 'POST', [answer]);
      const next = await heldPage(page, 'SignInPage');
      await page.goto('/create-account');
      await fillTheRegistration(page);
      await submit(page).click();
      await expect.poll(answers.sent).toBe(1);
      await inTheMenu(page, 'Sign in').click();
      await expect.poll(next.asked).toBe(true);

      answers.letGo();
      await expect(messages(page).getByText(/^Create account: /)).toBeVisible();
      next.letGo();

      await expect(heading(page, 'Sign in')).toBeVisible();
      await expect(page).toHaveURL(/\/sign-in/);
    });
  }

  test('the registration still tells of a taken e-mail when the user stays after all', async ({
    page,
  }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/users', 'POST', [
      { status: 409, json: { code: 'user.email-taken', requestId: 'prepared' } },
    ]);
    const next = await heldPage(page, 'SignInPage');
    await page.goto('/create-account');
    await fillTheRegistration(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Sign in').click();
    await expect.poll(next.asked).toBe(true);
    answers.letGo();
    const told = messages(page).getByText(/^Create account: An account with this e-mail/);
    await expect(told).toBeVisible();

    await inTheMenu(page, 'Create account').click();

    await expect(heading(page, 'Create account')).toBeVisible();
    await expect(submit(page)).toBeEnabled();
    await expect(told).toBeVisible();
    next.letGo();
  });

  test('the registration tells a pause once, by the form, when the user stays after all', async ({
    page,
  }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/users', 'POST', [PAUSE]);
    const next = await heldPage(page, 'SignInPage');
    await page.goto('/create-account');
    await fillTheRegistration(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Sign in').click();
    await expect.poll(next.asked).toBe(true);
    answers.letGo();
    await expect(messages(page).getByText(PAUSE_TEXT)).toBeVisible();

    await inTheMenu(page, 'Create account').click();

    await expect(messages(page).getByText(PAUSE_TEXT)).toHaveCount(0);
    await expect(page.getByRole('main').getByText(PAUSE_TEXT)).toBeVisible();
    next.letGo();
  });

  test('the page of the e-mail does not open its form again on its own way to the profile', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const profile = await heldPage(page, 'ProfilePage');
    await page.goto('/profile/email');
    await expect.poll(profile.asked).toBe(true);

    await expect(page.getByText('Loading…')).toBeVisible();
    await expect(page.getByLabel('New e-mail')).toHaveCount(0);
    profile.letGo();

    await expect(heading(page, 'Profile')).toBeVisible();
  });

  for (const when of ['before the page was opened', 'while its form was open']) {
    test(`the form of an e-mail confirmed ${when} is not seen on the way to another page`, async ({
      page,
    }) => {
      const server = new Server();
      const formWasOpen = when === 'while its form was open';
      server.signedIn = formWasOpen ? unconfirmed : anna;
      await server.serve(page);
      const profile = await heldPage(page, 'ProfilePage');
      const today = await heldPage(page, 'DailyQueuePage');
      await page.goto('/profile/email');
      if (formWasOpen) {
        await expect(page.getByLabel('New e-mail')).toBeVisible();
        server.signedIn = anna;
        await comesBackToTheTab(page);
      }
      await expect.poll(profile.asked).toBe(true);
      await expect(page.getByLabel('New e-mail')).toHaveCount(0);
      // The form came a moment after the press, so every drawing until the next page is watched, not one moment.
      await page.evaluate(() => {
        Object.assign(window, { formSeen: false });
        new MutationObserver(() => {
          if (document.querySelector('main input[type=email]') !== null) {
            Object.assign(window, { formSeen: true });
          }
        }).observe(document.body, { subtree: true, childList: true });
      });

      await inTheMenu(page, 'Today').click();
      await expect.poll(today.asked).toBe(true);
      await page.evaluate(
        () =>
          new Promise((drawn) =>
            requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(drawn, 100))),
          ),
      );
      today.letGo();

      await expect(heading(page, 'Today')).toBeVisible();
      expect(await page.evaluate(() => (window as unknown as { formSeen: boolean }).formSeen)).toBe(
        false,
      );
      profile.letGo();
    });
  }

  test('the form of an e-mail confirmed on the way to another page stays until that page opens', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = unconfirmed;
    await server.serve(page);
    const today = await heldPage(page, 'DailyQueuePage');
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('new@example.com');
    await inTheMenu(page, 'Today').click();
    await expect.poll(today.asked).toBe(true);

    server.signedIn = anna;
    await comesBackToTheTab(page);

    await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(0);
    await everythingHasGone(page, /DailyQueuePage/);
    await expect(page.getByLabel('New e-mail')).toHaveValue('new@example.com');
    today.letGo();
    await expect(heading(page, 'Today')).toBeVisible();
  });

  for (const way of ['Back and Forward', 'Back twice', 'Skip to content']) {
    test(`the page of a confirmed e-mail still leads to the profile after ${way}`, async ({
      page,
    }) => {
      const server = new Server();
      server.signedIn = anna;
      await server.serve(page);
      const profile = await heldPage(page, 'ProfilePage');
      await openWithHistory(page, ['/profile/email', '/profile', '/profile/email']);
      await expect.poll(profile.asked).toBe(true);

      if (way === 'Skip to content') {
        await page.getByRole('link', { name: way }).focus();
        await page.keyboard.press('Enter');
        await expect(page).toHaveURL(/#/);
      } else {
        await page.evaluate(() => window.history.back());
        await expect(page).toHaveURL(/\/profile$/);
        await page.evaluate(
          (forward) => (forward ? window.history.forward() : window.history.back()),
          way === 'Back and Forward',
        );
        await expect(page).toHaveURL(/\/profile\/email$/);
      }
      profile.letGo();

      await expect(heading(page, 'Profile')).toBeVisible();
    });
  }

  test('the page of an e-mail confirmed in the very moment of a press lets the user go', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = unconfirmed;
    await server.serve(page);
    // The answer "who am I" waits in the page itself, so it comes in the same moment as the press.
    await page.addInitScript(() => {
      const asIs = window.fetch;
      Object.assign(window, { held: false, letGo: null });
      window.fetch = async (...asked: Parameters<typeof fetch>) => {
        const answer = await asIs(...asked);
        const address = asked[0] instanceof Request ? asked[0].url : String(asked[0]);
        if ((window as unknown as { held: boolean }).held && address.endsWith('/users/me')) {
          await new Promise<void>((resolve) => {
            Object.assign(window, { letGo: resolve });
          });
        }
        return answer;
      };
    });
    await page.route('**/api/v1/users/me/email', (route) => {
      server.signedIn = anna;
      return route.fulfill({
        status: 409,
        json: { code: 'user.email-already-confirmed', requestId: 'prepared' },
      });
    });
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    await page.evaluate(() => Object.assign(window, { held: true }));
    await submit(page).click();
    await page.waitForFunction(() => (window as unknown as { letGo: unknown }).letGo !== null);

    await inTheMenu(page, 'Today').evaluate((link: HTMLElement) => {
      link.click();
      (window as unknown as { letGo: () => void }).letGo();
    });

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });

  test('the correction of an e-mail confirmed meanwhile does not lead to the profile', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = unconfirmed;
    await server.serve(page);
    const held = heldBack();
    let asked = false;
    await page.route('**/api/v1/users/me/email', async (route) => {
      asked = true;
      await held.done;
      server.signedIn = anna;
      return route.fulfill({
        status: 409,
        json: { code: 'user.email-already-confirmed', requestId: 'prepared' },
      });
    });
    const next = await heldPage(page, 'DailyQueuePage');
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
    await submit(page).click();
    await expect.poll(() => asked).toBe(true);
    await inTheMenu(page, 'Today').click();
    await expect.poll(next.asked).toBe(true);

    held.letGo();
    await expect(messages(page).getByText(/^E-mail: /)).toBeVisible();
    next.letGo();

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
  });
});

test.describe('a refusal told after its form was left', () => {
  test.use({ user: GUEST });

  test('goes when the user has signed in after all', async ({ page }) => {
    const server = new Server();
    await server.serve(page);
    const held = heldBack();
    let first = true;
    await page.route('**/api/v1/sessions', async (route) => {
      if (first) {
        first = false;
        await held.done;
        return route.fulfill(WRONG);
      }
      return route.fallback();
    });
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(() => first).toBe(false);
    await inTheMenu(page, 'Create account').click();
    await expect(heading(page, 'Create account')).toBeVisible();
    held.letGo();
    await expect(messages(page).getByText(WRONG_TEXT)).toBeVisible();

    await inTheMenu(page, 'Sign in').click();
    await expect(heading(page, 'Sign in')).toBeVisible();
    await signIn(page, anna);

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(messages(page).getByText(WRONG_TEXT)).toHaveCount(0);
  });

  test('goes when a guest refused an account signs in', async ({ page }) => {
    const server = new Server();
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users', 'POST', [
      { status: 409, json: { code: 'user.email-taken', requestId: 'prepared' } },
    ]);
    await page.goto('/create-account');
    await fillTheRegistration(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Sign in').click();
    await expect(heading(page, 'Sign in')).toBeVisible();
    answers.letGo();
    await expect(messages(page).getByText(/^Create account: /)).toBeVisible();

    await signIn(page, anna);

    await expect(heading(page, 'Today')).toBeVisible();
    await expect(messages(page).getByText(/^Create account: /)).toHaveCount(0);
  });

  test('of a lost connection goes when the same form is sent again', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    let lost = true;
    await page.route('**/api/v1/users/me', (route) =>
      route.request().method() === 'PATCH' && lost ? route.abort() : route.fallback(),
    );
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await submit(page).click();
    await expect(messages(page).getByText(/^No connection/)).toBeVisible();
    lost = false;

    await submit(page).click();

    await expect(messages(page).getByText('Name saved.')).toBeVisible();
    await expect(messages(page).getByText(/^No connection/)).toHaveCount(0);
  });

  test('goes when the same form is sent again', async ({ page }) => {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    const answers = await answersInTurn(page, '**/api/v1/users/me/password', 'PUT', [
      refusedField('currentPassword', 'incorrect'),
    ]);
    await page.goto('/profile/password');
    await fillThePasswords(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Profile').click();
    await expect(heading(page, 'Profile')).toBeVisible();
    answers.letGo();
    const refusal = messages(page).getByText('Change password: Current password is incorrect.');
    await expect(refusal).toBeVisible();

    await page.goBack();
    await fillThePasswords(page);
    await submit(page).click();

    await expect(messages(page).getByText(/^Password changed\./)).toBeVisible();
    await expect(refusal).toHaveCount(0);
  });

  test('turns to the language of the screen', async ({ page }) => {
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/sessions', 'POST', [WRONG]);
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Create account').click();
    await expect(heading(page, 'Create account')).toBeVisible();
    answers.letGo();
    await expect(messages(page).getByText(WRONG_TEXT)).toBeVisible();
    await messages(page)
      .getByText(WRONG_TEXT)
      .evaluate(() => undefined);

    await page.getByRole('button', { name: 'Русский' }).evaluate((button: HTMLElement) => {
      button.click();
    });

    await expect(messages(page).getByText(/^Вход: /)).toBeVisible();
    await expect(messages(page).getByText(WRONG_TEXT)).toHaveCount(0);
  });

  test('names the age of consent of the chosen country', async ({ page }) => {
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/users', 'POST', [
      refusedField('ageGroup', 'below-consent-age'),
    ]);
    await page.goto('/create-account');
    await fillTheRegistration(page);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Sign in').click();
    await expect(heading(page, 'Sign in')).toBeVisible();

    answers.letGo();

    await expect(messages(page).getByText(/^Create account: .* 14\.$/)).toBeVisible();
  });

  test('names the form of a new password when the server fails', async ({ page }) => {
    onlyOnAPhone(page);
    await withTheToken(page);
    const answers = await answersInTurn(page, '**/api/v1/password-resets', 'POST', [
      { status: 503, json: { code: 'common.unavailable', requestId: 'prepared' } },
    ]);
    await page.goto('/password-reset#a-letter');
    await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
    await submit(page).click();
    await expect.poll(answers.sent).toBe(1);
    await inTheMenu(page, 'Create account').click();
    await expect(heading(page, 'Create account')).toBeVisible();

    answers.letGo();

    await expect(messages(page).getByText(/^New password: .*Try again in a minute/)).toBeVisible();
  });
});

test.describe('a question window left by Back of the browser', () => {
  test.use({ user: learner });

  for (const { name, row, open, confirm, api } of [
    {
      name: 'the role of a teacher',
      row: null,
      open: 'I teach',
      confirm: 'Start teaching',
      api: '**/api/v1/users/me/teaching',
    },
    {
      name: 'the leaving of a group',
      row: /^My groups/,
      open: 'Leave group',
      confirm: 'Leave',
      api: '**/api/v1/groups/*/membership',
    },
  ]) {
    test(`takes back what is not sent: ${name}`, async ({ page }) => {
      await withTheToken(page);
      let sent = 0;
      await page.route(api, (route) => {
        sent += 1;
        return route.fulfill({ status: 204 });
      });
      await page.route('**/api/v1/learning-links', (route) =>
        route.fulfill({ json: [aLink(learner)] }),
      );
      await page.goto('/today');
      await inTheMenu(page, 'Profile').click();
      if (row !== null) {
        await page.getByRole('link', { name: row }).click();
      }
      await page.getByRole('button', { name: open }).click();
      await page.evaluate(() => window.dispatchEvent(new Event('offline')));
      await page.getByRole('dialog').getByRole('button', { name: confirm, exact: true }).click();

      await page.goBack();
      await expect(page.getByRole('dialog')).toBeHidden();
      await page.evaluate(() => window.dispatchEvent(new Event('online')));

      await everythingHasGone(page);
      expect(sent).toBe(0);
    });
  }
});

test.describe('a message of a pause', () => {
  test.use({ user: unconfirmed });

  test('gives the focus of its button to the page when the pause is over', async ({ page }) => {
    await withTheToken(page);
    await page.clock.install();
    await page.route('**/api/v1/email-confirmation-letters', (route) =>
      route.fulfill({ ...PAUSE, headers: { 'Retry-After': '30' } }),
    );
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Send again' }).click();
    await page.getByRole('button', { name: 'Close the message' }).focus();

    await page.clock.runFor(30_000);

    await expect(messages(page).getByText(PAUSE_TEXT)).toHaveCount(0);
    await expect(page.getByRole('main')).toBeFocused();
  });
});
