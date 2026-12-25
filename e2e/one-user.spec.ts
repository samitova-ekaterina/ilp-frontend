import type { Page } from '@playwright/test';
import type { LearningLinkResponse, MeResponse } from '../src/shared/models/api/index.ts';
import { countTheMessages, everythingHasGone, untilUsed } from './answers.ts';
import {
  comesBackToTheTab,
  expect,
  GUEST,
  learner,
  teacherAndLearner,
  test,
  withTheToken,
} from './app.ts';
import { aLink, anna, anotherTab, bob, heldBack, OneUser, signIn } from './twoUsers.ts';

const QUESTION = 'Count how you use ILP?';
const CONFIRMED = 'Your e-mail is confirmed.';

const WAYS = ['the channel', 'the storage of the browser'] as const;

test.describe('two tabs of one user', () => {
  test.use({ user: GUEST });

  for (const way of WAYS) {
    test.describe(`through ${way}`, () => {
      test.beforeEach(async ({ context }) => {
        if (way !== 'the channel') {
          await context.addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
        }
      });

      test('the address confirmed in one is not asked to be confirmed in the other', async ({
        page,
      }) => {
        const server = new OneUser({ ...anna, emailConfirmed: false });
        await server.serve(page);
        await page.goto('/profile/name');
        await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
        await expect(page.getByRole('button', { name: 'Send again' })).toBeVisible();
        const letter = await anotherTab(page, server);

        await letter.goto('/email-confirmation#own');
        await expect(letter.getByText(CONFIRMED)).toBeVisible();

        await expect(page.getByRole('button', { name: 'Send again' })).toBeHidden();
        await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(
          'Anna, not saved yet',
        );
        expect(server.sent).toEqual(['POST /api/v1/email-confirmations']);
      });

      test('the question after 18 answered in one closes in the other and keeps the answer', async ({
        page,
      }) => {
        const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
        await server.serve(page);
        await page.goto('/profile');
        const open = page.getByRole('dialog', { name: QUESTION });
        await expect(open).toBeVisible();
        const other = await anotherTab(page, server);
        await other.goto('/today');
        const answered = other.getByRole('dialog', { name: QUESTION });
        await answered.getByRole('switch', { name: 'Statistics' }).click();

        await answered.getByRole('button', { name: 'Save' }).click();

        await expect(answered).toBeHidden();
        await expect(open).toBeHidden();
        const saved = page.getByRole('switch', { name: 'Statistics' });
        await expect(saved).toBeChecked();
        expect(server.consents).toEqual([true]);
        // The choice stays open to be changed in the profile, and the other tab learns of that too.
        await saved.click();
        await expect.poll(() => server.consents).toEqual([true, false]);
        await expect(answered).toBeHidden();
      });
    });
  }

  test('a letter to another address does not mark the own one as confirmed', async ({ page }) => {
    const server = new OneUser({ ...anna, emailConfirmed: false });
    await server.serve(page);
    await page.goto('/profile');
    const letter = await anotherTab(page, server);
    const asked = page.waitForResponse('**/api/v1/users/me');

    await letter.goto('/email-confirmation#of-someone-else');
    await expect(
      letter.getByText('The e-mail address from the letter is confirmed.'),
    ).toBeVisible();

    await asked;
    await expect(page.getByRole('button', { name: 'Send again' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^E-mail/ })).toBeVisible();
  });

  test('the question after 18 is not asked by an answer read before it was answered', async ({
    page,
  }) => {
    const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
    await server.serve(page);
    await page.goto('/today');
    const answered = page.getByRole('dialog', { name: QUESTION });
    await expect(answered).toBeVisible();
    const other = await anotherTab(page, server);
    const early = server.holdTheNextRead();
    await other.goto('/profile', { waitUntil: 'commit' });
    await expect.poll(() => server.nextRead).toBeNull();

    await answered.getByRole('button', { name: 'Save' }).click();
    await expect(answered).toBeHidden();
    early.letGo();

    await expect(other.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(other.getByRole('dialog', { name: QUESTION })).toBeHidden();
    expect(server.consents).toEqual([false]);
  });

  for (const { kind, has, row, start } of [
    { kind: 'teaching', has: 'learner', row: 'I teach', start: 'Start teaching' },
    { kind: 'learning', has: 'teacher', row: 'I learn', start: 'Start learning' },
  ] as const) {
    test(`the role added in one is shown in the other, and its open question closes: ${kind}`, async ({
      page,
    }) => {
      const server = new OneUser({ ...anna, roles: [has] });
      await server.serve(page);
      await page.goto('/profile');
      await page.getByRole('button', { name: row }).click();
      const question = page.getByRole('dialog');
      await expect(question).toBeVisible();
      const other = await anotherTab(page, server);
      await other.goto('/profile');
      await other.getByRole('button', { name: row }).click();

      await other.getByRole('button', { name: start }).click();

      await expect(other.getByRole('dialog')).toBeHidden();
      await expect(question).toBeHidden();
      await expect(page.getByRole('button', { name: row })).toHaveCount(0);
      expect(server.sent).toEqual([`PUT /api/v1/users/me/${kind}`]);
    });
  }

  test('the name, the language and the time zone saved in one are shown in the other', async ({
    page,
  }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    await page.goto('/profile');
    const other = await anotherTab(page, server);
    await other.goto('/profile/name');
    await other.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: /^Name Nina/ })).toBeVisible();
    await expect(other.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

    await other.goto('/profile/time-zone');
    await other.getByLabel('Time zone').selectOption('Europe/Warsaw');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: /Europe\/Warsaw/ })).toBeVisible();
    await expect(other.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

    await other.goto('/profile/language');
    await other.getByLabel('Language').selectOption('ru');
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Профиль' })).toBeVisible();
  });

  test('a failure to read the change of another tab leaves the page and what is typed in it', async ({
    page,
  }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
    const other = await anotherTab(page, server);
    await other.goto('/profile');
    let failed = 0;
    await page.route('**/api/v1/users/me', (route) => {
      failed += 1;
      return route.fulfill({ status: 503, json: { code: 'common.unavailable', requestId: 'r' } });
    });

    await other.getByRole('switch', { name: 'Statistics' }).click();
    await expect.poll(() => failed).toBe(1);

    await page.unroute('**/api/v1/users/me');
    await server.serve(page);
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Anna, not saved yet');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('link', { name: /^Name Anna, not saved yet/ })).toBeVisible();
    await expect(page.getByRole('switch', { name: 'Statistics' })).toBeChecked();
  });

  test('another user found after a change in another tab opens the page anew', async ({ page }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
    const other = await anotherTab(page, server);
    await other.goto('/profile');
    await expect(other.getByRole('switch', { name: 'Statistics' })).toBeVisible();
    // The cookie is already of Bob, and the message about him has not come.
    await other.route('**/api/v1/users/me/statistics-consent', (route) => {
      server.signedIn = bob;
      return route.fulfill({ status: 204 });
    });

    await other.getByRole('switch', { name: 'Statistics' }).click();

    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Bob Brown');
  });
});

test.describe('a new password by a letter in another tab', () => {
  test.use({ user: GUEST });

  for (const own of [true, false]) {
    test(`${own ? 'of the own account ends the session here' : 'of another account leaves the form here'}`, async ({
      page,
    }) => {
      const server = new OneUser(anna);
      await server.serve(page);
      await page.goto('/profile/name');
      await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
      const letter = await anotherTab(page, server);
      await letter.route('**/api/v1/password-resets', (route) => {
        server.signedIn = own ? null : server.signedIn;
        return route.fulfill({ status: 204 });
      });
      await letter.goto('/password-reset#a-letter');
      await letter.getByLabel('New password', { exact: true }).fill('a long new password');
      const asked = page.waitForResponse('**/api/v1/users/me');

      await letter.getByRole('button', { name: 'Save password' }).click();
      await asked;

      if (own) {
        await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
        await expect(page).toHaveURL(/\/sign-in\?from=%2Fprofile%2Fname$/);
        await expect(page.getByText('Your session has ended')).toBeVisible();
      } else {
        await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue(
          'Anna, not saved yet',
        );
      }
    });
  }
});

test.describe('the letter opened on another device', () => {
  test.use({ user: GUEST });

  test('is noticed when the user comes back to the tab, and nothing is asked after that', async ({
    page,
  }) => {
    const server = new OneUser({ ...anna, emailConfirmed: false });
    await server.serve(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
    server.change({ emailConfirmed: true });

    await comesBackToTheTab(page);

    await expect(page.getByRole('button', { name: 'Send again' })).toBeHidden();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Anna, not saved yet');
    const next = server.holdTheNextRead();
    await comesBackToTheTab(page);
    await everythingHasGone(page);
    expect(server.nextRead).toBe(next);
  });
});

test.describe('back at the tab with the e-mail not confirmed', () => {
  test.use({ user: GUEST });
  const unconfirmed: MeResponse = { ...anna, emailConfirmed: false };

  test('the end of the session by the own sign-out is no news', async ({ page }) => {
    const server = new OneUser(unconfirmed);
    await server.serve(page);
    const held = heldBack();
    await page.route('**/api/v1/sessions/current', async (route) => {
      server.signedIn = null;
      await held.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect.poll(() => server.signedIn).toBe(null);

    await comesBackToTheTab(page);
    await everythingHasGone(page, /\/sessions\/current$/);
    held.letGo();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByText('Your session has ended')).toHaveCount(0);
  });

  test('the end of the session by the own new password is no news', async ({ page }) => {
    const server = new OneUser(unconfirmed);
    await server.serve(page);
    await page.route('**/api/v1/password-resets', (route) => {
      server.signedIn = null;
      server.nextReadFails = 503;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/password-reset#own');
    await page.getByLabel('New password', { exact: true }).fill('a password of the test');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText('Password changed.')).toBeVisible();
    const asked = page.waitForResponse('**/api/v1/users/me');

    await comesBackToTheTab(page);
    await asked;

    await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(0);
    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(page.getByText('Your session has ended')).toHaveCount(0);
  });

  test('the own address on its way in a browser without the channel stays the own one', async ({
    page,
  }) => {
    await page.addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
    const server = new OneUser(unconfirmed);
    await server.serve(page);
    const held = heldBack();
    let sent = false;
    await page.route('**/api/v1/users/me/email', async (route) => {
      server.change({ email: 'new@example.com' });
      sent = true;
      await held.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => sent).toBe(true);

    await comesBackToTheTab(page);
    await everythingHasGone(page, /\/users\/me\/email$/);
    await expect(page.getByLabel('New e-mail')).toHaveValue('new@example.com');
    held.letGo();

    await expect(page.getByText('E-mail changed.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'E-mail new@example.com' })).toBeVisible();
  });
});

test.describe('what another tab has made out of date', () => {
  test.use({ user: GUEST });

  test('the pause of the sign-in after a new password there', async ({ page }) => {
    const server = new OneUser(anna);
    server.signedIn = null;
    await server.serve(page);
    await page.route('**/api/v1/sessions', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': '600' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      }),
    );
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect(page.getByText(/^Too many attempts/)).toBeVisible();
    const letter = await anotherTab(page, server);
    await letter.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
    await letter.goto('/password-reset#own');
    await letter.getByLabel('New password', { exact: true }).fill('a password of the test');

    await letter.getByRole('button', { name: 'Save password' }).click();

    await expect(page.getByText(/^Too many attempts/)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toBeEnabled();
  });

  for (const form of ['open', 'left meanwhile', 'open again']) {
    // The answer to the try was on its way when the pause was lifted.
    test(`a pause that comes late, after a new password there, its form ${form}; the pause of the next try holds`, async ({
      page,
    }) => {
      const server = new OneUser(anna);
      server.signedIn = null;
      await server.serve(page);
      const held = heldBack();
      let tries = 0;
      await page.route('**/api/v1/sessions', async (route) => {
        tries += 1;
        if (tries === 1) {
          await held.done;
        }
        return route.fulfill({
          status: 429,
          headers: { 'Retry-After': '600' },
          json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
        });
      });
      await page.goto('/sign-in');
      await signIn(page, anna);
      await expect.poll(() => tries).toBe(1);
      if (form !== 'open') {
        await page.getByRole('link', { name: 'Forgot password?' }).click();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Forgot password' }),
        ).toBeVisible();
      }
      if (form === 'open again') {
        await page.goBack();
        await expect(page.getByRole('button', { name: 'Signing in…' })).toBeVisible();
      }
      const letter = await anotherTab(page, server);
      await letter.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
      await letter.goto('/password-reset#own');
      await letter.getByLabel('New password', { exact: true }).fill('a password of the test');
      await letter.getByRole('button', { name: 'Save password' }).click();
      await expect(letter.getByText(/^Password changed/)).toBeVisible();

      await untilUsed(page, '/api/v1/sessions', held.letGo);

      const send = page.getByRole('main').getByRole('button', { name: 'Sign in' });
      if (form === 'left meanwhile') {
        await expect(page.getByText(/Too many attempts/)).toHaveCount(0);
        await page.goBack();
      } else {
        await expect(page.getByText(/Too many attempts\.$/)).toBeVisible();
      }
      await expect(send).toBeEnabled();
      await page.getByLabel('E-mail').fill(anna.email);
      await page.getByLabel('Password', { exact: true }).fill('a password of the test');
      await send.click();
      await expect(page.getByText('Too many attempts. Try again in 10 minutes.')).toBeVisible();
      await expect(send).toBeDisabled();
    });
  }

  for (const there of [false, true]) {
    test(`the message of a pause of Send again, once the e-mail is corrected ${there ? 'there' : 'here'}`, async ({
      page,
    }) => {
      const server = new OneUser({ ...anna, emailConfirmed: false });
      await server.serve(page);
      await page.route('**/api/v1/email-confirmation-letters', (route) =>
        route.fulfill({
          status: 429,
          headers: { 'Retry-After': '600' },
          json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
        }),
      );
      await page.goto(there ? '/profile' : '/profile/email');
      await page.getByRole('button', { name: 'Send again' }).click();
      await expect(page.getByText(/^Too many attempts/)).toBeVisible();
      const tab = there ? await anotherTab(page, server) : page;
      await tab.route('**/api/v1/users/me/email', (route) => {
        server.change({ email: 'new@example.com' });
        return route.fulfill({ status: 204 });
      });
      if (there) {
        await tab.goto('/profile/email');
      }
      await tab.getByLabel('New e-mail').fill('new@example.com');
      await tab.getByLabel('Current password', { exact: true }).fill('a password of the test');

      await tab.getByRole('button', { name: 'Save' }).click();

      await expect(page.getByRole('link', { name: 'E-mail new@example.com' })).toBeVisible();
      await expect(page.getByText(/^Too many attempts/)).toHaveCount(0);
    });
  }

  test('the message of a pause of Send again, once the profile names the new e-mail before the correction is answered', async ({
    page,
  }) => {
    const server = new OneUser({ ...anna, emailConfirmed: false });
    await server.serve(page);
    await page.route('**/api/v1/email-confirmation-letters', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': '600' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      }),
    );
    const answer = heldBack();
    let saved = false;
    await page.route('**/api/v1/users/me/email', async (route) => {
      server.change({ email: 'new@example.com' });
      saved = true;
      await answer.done;
      return route.abort();
    });
    await page.goto('/profile/email');
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect(page.getByText(/^Too many attempts/)).toBeVisible();
    await page.getByLabel('New e-mail').fill('new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => saved).toBe(true);
    const read = page.waitForResponse('**/api/v1/users/me');
    await comesBackToTheTab(page);
    await read;

    await expect(page.getByText(/^Too many attempts/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Send again' })).toBeEnabled();
    answer.letGo();
  });

  for (const where of ['here', 'in the other tab'] as const) {
    test(`the pause of the new e-mail, asked for ${where}, stays when the correction is answered after it`, async ({
      page,
    }) => {
      const server = new OneUser({ ...anna, emailConfirmed: false });
      await server.serve(page);
      const answer = heldBack();
      let saved = false;
      await page.route('**/api/v1/users/me/email', async (route) => {
        server.change({ email: 'new@example.com' });
        saved = true;
        await answer.done;
        return route.fulfill({ status: 204 });
      });
      const other = await anotherTab(page, server);
      await other.goto('/profile');
      const asks = where === 'here' ? page : other;
      await asks.route('**/api/v1/email-confirmation-letters', (route) =>
        route.fulfill({
          status: 429,
          headers: { 'Retry-After': '600' },
          json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
        }),
      );
      await page.goto('/profile/email');
      await page.getByLabel('New e-mail').fill('new@example.com');
      await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
      await page.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => saved).toBe(true);
      const read = asks.waitForResponse('**/api/v1/users/me');
      await comesBackToTheTab(asks);
      await read;
      await asks.getByRole('button', { name: 'Send again' }).click();
      await expect(asks.getByText(/^Too many attempts/)).toBeVisible();

      answer.letGo();
      await expect(page.getByText(/^E-mail changed\./)).toBeVisible();
      await everythingHasGone(asks);

      await expect(asks.getByText(/^Too many attempts/)).toBeVisible();
    });
  }

  test('a late failure of the check after a new password, once a change there has named the user', async ({
    page,
  }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    const check = heldBack();
    await page.route('**/api/v1/password-resets', (route) => {
      server.nextRead = check;
      server.nextReadFails = 503;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/password-reset#of-another-account');
    await page.getByLabel('New password', { exact: true }).fill('a password of the test');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect.poll(() => server.nextReadFails).toBeNull();
    const other = await anotherTab(page, server);
    await other.goto('/profile/name');
    await other.getByRole('textbox', { name: 'Name' }).fill('Annastasia');
    const read = page.waitForResponse(
      (response) => response.url().endsWith('/api/v1/users/me') && response.status() === 200,
    );
    await other.getByRole('button', { name: 'Save' }).click();
    await read;

    check.letGo();

    await expect(page.getByText(/You are still signed in to your own account/)).toBeVisible();
    await expect(page.getByRole('main').getByText('Sign in', { exact: true })).toHaveCount(0);
  });

  test('not the pause of the sign-in after a confirmed e-mail there', async ({ page }) => {
    const server = new OneUser(anna);
    server.signedIn = null;
    await server.serve(page);
    await page.route('**/api/v1/sessions', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': '600' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      }),
    );
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect(page.getByText(/^Too many attempts/)).toBeVisible();
    const letter = await anotherTab(page, server);
    const heard = await countTheMessages(page);
    await letter.goto('/email-confirmation#own');
    await expect(letter.getByText(CONFIRMED)).toBeVisible();

    await expect.poll(heard).toBeGreaterThan(0);
    await everythingHasGone(page);

    await expect(page.getByText(/^Too many attempts/)).toBeVisible();
    await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  test('the message of a pause of the sign-in told on the page of the letter', async ({ page }) => {
    const server = new OneUser(anna);
    server.signedIn = null;
    await server.serve(page);
    const held = heldBack();
    let asked = false;
    await page.route('**/api/v1/sessions', async (route) => {
      asked = true;
      await held.done;
      return route.fulfill({
        status: 429,
        headers: { 'Retry-After': '600' },
        json: { code: 'auth.too-many-attempts', requestId: 'prepared' },
      });
    });
    await page.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
    await page.goto('/sign-in');
    await signIn(page, anna);
    await expect.poll(() => asked).toBe(true);
    await page.evaluate(() => {
      window.history.pushState({ idx: 1, key: 'letter', usr: null }, '', '/password-reset#own');
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
    });
    await expect(page.getByRole('heading', { level: 1, name: 'New password' })).toBeVisible();
    held.letGo();
    await expect(page.getByText(/^Sign in: Too many attempts/)).toBeVisible();
    await page.getByLabel('New password', { exact: true }).fill('a password of the test');

    await page.getByRole('button', { name: 'Save password' }).click();

    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(page.getByText(/^Sign in: Too many attempts/)).toHaveCount(0);
  });

  test('the session ended by a new password there, when the first check has failed in both', async ({
    page,
  }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Anna, not saved yet');
    const letter = await anotherTab(page, server);
    await letter.route('**/api/v1/password-resets', (route) => {
      server.signedIn = null;
      server.readsFail = 503;
      return route.fulfill({ status: 204 });
    });
    await letter.goto('/password-reset#own');
    await letter.getByLabel('New password', { exact: true }).fill('a password of the test');
    const failed = page.waitForResponse('**/api/v1/users/me');
    await letter.getByRole('button', { name: 'Save password' }).click();
    await expect(letter.getByText('Password changed. Sign in')).toBeVisible();
    await failed;
    server.readsFail = null;

    await letter.getByRole('main').getByRole('button', { name: 'Sign in' }).click();

    await expect(letter.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('the question answered there, when it could not be read here: asked about on the return', async ({
    page,
  }) => {
    const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
    await server.serve(page);
    await page.goto('/profile');
    await expect(page.getByRole('dialog', { name: QUESTION })).toBeVisible();
    const other = await anotherTab(page, server);
    await other.goto('/profile');
    const question = other.getByRole('dialog', { name: QUESTION });
    await question.getByRole('switch').click();
    await page.route('**/api/v1/users/me', (route) =>
      route.fulfill({ status: 503, json: { code: 'common.unavailable', requestId: 'prepared' } }),
    );
    const failed = page.waitForResponse('**/api/v1/users/me');
    await question.getByRole('button', { name: 'Save' }).click();
    await expect(question).toBeHidden();
    await failed;
    await expect(page.getByRole('dialog', { name: QUESTION })).toBeVisible();
    await page.unroute('**/api/v1/users/me');
    await server.serve(page);

    await comesBackToTheTab(page);

    await expect(page.getByRole('dialog', { name: QUESTION })).toBeHidden();
    expect(server.consents).toEqual([true]);
  });

  // A choice made here first and not sent yet, and a later one saved in the other tab: the later one stays.
  for (const { here, there } of [
    { here: true, there: false },
    { here: false, there: true },
  ]) {
    for (const read of [true, false]) {
      test(`the answer ${here} not sent yet, once ${there} is saved there${read ? '' : ' and not read here yet'}`, async ({
        page,
      }) => {
        const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
        await server.serve(page);
        await page.goto('/profile');
        const other = await anotherTab(page, server);
        await other.goto('/profile');
        const question = page.getByRole('dialog', { name: QUESTION });
        const answered = other.getByRole('dialog', { name: QUESTION });
        await (here ? question : answered).getByRole('switch', { name: 'Statistics' }).click();
        const token = heldBack();
        let waits = false;
        await page.route('**/api/v1/languages', async (route) => {
          waits = true;
          await token.done;
          return route.fallback();
        });
        const profile = heldBack();
        let reads = 0;
        await page.context().clearCookies({ name: 'XSRF-TOKEN' });
        await question.getByRole('button', { name: 'Save' }).click();
        await expect.poll(() => waits).toBe(true);
        await withTheToken(page);
        await page.route('**/api/v1/users/me', async (route) => {
          reads += 1;
          if (!read && reads === 1) {
            await profile.done;
          }
          return route.fallback();
        });

        await answered.getByRole('button', { name: 'Save' }).click();
        await expect(answered).toBeHidden();
        if (read) {
          await expect(question).toBeHidden();
        } else {
          await expect.poll(() => reads).toBe(1);
        }
        token.letGo();

        if (!read) {
          // The answer waiting here asks the server itself before it goes.
          await expect.poll(() => reads).toBe(2);
          profile.letGo();
        }
        await expect(question).toBeHidden();
        const saved = page.getByRole('switch', { name: 'Statistics' });
        await expect(saved).toBeChecked({ checked: there });
        // The next choice is the next one sent: nothing has gone between the two.
        await saved.click();
        await expect.poll(() => server.consents).toEqual([there, !there]);
      });
    }
  }

  // The other tab saves the same row while this one waits: the later one stays there, and what was typed here is not lost.
  async function typedAndWaiting(page: Page): Promise<{ server: OneUser; other: Page }> {
    const server = new OneUser(anna);
    await server.serve(page);
    await page.goto('/profile/name');
    const other = await anotherTab(page, server);
    await other.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Before');
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    return { server, other };
  }

  async function savesTheName(other: Page, name: string): Promise<void> {
    await other.goto('/profile/name');
    await other.getByRole('textbox', { name: 'Name' }).fill(name);
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(other.getByRole('link', { name: `Name ${name}` })).toBeVisible();
  }

  for (const { how, names } of [
    { how: 'another name', names: ['Later'] },
    { how: 'the same name again', names: ['Anna Kowalska'] },
    { how: 'another name and the first one back', names: ['Later', 'Anna Kowalska'] },
  ]) {
    test(`the name not sent yet, once ${how} is saved there: the form says so and keeps it`, async ({
      page,
    }) => {
      const { server, other } = await typedAndWaiting(page);
      for (const name of names) {
        await savesTheName(other, name);
      }

      await page.evaluate(() => window.dispatchEvent(new Event('online')));

      const field = page.getByRole('textbox', { name: 'Name' });
      await expect(field).toHaveAccessibleDescription('Changed in another window.');
      await expect(field).toHaveValue('Before');
      expect(server.signedIn?.displayName).toBe(names.at(-1));
      // Pressed again, it is the later one.
      await page.getByRole('button', { name: 'Save' }).click();
      await expect(page.getByRole('link', { name: 'Name Before' })).toBeVisible();
      expect(server.signedIn?.displayName).toBe('Before');
    });
  }

  test('the name not sent yet, its form left: a message names it', async ({ page }) => {
    const { server, other } = await typedAndWaiting(page);
    // The message about the network stands over Back: the menu leads away from the form too.
    await page.getByRole('navigation').getByRole('link', { name: 'Profile' }).click();
    await savesTheName(other, 'Later');

    await page.evaluate(() => window.dispatchEvent(new Event('online')));

    await expect(page.getByText('Name: Changed in another window.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Name Later' })).toBeVisible();
    expect(server.signedIn?.displayName).toBe('Later');
  });

  test('the language saved here before the one saved there', async ({ page }) => {
    const server = new OneUser(anna);
    await server.serve(page);
    const held = heldBack();
    let sent = false;
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() !== 'PATCH') {
        return route.fallback();
      }
      server.change({ interfaceLanguage: 'ru' });
      sent = true;
      await held.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/language');
    await page.getByLabel('Language').selectOption('ru');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => sent).toBe(true);
    // The other tab saves its language after this one: the profile has it now.
    server.change({ interfaceLanguage: 'en' });

    held.letGo();

    await expect(page.getByText('Language saved.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Language English' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});

for (const way of WAYS) {
  test.describe(`the groups in two tabs, through ${way}`, () => {
    test.use({ user: GUEST });

    test('a group left in one goes from the other with its question and from the number in the profile', async ({
      page,
    }) => {
      if (way !== 'the channel') {
        await page
          .context()
          .addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
      }
      const server = new OneUser(anna);
      let groups = [
        { id: 'morning', name: 'Morning' },
        { id: 'evening', name: 'Evening' },
      ];
      let left = 0;
      const tabs = [page, await page.context().newPage(), await page.context().newPage()] as const;
      for (const tab of tabs) {
        await server.serve(tab);
        await tab.route('**/api/v1/learning-links', (route) =>
          route.fulfill({ json: [{ ...aLink(anna), groups }] }),
        );
        await tab.route('**/api/v1/groups/*/membership', (route) => {
          left += 1;
          groups = groups.filter(({ id }) => !route.request().url().includes(id));
          return route.fulfill({ status: 204 });
        });
      }
      const [here, there, profile] = tabs;
      await profile.goto('/profile');
      await expect(profile.getByRole('link', { name: 'My groups 2 groups' })).toBeVisible();
      for (const tab of [here, there]) {
        await tab.goto('/profile/groups');
        await tab.getByRole('button', { name: 'Leave group' }).first().click();
        await expect(tab.getByRole('dialog').getByText('Morning')).toBeVisible();
      }

      await here.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click();
      await expect(here.getByText('You left the group.')).toBeVisible();

      await expect(there.getByRole('dialog')).toBeHidden();
      await expect(there.getByText('Morning')).toHaveCount(0);
      await expect(there.getByText('Evening')).toBeVisible();
      await expect(there.getByText('You left the group.')).toHaveCount(0);
      await expect(profile.getByRole('link', { name: 'My groups 1 group' })).toBeVisible();
      expect(left).toBe(1);
    });
  });
}

test.describe('a new sign-in without a reload', () => {
  test.use({ user: GUEST });
  const both = { ...teacherAndLearner, email: 'both@example.com' };

  async function signsOutAndInAgain(page: Page) {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await signIn(page, both);
  }

  test('opens the section used last on the device, in another tab too', async ({ page }) => {
    const server = new OneUser(both);
    server.accounts = [both];
    await server.serve(page);
    await page.goto('/profile');
    const sections = page.getByRole('navigation', { name: 'Sections' });
    await expect(sections.getByRole('link', { name: 'Lessons' })).toBeVisible();
    const other = await anotherTab(page, server);
    await other.goto('/today');
    await expect(other.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await other.close();

    await signsOutAndInAgain(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await expect(page).toHaveURL(/\/today$/);
    // The page both roles share has the menu of the role used last.
    await sections.getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(sections.getByRole('link', { name: 'Today' })).toBeVisible();
  });

  test('opens the section used last here, also when another tab comes back to its own page first', async ({
    page,
  }) => {
    const server = new OneUser(both);
    server.accounts = [both];
    await server.serve(page);
    const other = await anotherTab(page, server);
    await other.goto('/lessons');
    await expect(other.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
    await page.goto('/today');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    const sections = page.getByRole('navigation', { name: 'Sections' });
    await sections.getByRole('link', { name: 'Profile' }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(other).toHaveURL(/\/sign-in/);
    const who = heldBack();
    await page.route('**/api/v1/users/me', async (route) => {
      await who.done;
      return route.fallback();
    });

    await signIn(page, both);
    await expect(other.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
    who.letGo();

    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(sections.getByRole('link', { name: 'Today' })).toBeVisible();
  });

  test('opens the section used last in the tab when the full storage has not kept it', async ({
    page,
  }) => {
    const server = new OneUser(both);
    server.accounts = [both];
    await server.serve(page);
    await page.goto('/lessons');
    await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
    await page.evaluate(() => {
      Storage.prototype.setItem = () => {
        throw new DOMException('The storage is full.', 'QuotaExceededError');
      };
    });
    await page.getByRole('button', { name: 'Learning' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('link', { name: 'Profile' })
      .click();
    await signsOutAndInAgain(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Today' }),
    ).toBeVisible();
  });

  test('opens the section used last in the tab when the browser keeps nothing', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const refuse = () => {
        throw new DOMException('The storage is closed.', 'SecurityError');
      };
      Storage.prototype.getItem = refuse;
      Storage.prototype.setItem = refuse;
    });
    const server = new OneUser(both);
    server.accounts = [both];
    await server.serve(page);
    await page.goto('/today');
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('link', { name: 'Profile' })
      .click();

    await signsOutAndInAgain(page);

    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(
      page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Today' }),
    ).toBeVisible();
  });
});

// Cancel of a question window, by its button and by Esc: what has not gone does not go, what has gone is told.
const WINDOWS = [
  {
    name: 'the role of a teacher',
    user: learner,
    path: '/profile',
    open: 'I teach',
    confirm: 'Start teaching',
    api: '**/api/v1/users/me/teaching',
    done: 'You can teach now.',
  },
  {
    name: 'the role of a learner',
    user: { ...teacherAndLearner, roles: ['teacher'] },
    path: '/profile',
    open: 'I learn',
    confirm: 'Start learning',
    api: '**/api/v1/users/me/learning',
    done: 'You can learn now.',
  },
  {
    name: 'the leaving of a group',
    user: learner,
    path: '/profile/groups',
    open: 'Leave group',
    confirm: 'Leave',
    api: '**/api/v1/groups/*/membership',
    done: 'You left the group.',
  },
  {
    name: 'the question after 18',
    user: { ...learner, statisticsConsentQuestionPending: true },
    path: '/profile',
    open: null,
    confirm: 'Save',
    api: '**/api/v1/users/me/statistics-consent',
    done: null,
  },
] satisfies { user: MeResponse; [key: string]: unknown }[];

for (const window of WINDOWS) {
  test.describe(`${window.name}, closed without the network`, () => {
    test.use({ user: window.user });

    async function asksAndConfirms(page: Page, offline: boolean, refusesTheToken = false) {
      await withTheToken(page);
      const answer = heldBack();
      const token = heldBack();
      let sent = 0;
      let refused = false;
      let tokensAsked = 0;
      await page.route(window.api, async (route) => {
        sent += 1;
        await answer.done;
        if (refusesTheToken && sent === 1) {
          refused = true;
          return route.fulfill({ status: 403, json: { code: 'auth.csrf', requestId: 'prepared' } });
        }
        return route.fulfill({ status: 204 });
      });
      // The new token is asked for here, and so is the list of the languages, by the page under the question.
      await page.route('**/api/v1/languages', async (route) => {
        if (refused) {
          tokensAsked += 1;
          await token.done;
          await withTheToken(page, 'a new token');
        }
        return route.fulfill({ json: [{ code: 'en', name: 'English' }] });
      });
      const links: LearningLinkResponse[] = [aLink(window.user)];
      await page.route('**/api/v1/learning-links', (route) => route.fulfill({ json: links }));
      await page.goto(window.path);
      if (window.open !== null) {
        await page.getByRole('button', { name: window.open }).click();
      }
      const question = page.getByRole('dialog');
      if (window.open === null) {
        await question.getByRole('switch').click();
      }
      if (offline) {
        await page.evaluate(() => globalThis.dispatchEvent(new Event('offline')));
      }
      await question.getByRole('button', { name: window.confirm, exact: true }).click();
      return {
        question,
        answer,
        sent: () => sent,
        token: { letGo: token.letGo, asked: () => tokensAsked },
      };
    }

    for (const how of ['Cancel', 'Esc'] as const) {
      const close = (page: Page) =>
        how === 'Esc'
          ? page.keyboard.press('Escape')
          : page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      test(`is not asked for with ${how} before it is sent`, async ({ page }) => {
        const { question, answer, sent } = await asksAndConfirms(page, true);
        await expect(question.getByRole('button', { name: /…$/ })).toBeDisabled();
        answer.letGo();

        await close(page);
        await expect(question).toBeHidden();
        await page.evaluate(() => globalThis.dispatchEvent(new Event('online')));

        await everythingHasGone(page);
        expect(sent()).toBe(0);
      });

      test(`is not asked for again with ${how} once its token is refused`, async ({ page }) => {
        const { question, answer, sent, token } = await asksAndConfirms(page, false, true);
        await expect.poll(sent).toBe(1);
        answer.letGo();
        await expect.poll(token.asked).toBeGreaterThan(0);

        await close(page);
        await expect(question).toBeHidden();
        await untilUsed(page, '/api/v1/languages', token.letGo);

        await everythingHasGone(page);
        expect(sent()).toBe(1);
      });

      test(`is told with ${how} after it is sent`, async ({ page }) => {
        const { question, answer, sent } = await asksAndConfirms(page, false);
        await expect.poll(sent).toBe(1);

        await close(page);
        await expect(question).toBeHidden();
        answer.letGo();

        if (window.done === null) {
          await expect(page.getByRole('switch', { name: 'Statistics' })).toBeEnabled();
        } else {
          await expect(page.getByText(window.done)).toBeVisible();
        }
        expect(sent()).toBe(1);
      });
    }
  });
}

// The press made last counts, whichever answer comes first. The other order is tested above.
test('"no" to the statistics that waits for the network goes also after a slow "yes" of another tab', async ({
  page,
}) => {
  const server = new OneUser(anna);
  const sent: boolean[] = [];
  const slow = heldBack();
  const serveTheChoice = (tab: Page) =>
    tab.route('**/api/v1/users/me/statistics-consent', async (route) => {
      const { given } = route.request().postDataJSON() as { given: boolean };
      sent.push(given);
      if (given) {
        await slow.done;
      }
      server.change({ statisticsConsent: given });
      return route.fulfill({ status: 204 });
    });
  server.change({ statisticsConsent: true });
  await server.serve(page);
  await serveTheChoice(page);
  await page.goto('/profile');
  const here = page.getByRole('switch', { name: 'Statistics' });
  await expect(here).toHaveAttribute('aria-checked', 'true');
  server.change({ statisticsConsent: false });
  const other = await anotherTab(page, server);
  await serveTheChoice(other);
  await other.goto('/profile');
  await other.getByRole('switch', { name: 'Statistics' }).click();
  await expect.poll(() => sent).toEqual([true]);

  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await here.click();
  await expect(here).toHaveAttribute('aria-checked', 'false');
  slow.letGo();
  await expect(other.getByRole('switch', { name: 'Statistics', disabled: false })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.evaluate(() => window.dispatchEvent(new Event('online')));

  await expect.poll(() => sent).toEqual([true, false]);
  for (const tab of [page, other]) {
    await expect(tab.getByRole('switch', { name: 'Statistics', disabled: false })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  }
});

test('"no" to the statistics goes also when "yes" of another tab was accepted before it and is not read here yet', async ({
  page,
}) => {
  const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
  const sent: boolean[] = [];
  const serveTheChoice = (tab: Page) =>
    tab.route('**/api/v1/users/me/statistics-consent', (route) => {
      const { given } = route.request().postDataJSON() as { given: boolean };
      sent.push(given);
      server.change({ statisticsConsent: given, statisticsConsentQuestionPending: false });
      return route.fulfill({ status: 204 });
    });
  await server.serve(page);
  await serveTheChoice(page);
  await page.goto('/profile');
  const question = page.getByRole('dialog', { name: QUESTION });
  await expect(question).toBeVisible();
  const other = await anotherTab(page, server);
  await serveTheChoice(other);
  await other.goto('/profile');
  const answered = other.getByRole('dialog', { name: QUESTION });
  await answered.getByRole('switch', { name: 'Statistics' }).click();
  const profile = heldBack();
  let reads = 0;
  await page.route('**/api/v1/users/me', async (route) => {
    reads += 1;
    await profile.done;
    return route.fallback();
  });
  await answered.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => reads).toBe(1);

  await question.getByRole('button', { name: 'Save' }).click();
  profile.letGo();

  await expect.poll(() => sent).toEqual([true, false]);
  for (const tab of [page, other]) {
    await expect(tab.getByRole('switch', { name: 'Statistics', disabled: false })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  }
});
