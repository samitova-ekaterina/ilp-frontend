import type { Page, Route } from '@playwright/test';
import { everythingHasGone, untilUsed } from './answers.ts';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';
import { anna, bob, type Held, heldBack, Server } from './twoUsers.ts';

const COMPUTER_FROM = 768;
const OPEN_AGAIN = 'Open the link from the letter again.';
const CHANGED = 'Password changed. Sign in with the new password.';
const PASSWORD = 'a long new password';

function refused(code: string, errors?: { field: string; code: string }[]) {
  return { status: errors ? 400 : 409, json: { code, requestId: 'prepared', errors } };
}

const EXPIRED = refused('auth.link-expired');
const LEAKED = refused('common.bad-request', [{ field: 'password', code: 'compromised' }]);

type Answer = { status: number; json?: unknown };

// The server answers each link by its value; what was sent is kept, and an answer may be held back.
async function theServerTakes(
  page: Page,
  api: 'password-resets' | 'email-confirmations',
  answers: Record<string, Answer>,
  held?: Held,
) {
  const sent: { value: string; password?: string }[] = [];
  await page.route(`**/api/v1/${api}`, async (route) => {
    const body = route.request().postDataJSON() as { value: string; password?: string };
    sent.push(body);
    await held?.done;
    return route.fulfill(answers[body.value] ?? { status: 204 });
  });
  return sent;
}

const gone = (route: Route) => route.fulfill({ status: 404 });

const field = (page: Page) => page.getByLabel('New password', { exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save password' });

async function savesThePassword(page: Page, password = PASSWORD): Promise<void> {
  await field(page).fill(password);
  await save(page).click();
}

// The address is clean before the page has drawn the link: React works by messages, so it is given its turns first.
async function theLinkIsDrawn(page: Page): Promise<void> {
  await expect(page).toHaveURL(/\/(password-reset|email-confirmation)$/);
  await page.evaluate(async () => {
    for (let turn = 0; turn < 20; turn += 1) {
      await new Promise((done) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = done;
        port2.postMessage(null);
      });
    }
  });
}

// A link opened in the same tab, as from a letter read in it: the address changes only after #.
async function opensTheLink(page: Page, value: string): Promise<void> {
  await page.evaluate((hash) => {
    window.location.hash = hash;
  }, value);
  await theLinkIsDrawn(page);
}

// The letter opened from another page of the same tab, whose code has been loaded already.
async function opensTheLetter(page: Page, value: string): Promise<void> {
  await page.evaluate((hash) => {
    window.history.pushState({ idx: 101, key: hash, usr: null }, '', `/email-confirmation#${hash}`);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, value);
  await theLinkIsDrawn(page);
}

async function entryOfTheHistory(page: Page): Promise<string> {
  return page.evaluate(() => JSON.stringify(window.history.state));
}

// The page is left by a link of the application, on a phone and on a computer alike.
async function leaves(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.history.pushState({ idx: 100, key: 'left', usr: null }, '', '/sign-in');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
}

const network = (page: Page, event: 'offline' | 'online') =>
  page.evaluate((name) => window.dispatchEvent(new Event(name)), event);

// A changing request without the token asks for it here.
const TOKEN_SOURCE = '/api/v1/languages';

// A request waits before it is sent: for the network, or for the token that protects a change.
const WAITS = ['for the network', 'for the token'] as const;

async function makesRequestsWait(page: Page, wait: (typeof WAITS)[number]) {
  if (wait === 'for the network') {
    await withTheToken(page);
    return {
      begin: () => network(page, 'offline'),
      isWaiting: () => Promise.resolve(true),
      end: () => network(page, 'online'),
    };
  }
  const token = heldBack();
  let asked = false;
  let begun = false;
  await page.route('**/api/v1/languages', async (route) => {
    if (begun) {
      asked = true;
      await token.done;
      await withTheToken(page);
      return route.fulfill({ json: [] });
    }
    return route.fallback();
  });
  return {
    begin: () => {
      begun = true;
      return Promise.resolve();
    },
    isWaiting: () => Promise.resolve(asked),
    end: () => untilUsed(page, TOKEN_SOURCE, token.letGo),
  };
}

test.describe('an entry of the history holds its own link', () => {
  test.use({ user: GUEST });

  for (const how of ['by its full address', 'by the part after #'] as const) {
    test(`a password typed for the second link, opened ${how}, does not stay on the first`, async ({
      page,
    }) => {
      await withTheToken(page);
      const sent = await theServerTakes(page, 'password-resets', {});
      await page.goto('/password-reset#first');
      await expect(field(page)).toBeVisible();
      await expect(page).toHaveURL(/\/password-reset$/);
      const first = await entryOfTheHistory(page);
      if (how === 'by its full address') {
        await page.goto('/password-reset#second');
      } else {
        await opensTheLink(page, 'second');
      }
      await expect.poll(() => entryOfTheHistory(page)).not.toBe(first);
      await field(page).fill('typed for the second link');

      await page.goBack();

      await expect.poll(() => entryOfTheHistory(page)).toBe(first);
      await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
      await expect(field(page)).toHaveCount(0);
      expect(sent).toEqual([]);
    });
  }

  test('going back from a changed password shows why the first link was refused', async ({
    page,
  }) => {
    await withTheToken(page);
    await theServerTakes(page, 'password-resets', { first: EXPIRED });
    await page.goto('/password-reset#first');
    await savesThePassword(page);
    await expect(page.getByText('The link has expired.')).toBeVisible();
    await opensTheLink(page, 'second');
    await savesThePassword(page);
    await expect(page.getByText(CHANGED)).toBeVisible();

    await page.goBack();

    await expect(page.getByText('The link has expired.')).toBeVisible();
    await expect(page.getByText(CHANGED)).toHaveCount(0);
    await page.goForward();
    await expect(page.getByText(CHANGED)).toBeVisible();
  });

  test('going back from a confirmed address shows why the first link was refused', async ({
    page,
  }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'email-confirmations', { first: EXPIRED });
    await page.goto('/email-confirmation#first');
    await expect(page.getByText('The link has expired.')).toBeVisible();
    await opensTheLink(page, 'second');
    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();

    await page.goBack();

    await expect(page.getByText('The link has expired.')).toBeVisible();
    await expect(page.getByText('Your e-mail is confirmed.')).toHaveCount(0);
    await page.goForward();
    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent.map(({ value }) => value)).toEqual(['first', 'second']);
  });

  test('"Skip to content" keeps the link, and so does going back from it', async ({ page }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'password-resets', {});
    await page.goto('/password-reset#first');
    await field(page).fill(PASSWORD);

    await page.getByRole('link', { name: 'Skip to content' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#content$/);
    await expect(field(page)).toHaveValue(PASSWORD);
    await page.goBack();
    await expect(page).toHaveURL(/\/password-reset$/);
    await expect(field(page)).toHaveValue(PASSWORD);
    await save(page).click();

    await expect(page.getByText(CHANGED)).toBeVisible();
    expect(sent).toEqual([{ value: 'first', password: PASSWORD }]);
  });
});

for (const wait of WAITS) {
  test.describe(`a change that waits ${wait}`, () => {
    test.describe('of a guest', () => {
      test.use({ user: GUEST });

      for (const way of ['the page is left', 'another link is opened'] as const) {
        test(`the new password is not sent once ${way}`, async ({ page }) => {
          const sending = await makesRequestsWait(page, wait);
          const sent = await theServerTakes(page, 'password-resets', {});
          await page.goto('/password-reset#first');
          await expect(field(page)).toBeVisible();
          await sending.begin();
          await savesThePassword(page);
          await expect.poll(sending.isWaiting).toBe(true);
          await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();

          if (way === 'the page is left') {
            await leaves(page);
          } else {
            await opensTheLink(page, 'second');
            await expect(field(page)).toHaveValue('');
            await expect(save(page)).toBeEnabled();
          }
          await sending.end();

          await everythingHasGone(page);
          expect(sent).toEqual([]);
          await page.goBack();
          await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
        });
      }

      test('the letter with a link is not asked for once the page is left', async ({ page }) => {
        const sending = await makesRequestsWait(page, wait);
        let sent = 0;
        await page.route('**/api/v1/password-reset-letters', (route) => {
          sent += 1;
          return route.fulfill({ status: 204 });
        });
        await page.goto('/forgot-password');
        await page.getByLabel('E-mail').fill('anna@example.com');
        await sending.begin();
        await page.getByRole('button', { name: 'Send link' }).click();
        await expect.poll(sending.isWaiting).toBe(true);
        await expect(page.getByRole('button', { name: 'Sending…' })).toBeVisible();

        await leaves(page);
        await sending.end();

        await everythingHasGone(page);
        expect(sent).toBe(0);
      });
    });

    test.describe('of a user', () => {
      test.use({ user: { ...learner, emailConfirmed: false } });

      for (const { path, api, fields } of [
        {
          path: '/profile/password',
          api: 'password',
          fields: ['Current password', 'New password'],
        },
        { path: '/profile/email', api: 'email', fields: ['Current password', 'New e-mail'] },
      ]) {
        test(`of ${path} is not sent once the page is left`, async ({ page }) => {
          const sending = await makesRequestsWait(page, wait);
          let sent = 0;
          await page.route(`**/api/v1/users/me/${api}`, (route) => {
            sent += 1;
            return route.fulfill({ status: 204 });
          });
          await page.goto(path);
          for (const label of fields) {
            await page
              .getByLabel(label, { exact: true })
              .fill(label === 'New e-mail' ? 'anna.new@example.com' : PASSWORD);
          }
          await sending.begin();
          await page.getByRole('button', { name: /^Save/ }).click();
          await expect.poll(sending.isWaiting).toBe(true);
          await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();

          await goesTo(page, '/profile/name');
          await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
          await sending.end();

          await everythingHasGone(page);
          expect(sent).toBe(0);
        });
      }
    });
  });
}

// The part of the application with the next page comes when the test lets it go: the page left stays on the screen.
async function theNextPageLoadsSlowly(page: Page, name: string): Promise<Held> {
  const part = heldBack();
  await page.route(`**/assets/${name}-*.js`, async (route) => {
    await part.done;
    return route.fallback();
  });
  return part;
}

test.describe('a change that waits for the token while the next page is loading', () => {
  test.use({ user: GUEST });

  for (const { path, label, button, api } of [
    {
      path: '/password-reset#first',
      label: 'New password',
      button: 'Save password',
      api: 'password-resets',
    },
    {
      path: '/forgot-password',
      label: 'E-mail',
      button: 'Send link',
      api: 'password-reset-letters',
    },
  ]) {
    test(`is not sent from ${path}`, async ({ page }) => {
      const sending = await makesRequestsWait(page, 'for the token');
      let sent = 0;
      await page.route(`**/api/v1/${api}`, (route) => {
        sent += 1;
        return route.fulfill({ status: 204 });
      });
      const nextPage = await theNextPageLoadsSlowly(page, 'SignInPage');
      await page.goto(path);
      await page
        .getByLabel(label, { exact: true })
        .fill(label === 'E-mail' ? 'anna@example.com' : PASSWORD);
      await sending.begin();
      await page.getByRole('button', { name: button }).click();
      await expect.poll(sending.isWaiting).toBe(true);
      await goesTo(page, '/sign-in');
      await expect(page.getByText('Loading…')).toBeVisible();

      await sending.end();
      await everythingHasGone(page);
      expect(sent).toBe(0);
      nextPage.letGo();

      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      expect(sent).toBe(0);
    });
  }
});

// Another page of the application, on a phone and on a computer alike.
async function goesTo(page: Page, path: string): Promise<void> {
  await page.evaluate((to) => {
    window.history.pushState({ idx: 100, key: 'next', usr: null }, '', to);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

for (const wait of WAITS) {
  test.describe(`a form whose next page is given up while the action waits ${wait}`, () => {
    for (const { path, user, fields, api, next } of [
      {
        path: '/sign-in',
        user: GUEST,
        fields: { 'E-mail': 'anna@example.com', Password: PASSWORD },
        api: 'sessions',
        next: { path: '/forgot-password', part: 'ForgotPasswordPage' },
      },
      {
        path: '/password-reset#first',
        user: GUEST,
        fields: { 'New password': PASSWORD },
        api: 'password-resets',
        next: { path: '/sign-in', part: 'SignInPage' },
      },
      {
        path: '/forgot-password',
        user: GUEST,
        fields: { 'E-mail': 'anna@example.com' },
        api: 'password-reset-letters',
        next: { path: '/sign-in', part: 'SignInPage' },
      },
      {
        path: '/profile/password',
        user: learner,
        fields: { 'Current password': PASSWORD, 'New password': `${PASSWORD}!` },
        api: 'users/me/password',
        next: { path: '/profile/name', part: 'NamePage' },
      },
      {
        path: '/profile/email',
        user: { ...learner, emailConfirmed: false },
        fields: { 'New e-mail': 'anna.new@example.com', 'Current password': PASSWORD },
        api: 'users/me/email',
        next: { path: '/profile/name', part: 'NamePage' },
      },
    ]) {
      test.describe(path, () => {
        test.use({ user });

        test('opens again and is sent once by a new press', async ({ page }) => {
          const sending = await makesRequestsWait(page, wait);
          let sent = 0;
          await page.route(`**/api/v1/${api}`, (route) => {
            sent += 1;
            return route.fulfill({ status: 503 });
          });
          const nextPage = await theNextPageLoadsSlowly(page, next.part);
          await page.goto(path);
          for (const [label, value] of Object.entries(fields)) {
            await page.getByLabel(label, { exact: true }).fill(value);
          }
          const button = page.locator('main form button[type=submit]');
          await sending.begin();
          await button.click();
          await expect(button).toBeDisabled();
          await expect.poll(sending.isWaiting).toBe(true);
          await goesTo(page, next.path);
          await expect(page.getByText('Loading…')).toBeVisible();

          await page.goBack();

          await expect(page.getByText('Loading…')).toHaveCount(0);
          await expect(button).toBeEnabled();
          for (const [label, value] of Object.entries(fields)) {
            await expect(page.getByLabel(label, { exact: true })).toHaveValue(value);
            await expect(page.getByLabel(label, { exact: true })).toBeEditable();
          }
          await sending.end();
          await everythingHasGone(page);
          expect(sent).toBe(0);
          await button.click();
          await expect.poll(() => sent).toBe(1);
          await expect(button).toBeEnabled();
          nextPage.letGo();
        });
      });
    }
  });
}

test.describe('a new password asked for again after it was taken back', () => {
  test.use({ user: GUEST });

  // The first token comes, or fails, only when the test lets it; the second one at once.
  async function theFirstTokenIsLate(page: Page, status: number): Promise<Held> {
    const first = heldBack();
    let asked = 0;
    await page.route('**/api/v1/languages', async (route) => {
      asked += 1;
      const mine = asked;
      if (mine === 1) {
        await first.done;
        if (status !== 200) {
          return route.fulfill({ status });
        }
      }
      await withTheToken(page);
      return route.fulfill({ json: [] });
    });
    return first;
  }

  for (const status of [200, 503]) {
    test(`stays changed when the first token comes late with ${status}`, async ({ page }) => {
      await page.goto('/password-reset#first');
      await expect(field(page)).toBeVisible();
      const token = await theFirstTokenIsLate(page, status);
      const sent = await theServerTakes(page, 'password-resets', {});
      await theNextPageLoadsSlowly(page, 'SignInPage');
      await savesThePassword(page);
      await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
      await goesTo(page, '/sign-in');
      await page.goBack();
      await expect(save(page)).toBeEnabled();
      await save(page).click();
      await expect(page.getByText(CHANGED)).toBeVisible();

      await untilUsed(page, TOKEN_SOURCE, token.letGo);

      await expect(page.getByText(CHANGED)).toBeVisible();
      expect(sent).toHaveLength(1);
    });
  }
});

// The network comes back while the browser is still telling the page of its new address.
async function theNetworkIsBackAtTheNextAddress(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.addEventListener('popstate', () => window.dispatchEvent(new Event('online')), {
      once: true,
    }),
  );
}

test.describe('the network back in the very moment another letter is chosen', () => {
  test.use({ user: GUEST });

  test('does not send the password typed for the letter before', async ({ page }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'password-resets', {});
    await page.goto('/password-reset#first');
    await expect(field(page)).toBeVisible();
    await network(page, 'offline');
    await savesThePassword(page, 'a password for the first one');
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
    await theNetworkIsBackAtTheNextAddress(page);

    await opensTheLink(page, 'second');

    await expect(field(page)).toHaveValue('');
    await savesThePassword(page);
    await expect(page.getByText(CHANGED)).toBeVisible();
    expect(sent).toEqual([{ value: 'second', password: PASSWORD }]);
  });

  test('does not send it when Back leads to the letter before it', async ({ page }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'password-resets', {});
    await page.goto('/password-reset#first');
    await expect(field(page)).toBeVisible();
    await opensTheLink(page, 'second');
    await expect(field(page)).toHaveValue('');
    await network(page, 'offline');
    await savesThePassword(page, 'a password for the second one');
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
    await theNetworkIsBackAtTheNextAddress(page);

    await page.goBack();

    await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
    await opensTheLink(page, 'third');
    await savesThePassword(page);
    await expect(page.getByText(CHANGED)).toBeVisible();
    expect(sent).toEqual([{ value: 'third', password: PASSWORD }]);
  });

  test('sends it when the same letter is opened once more or a place on the page is chosen', async ({
    page,
  }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'password-resets', {});
    await page.goto('/password-reset#first');
    await expect(field(page)).toBeVisible();
    await network(page, 'offline');
    await savesThePassword(page);
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();
    await opensTheLink(page, 'first');
    await page.evaluate(() => {
      window.location.hash = 'content';
    });
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();

    await network(page, 'online');

    await expect(page.getByText(CHANGED)).toBeVisible();
    expect(sent).toEqual([{ value: 'first', password: PASSWORD }]);
  });
});

test('a password is not sent when the network is back in the very press that leads to another page', async ({
  page,
}) => {
  await withTheToken(page);
  let sent = 0;
  await page.route('**/api/v1/users/me/password', (route) => {
    sent += 1;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/profile/password');
  await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await network(page, 'offline');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();

  await page
    .getByRole('link', { name: 'Lessons' })
    .filter({ visible: true })
    .evaluate((link: HTMLElement) => {
      link.click();
      window.dispatchEvent(new Event('online'));
    });

  await expect(page).toHaveURL(/\/lessons$/);
  await everythingHasGone(page);
  expect(sent).toBe(0);
});

test('a password taken back with Cancel is not sent when the network is back at the same moment', async ({
  page,
}) => {
  test.skip(
    (page.viewportSize()?.width ?? 0) < 900,
    'Cancel stands beside the button in the row of the profile on a computer',
  );
  await withTheToken(page);
  let sent = 0;
  await page.route('**/api/v1/users/me/password', (route) => {
    sent += 1;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/profile/password');
  await page.getByLabel('Current password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await network(page, 'offline');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeVisible();

  await page.getByRole('button', { name: 'Cancel' }).evaluate((cancel: HTMLElement) => {
    cancel.click();
    window.dispatchEvent(new Event('online'));
  });

  await everythingHasGone(page);
  expect(sent).toBe(0);
});

test.describe('the result of a link used before its page was left', () => {
  test.use({ user: GUEST });

  for (const { name, answer, text } of [
    { name: 'a changed password', answer: { status: 204 }, text: CHANGED },
    { name: 'a refused link', answer: EXPIRED, text: 'The link has expired.' },
  ]) {
    test(`is in its own entry of the history: ${name}`, async ({ page }) => {
      await withTheToken(page);
      const held = heldBack();
      const sent = await theServerTakes(page, 'password-resets', { first: answer }, held);
      await page.goto('/password-reset#first');
      await savesThePassword(page);
      await expect.poll(() => sent.length).toBe(1);
      await opensTheLink(page, 'second');
      await expect(field(page)).toHaveValue('');
      const answered = page.waitForResponse('**/api/v1/password-resets');
      held.letGo();
      await answered;

      await leaves(page);
      await page.goBack();
      await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
      await expect(page.getByText(text)).toHaveCount(0);
      await page.goBack();

      await expect(page.getByText(text)).toBeVisible();
      expect(sent).toEqual([{ value: 'first', password: PASSWORD }]);
    });
  }

  for (const { name, answer, text } of [
    { name: 'a confirmed address', answer: { status: 204 }, text: 'Your e-mail is confirmed.' },
    { name: 'a refused link', answer: EXPIRED, text: 'The link has expired.' },
  ]) {
    test(`is kept for the link checked once the network is back: ${name}`, async ({ page }) => {
      await withTheToken(page);
      const sent = await theServerTakes(page, 'email-confirmations', {
        second: answer,
        first: answer.status === 204 ? EXPIRED : { status: 204 },
      });
      await page.goto('/email-confirmation');
      await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
      await network(page, 'offline');
      await opensTheLink(page, 'first');
      await expect(page.getByText('Checking the link…')).toBeVisible();
      await opensTheLink(page, 'second');
      await expect(page.getByText('Checking the link…')).toBeVisible();
      await leaves(page);
      expect(sent).toEqual([]);

      await network(page, 'online');
      await expect.poll(() => sent.map(({ value }) => value).sort()).toEqual(['first', 'second']);

      await page.goBack();
      await expect(page.getByText(text)).toBeVisible();
      await page.goBack();
      await expect(
        page.getByText(
          answer.status === 204 ? 'The link has expired.' : 'Your e-mail is confirmed.',
        ),
      ).toBeVisible();
    });
  }
});

test.describe('a new password the server has refused', () => {
  test.use({ user: GUEST });

  for (const order of ['before', 'after'] as const) {
    test(`is told as a refusal of the password when it came ${order} the page was left`, async ({
      page,
    }) => {
      await withTheToken(page);
      const held = heldBack();
      const sent = await theServerTakes(page, 'password-resets', { first: LEAKED }, held);
      await page.goto('/password-reset#first');
      await savesThePassword(page);
      await expect.poll(() => sent.length).toBe(1);
      const answered = page.waitForResponse('**/api/v1/password-resets');
      if (order === 'before') {
        held.letGo();
        await expect(page.getByText('Found among leaked passwords')).toBeVisible();
      }
      await leaves(page);
      held.letGo();
      await answered;

      await page.goBack();

      await expect(page.getByText('Found among leaked passwords')).toBeVisible();
      await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
      await expect(page.getByText(/hidden character/)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveCount(0);
      expect(sent).toHaveLength(1);
    });
  }

  test('for the request as a whole keeps the form to type it again', async ({ page }) => {
    await withTheToken(page);
    await theServerTakes(page, 'password-resets', {
      first: { status: 400, json: { code: 'common.bad-request', requestId: 'prepared' } },
    });
    await page.goto('/password-reset#first');

    await savesThePassword(page);

    await expect(page.getByText(/hidden character/)).toBeVisible();
    await expect(field(page)).toBeEnabled();
    await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveCount(0);
    await leaves(page);
    await page.goBack();
    await expect(page.getByText(/hidden character/)).toBeVisible();
    await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveCount(0);
  });
});

test.describe('"Sign in" after a new password when it is not known who is signed in', () => {
  test.use({ user: GUEST });

  // Anna is shown, the server has ended her session, and the check after the new password has failed.
  async function afterAFailedCheck(page: Page, signedInThen: Server['signedIn']) {
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    await page.route('**/api/v1/password-resets', (route) => {
      server.signedIn = signedInThen;
      server.nextReadFails = 503;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/password-reset#first');
    await savesThePassword(page);
    await expect(page.getByText(CHANGED)).toBeVisible();
    return server;
  }
  const signInOf = (page: Page) => page.getByRole('main').getByText('Sign in', { exact: true });

  test('opens the sign-in once the check has named nobody', async ({ page }) => {
    await afterAFailedCheck(page, null);

    await signInOf(page).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test('offers to try the check again when it fails once more', async ({ page }) => {
    const server = await afterAFailedCheck(page, null);
    server.readsFail = 503;

    await signInOf(page).click();
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveURL(/\/password-reset$/);
    server.readsFail = null;
    await again.click();

    await expect(page.getByText(CHANGED)).toBeVisible();
    await signInOf(page).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('says that the own session stays when Try again finds the same user', async ({ page }) => {
    const server = await afterAFailedCheck(page, anna);
    server.readsFail = 503;
    await signInOf(page).click();
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 15_000 });
    server.readsFail = null;

    await again.click();

    await expect(page.getByText(/You are still signed in to your own account/)).toBeVisible();
    await expect(signInOf(page)).toHaveCount(0);
  });

  test('says that the own session stays when the link was of another account', async ({ page }) => {
    const server = await afterAFailedCheck(page, anna);

    await signInOf(page).click();

    await expect(page.getByText(/You are still signed in to your own account/)).toBeVisible();
    await expect(page).toHaveURL(/\/password-reset$/);
    expect(server.signedIn).toEqual(anna);
  });

  test('shows the user who has signed in meanwhile, not the one before', async ({ page }) => {
    await afterAFailedCheck(page, bob);

    await signInOf(page).click();

    await expect(page.getByText(/You are still signed in to your own account/)).toBeVisible();
  });
});

test('the check of who is signed in does not take a user who has gone on to another page to a plain sign-in', async ({
  page,
}) => {
  const server = new Server();
  server.signedIn = anna;
  await server.serve(page);
  await page.route('**/api/v1/password-resets', (route) => {
    server.signedIn = null;
    server.nextReadFails = 503;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/password-reset#first');
  await savesThePassword(page);
  await expect(page.getByText(CHANGED)).toBeVisible();
  const check = server.holdTheNextRead();
  await page.getByRole('main').getByText('Sign in', { exact: true }).click();
  await expect(page.getByText('Loading…')).toBeVisible();
  await goesTo(page, '/profile/name');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();

  check.letGo();

  await expect(page).toHaveURL(/\/sign-in\?from=%2Fprofile%2Fname$/);
  await expect(page.getByText('Your session has ended.', { exact: false })).toBeVisible();
});

test('the check of who is signed in does not take a user who has opened another link to the sign-in', async ({
  page,
}) => {
  const server = new Server();
  server.signedIn = anna;
  await server.serve(page);
  await page.route('**/api/v1/password-resets', (route) => {
    server.signedIn = null;
    server.nextReadFails = 503;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/password-reset#first');
  await savesThePassword(page);
  await expect(page.getByText(CHANGED)).toBeVisible();
  const check = server.holdTheNextRead();
  await page.getByRole('main').getByText('Sign in', { exact: true }).click();
  await expect(page.getByText('Loading…')).toBeVisible();
  await opensTheLink(page, 'second');
  await expect(field(page)).toBeVisible();

  check.letGo();

  await expect(page.getByText('Your session has ended.', { exact: false })).toBeVisible();
  await expect(page).toHaveURL(/\/password-reset$/);
});

test.describe('the same letter opened again while its first check waits', () => {
  test.use({ user: GUEST });

  for (const kind of ['for the network', 'for the token'] as const) {
    test(`is confirmed with one request once it waited ${kind}`, async ({ page }) => {
      const sending = await makesRequestsWait(page, kind);
      const sent = await theServerTakes(page, 'email-confirmations', {});
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      await sending.begin();
      await opensTheLetter(page, 'first');
      await expect(page.getByText('Checking the link…')).toBeVisible();
      await leaves(page);
      await opensTheLetter(page, 'first');
      await expect(page.getByText('Checking the link…')).toBeVisible();

      await sending.end();

      await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
      await everythingHasGone(page);
      expect(sent).toHaveLength(1);
    });
  }
});

test('the same letter opened again before the answer shows the result of the one request', async ({
  page,
}) => {
  await withTheToken(page);
  const answer = heldBack();
  const sent = await theServerTakes(page, 'email-confirmations', {}, answer);
  await page.goto('/email-confirmation#first');
  await expect.poll(() => sent.length).toBe(1);
  await goesTo(page, '/profile/name');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeVisible();
  await opensTheLetter(page, 'first');
  await expect(page.getByText('Checking the link…')).toBeVisible();

  answer.letGo();

  await expect(page.getByText(/is confirmed\.$/)).toBeVisible();
  await everythingHasGone(page);
  expect(sent).toHaveLength(1);
});

test('the check of who is signed in does not take a user from the way to a page that is still loading', async ({
  page,
}) => {
  const server = new Server();
  server.signedIn = anna;
  await server.serve(page);
  await page.route('**/api/v1/password-resets', (route) => {
    server.signedIn = null;
    server.nextReadFails = 503;
    return route.fulfill({ status: 204 });
  });
  const nextPage = await theNextPageLoadsSlowly(page, 'NamePage');
  await page.goto('/password-reset#first');
  await savesThePassword(page);
  await expect(page.getByText(CHANGED)).toBeVisible();
  const check = server.holdTheNextRead();
  await page.getByRole('main').getByText('Sign in', { exact: true }).click();
  await goesTo(page, '/profile/name');

  check.letGo();
  await expect(page.getByText('Your session has ended.', { exact: false })).toBeVisible();
  nextPage.letGo();

  await expect(page).toHaveURL(/\/sign-in\?from=%2Fprofile%2Fname$/);
});

test.describe('a pause of the server after a new password', () => {
  test.use({ user: GUEST });

  test('is counted down on the page opened anew and holds the next link too', async ({ page }) => {
    await page.clock.install();
    await withTheToken(page);
    let sent = 0;
    await page.route('**/api/v1/password-resets', (route) => {
      sent += 1;
      return route.fulfill({
        status: 429,
        headers: { 'Retry-After': '120' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      });
    });
    await page.goto('/password-reset#first');
    await savesThePassword(page);
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await opensTheLink(page, 'second');
    await expect(page.getByText(/Too many attempts/)).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await page.goBack();
    await expect(page.getByText(/Too many attempts/)).toBeVisible();

    await page.clock.runFor(121_000);

    await expect(page.getByText(/Too many attempts/)).toHaveCount(0);
    await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
    expect(sent).toBe(1);
  });
});

test.describe('a page of a link without its value', () => {
  test.use({ user: GUEST });

  test('gives a guest one way to the sign-in also after a refused link', async ({ page }) => {
    await withTheToken(page);
    await theServerTakes(page, 'password-resets', { first: EXPIRED });
    await page.goto('/password-reset#first');
    await savesThePassword(page);
    await expect(page.getByText('The link has expired.')).toBeVisible();

    const signIn = page.getByRole('link', { name: 'Sign in' }).filter({ visible: true });
    await expect(signIn).toHaveCount(1);
    await signIn.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await page.goBack();
    await expect(page.getByText('The link has expired.')).toBeVisible();
    await expect(signIn).toHaveCount(1);
  });

  for (const path of ['/password-reset', '/email-confirmation']) {
    test(`${path} gives a guest one way to the sign-in`, async ({ page }) => {
      await page.goto(path);
      await expect(page.getByText(OPEN_AGAIN)).toBeVisible();

      const signIn = page.getByRole('link', { name: 'Sign in' }).filter({ visible: true });
      await expect(signIn).toHaveCount(1);
      const inTheMenu = page.getByRole('navigation').getByRole('link', { name: 'Sign in' });
      const onAComputer = (page.viewportSize()?.width ?? 0) >= COMPUTER_FROM;
      await expect(inTheMenu.filter({ visible: true })).toHaveCount(onAComputer ? 0 : 1);
      await signIn.click();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    });
  }
});

test('a page of a link without its value offers no sign-in to a user', async ({ page }) => {
  for (const path of ['/password-reset', '/email-confirmation']) {
    await page.goto(path);
    await expect(page.getByText(OPEN_AGAIN)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveCount(0);
  }
});

test.describe('the same letter opened again after another one, its password on its way', () => {
  test.use({ user: GUEST });

  for (const { name, answer, text } of [
    { name: 'success', answer: { status: 204 }, text: CHANGED },
    { name: 'refusal', answer: LEAKED, text: 'Found among leaked passwords' },
  ]) {
    test(`waits for the one answer: ${name}`, async ({ page }) => {
      await withTheToken(page);
      const held = heldBack();
      const sent = await theServerTakes(page, 'password-resets', { first: answer }, held);
      await page.goto('/password-reset#first');
      await savesThePassword(page);
      await expect.poll(() => sent.length).toBe(1);
      await opensTheLink(page, 'second');
      await expect(field(page)).toHaveValue('');

      await opensTheLink(page, 'first');

      await expect(page.getByText('Saving…')).toBeVisible();
      await expect(field(page)).toHaveCount(0);
      held.letGo();
      await expect(page.getByText(text)).toBeVisible();
      expect(sent).toEqual([{ value: 'first', password: PASSWORD }]);
    });
  }
});

test.describe('a page of a letter that cannot be shown', () => {
  test.use({ user: GUEST });

  for (const [path, code] of [
    ['/password-reset', 'PasswordResetPage'],
    ['/email-confirmation', 'EmailConfirmationPage'],
  ] as const) {
    for (const [what, fail] of [
      ['the texts of its section', (page: Page) => page.route('**/locales/en/auth.json', gone)],
      ['the common texts', (page: Page) => page.route('**/locales/en/common.json', gone)],
      ['its code', (page: Page) => page.route(`**/assets/${code}-*.js`, (route) => route.abort())],
    ] as const) {
      test(`leaves no value in the address of ${path} without ${what}`, async ({ page }) => {
        await fail(page);
        await page.goto(`${path}#a-value-from-the-letter`);

        await expect(page.getByText('This page failed to open')).toBeVisible();
        expect(new URL(page.url()).hash).toBe('');
        expect(await entryOfTheHistory(page)).not.toContain('a-value-from-the-letter');
      });
    }
  }

  test('leaves no value in the address while the user is unknown, and goes on with it after Try again', async ({
    page,
  }) => {
    await withTheToken(page);
    const sent = await theServerTakes(page, 'email-confirmations', {});
    let back = false;
    await page.route('**/api/v1/users/me', (route) =>
      back ? route.fallback() : route.fulfill({ status: 503 }),
    );
    await page.goto('/email-confirmation#a-value-from-the-letter');
    const tryAgain = page.getByRole('button', { name: 'Try again' });
    await expect(tryAgain).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    expect(sent).toEqual([]);

    back = true;
    await tryAgain.click();

    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent).toEqual([{ value: 'a-value-from-the-letter' }]);
  });
});
