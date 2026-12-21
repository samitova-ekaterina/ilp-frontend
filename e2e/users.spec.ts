import type { Page } from '@playwright/test';
import type { LearningLinkResponse, MeResponse } from '../src/shared/models/api/index.ts';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';

// Two users of one browser: what the server answers depends on whose session the shared cookie holds now.
const ANNA = 'Anna Kowalska';
const BOB = 'Bob Brown';
const anna: MeResponse = { ...learner, displayName: ANNA, email: 'anna@example.com' };
const bob: MeResponse = { ...learner, displayName: BOB, email: 'bob@example.com' };

function aLink(user: MeResponse): LearningLinkResponse {
  return {
    id: `link-of-${user.email}`,
    kind: 'with_teacher',
    groups: [{ id: `group-of-${user.email}`, name: `Group of ${user.displayName ?? ''}` }],
    startedAt: '2026-12-01T10:00:00Z',
    studyLanguage: 'ru',
    teacherName: 'Teacher Tina',
  };
}

// An answer the test lets go at the moment it chooses.
function heldBack() {
  let letGo = () => {};
  const done = new Promise<void>((resolve) => {
    letGo = resolve;
  });
  return { done, letGo };
}

type Write = { name: unknown; signedIn: string | null; status: number };

// The server of the test: one cookie of the session for all tabs, as in a real browser.
class Server {
  signedIn: MeResponse | null = null;
  readonly writes: Write[] = [];
  readonly heldSignIns = new Map<string, ReturnType<typeof heldBack>>();
  heldToken: ReturnType<typeof heldBack> | null = null;
  refuseTheFirstWrite = false;
  // The browser refuses the cookie: the sign-in is accepted, and the next "who am I" names nobody.
  keepsNoSession = false;

  async serve(page: Page): Promise<void> {
    await withTheToken(page);
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() === 'GET') {
        return this.signedIn === null
          ? route.fulfill({ status: 401, json: { code: 'auth.unauthenticated', requestId: 'r' } })
          : route.fulfill({ json: this.signedIn });
      }
      const write: Write = {
        name: (route.request().postDataJSON() as { displayName?: unknown }).displayName,
        signedIn: this.signedIn?.email ?? null,
        status: 204,
      };
      if (this.refuseTheFirstWrite && this.writes.length === 0) {
        write.status = 403;
        this.writes.push(write);
        return route.fulfill({ status: 403, json: { code: 'auth.csrf', requestId: 'r' } });
      }
      this.writes.push(write);
      return route.fulfill({ status: 204 });
    });
    await page.route('**/api/v1/sessions', async (route) => {
      const { email } = route.request().postDataJSON() as { email: string };
      await this.heldSignIns.get(email)?.done;
      this.signedIn = this.keepsNoSession ? null : email === anna.email ? anna : bob;
      return route.fulfill({ status: 201 });
    });
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({ json: this.signedIn === null ? [] : [aLink(this.signedIn)] }),
    );
    await page.route('**/api/v1/languages', async (route) => {
      await this.heldToken?.done;
      return route.fulfill({
        json: [
          { code: 'en', name: 'English' },
          { code: 'ru', name: 'Russian' },
        ],
      });
    });
  }
}

async function signIn(page: Page, user: MeResponse): Promise<void> {
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Password', { exact: true }).fill('a password of the test');
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test.describe('a sign-in that ends late in this tab', () => {
  test.use({ user: GUEST });

  test('starts the open form anew for the user it has signed in', async ({ page }) => {
    const server = new Server();
    await server.serve(page);
    const other = await page.context().newPage();
    await server.serve(other);
    await page.goto('/sign-in');
    await other.goto('/sign-in');
    const annaLate = heldBack();
    server.heldSignIns.set(anna.email, annaLate);

    await signIn(page, anna);
    await signIn(other, bob);
    await page.getByRole('link', { name: 'Profile' }).filter({ visible: true }).click();
    await page.getByRole('link', { name: /^Name/ }).click();
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue(BOB);
    await field.fill('Bob draft');
    annaLate.letGo();

    await expect(field).toHaveValue(ANNA);
    expect(server.writes).toEqual([]);
  });

  test('shows the groups of the user it has signed in, not of the user before', async ({
    page,
  }) => {
    const server = new Server();
    await server.serve(page);
    const other = await page.context().newPage();
    await server.serve(other);
    await page.goto('/sign-in');
    await other.goto('/sign-in');
    const annaLate = heldBack();
    server.heldSignIns.set(anna.email, annaLate);

    await signIn(page, anna);
    await signIn(other, bob);
    await page.getByRole('link', { name: 'Profile' }).filter({ visible: true }).click();
    await page.getByRole('link', { name: /^My groups/ }).click();
    await expect(page.getByText(`Group of ${BOB}`)).toBeVisible();
    annaLate.letGo();

    await expect(page.getByText(`Group of ${ANNA}`)).toBeVisible();
    await expect(page.getByText(`Group of ${BOB}`)).toHaveCount(0);
  });
});

test.describe('a sign-in that ends late in this tab, of a session the browser does not keep', () => {
  test.use({ user: GUEST });

  test('says that the session was not kept, and nothing of a session that ended', async ({
    page,
  }) => {
    const server = new Server();
    await server.serve(page);
    const other = await page.context().newPage();
    await server.serve(other);
    await page.goto('/sign-in');
    await other.goto('/sign-in');
    const annaLate = heldBack();
    server.heldSignIns.set(anna.email, annaLate);
    await signIn(page, anna);
    await signIn(other, bob);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    server.keepsNoSession = true;

    annaLate.letGo();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('the browser did not keep the session')).toBeVisible();
    await expect(page.getByText('Your session has ended')).toHaveCount(0);
  });
});

test.describe('a tab that cannot hear the other tabs', () => {
  test.use({ user: GUEST });

  test('sends nothing for the user before when only the storage carries the messages', async ({
    page,
  }) => {
    // The storage takes values now, but it may be full when another tab writes there.
    await page.addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    await page.goto('/profile/name');
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue(ANNA);
    await field.fill('Anna revised');
    server.signedIn = bob;

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(field).toHaveValue(BOB);
    expect(server.writes).toEqual([]);
  });

  test('sends nothing for the user before when the storage refuses to write', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'BroadcastChannel');
      Storage.prototype.setItem = () => {
        throw new DOMException('The storage is full.', 'QuotaExceededError');
      };
    });
    const server = new Server();
    server.signedIn = anna;
    await server.serve(page);
    await page.goto('/profile/name');
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue(ANNA);
    await field.fill('Anna revised');
    // Another tab has signed Anna out and Bob in: no message can come of it.
    server.signedIn = bob;

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(field).toHaveValue(BOB);
    expect(server.writes).toEqual([]);
  });

  test('sends no second try for the user before after the token was refused', async ({ page }) => {
    await page.addInitScript(() => {
      Reflect.deleteProperty(window, 'BroadcastChannel');
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('The storage is closed.', 'SecurityError');
        },
      });
    });
    const server = new Server();
    server.signedIn = anna;
    server.refuseTheFirstWrite = true;
    await server.serve(page);
    await page.goto('/profile/name');
    const field = page.getByRole('textbox', { name: 'Name' });
    await expect(field).toHaveValue(ANNA);
    await field.fill('Anna revised');
    const token = heldBack();
    server.heldToken = token;

    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => server.writes.length).toBe(1);
    server.signedIn = bob;
    await page
      .context()
      .addCookies([{ name: 'XSRF-TOKEN', value: 'a new token', url: 'http://localhost:4173' }]);
    token.letGo();

    await expect(field).toHaveValue(BOB);
    expect(server.writes).toEqual([{ name: 'Anna revised', signedIn: anna.email, status: 403 }]);
  });
});

test.describe('a correction of the address that the server finds confirmed', () => {
  test.use({ user: GUEST });

  test('says nothing of the address after the session has ended meanwhile', async ({ page }) => {
    // A message of a done action goes away by itself: every message shown is kept to be checked at the end.
    await page.addInitScript(() => {
      const shown: string[] = [];
      Object.assign(window, { shown });
      new MutationObserver((changes) => {
        for (const change of changes) {
          change.addedNodes.forEach((node) => shown.push(node.textContent ?? ''));
        }
      }).observe(document, { childList: true, subtree: true });
    });
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    await page.route('**/api/v1/users/me/email', (route) => {
      server.signedIn = null;
      return route.fulfill({
        status: 409,
        json: { code: 'user.email-already-confirmed', requestId: 'r' },
      });
    });
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('anna.new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');

    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('session');
    expect(
      await page.evaluate(() => (window as unknown as { shown: string[] }).shown),
    ).not.toContain('Your e-mail is already confirmed.');
  });
});

test.describe('the result of a link from a letter', () => {
  test.use({ user: GUEST });

  test('is the result of the last link, also when an earlier link is answered later', async ({
    page,
  }) => {
    const server = new Server();
    await server.serve(page);
    const first = heldBack();
    await page.route('**/api/v1/email-confirmations', async (route) => {
      const { value } = route.request().postDataJSON() as { value: string };
      if (value === 'first') {
        await first.done;
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ status: 409, json: { code: 'auth.link-expired', requestId: 'r' } });
    });
    await page.goto('/email-confirmation#first');
    await expect(page.getByText('Checking the link…')).toBeVisible();

    await page.evaluate(() => {
      window.location.hash = 'second';
    });
    await expect(page.getByText('The link has expired.')).toBeVisible();
    first.letGo();
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    await page.goBack();

    await expect(page.getByText('The link has expired.')).toBeVisible();
    await expect(page.getByText('Your e-mail is confirmed.')).toHaveCount(0);
  });

  for (const letter of [
    {
      page: '/email-confirmation',
      api: '**/api/v1/email-confirmations',
      done: 'The e-mail address from the letter is confirmed.',
    },
    {
      page: '/password-reset',
      api: '**/api/v1/password-resets',
      done: 'The password of the account from the link has been changed.',
    },
  ]) {
    test(`stays on ${letter.page} when a user signs in in another tab while it is on its way`, async ({
      page,
    }) => {
      const server = new Server();
      await server.serve(page);
      const answer = heldBack();
      let sent = 0;
      await page.route(letter.api, async (route) => {
        sent += 1;
        await answer.done;
        return route.fulfill({ status: 204 });
      });
      await page.goto(`${letter.page}#letter-one`);
      if (letter.page === '/password-reset') {
        await page.getByLabel('New password', { exact: true }).fill('a long new password');
        await page.getByRole('button', { name: 'Save password' }).click();
      }
      await expect.poll(() => sent).toBe(1);
      const other = await page.context().newPage();
      await server.serve(other);
      await other.goto('/sign-in');
      await signIn(other, bob);
      await expect(page.getByRole('navigation', { name: 'Sections' })).toBeAttached();

      answer.letGo();

      await expect(page.getByText(letter.done)).toBeVisible();
      await expect(page.getByText('Open the link from the letter again.')).toHaveCount(0);
      expect(sent).toBe(1);
    });
  }
});

test.describe('a letter asked for again', () => {
  test.use({ user: GUEST });

  test('is not asked for once more from another page while the first request is on its way', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const answer = heldBack();
    let sent = 0;
    await page.route('**/api/v1/email-confirmation-letters', async (route) => {
      sent += 1;
      await answer.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect.poll(() => sent).toBe(1);

    await page.getByRole('link', { name: /^Name/ }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Name' })).toBeVisible();

    await expect(page.getByRole('button', { name: 'Send again' })).toBeDisabled();
    answer.letGo();
    await expect(page.getByRole('button', { name: 'Send again' })).toBeEnabled();
    expect(sent).toBe(1);
  });
});

test.describe('the answer about leaving a group', () => {
  test.use({ user: GUEST });

  async function leavingIsOnItsWay(page: Page) {
    const server = new Server();
    server.signedIn = { ...anna, roles: ['learner'] };
    await server.serve(page);
    const answer = heldBack();
    await page.route('**/api/v1/groups/*/membership', async (route) => {
      await answer.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).click();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Leaving…' })).toBeVisible();
    await page.keyboard.press('Escape');
    return answer;
  }

  test('opens no question about another group while it is on its way', async ({ page }) => {
    await leavingIsOnItsWay(page);

    await expect(page.getByRole('button', { name: 'Leave group' })).toBeDisabled();
  });

  test('does not stand inside a question about something else opened meanwhile', async ({
    page,
  }) => {
    const answer = await leavingIsOnItsWay(page);
    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'I teach' }).click();
    const question = page.getByRole('dialog', { name: 'Start teaching?' });
    await expect(question).toBeVisible();

    answer.letGo();

    await expect(page.getByText('You left the group.')).toBeAttached();
    await expect(question.getByText('You left the group.')).toHaveCount(0);
  });
});

test.describe('a message of the user before', () => {
  test.use({ user: GUEST });

  test('goes when another tab signs the user out', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    await page.route('**/api/v1/users/me/email', (route) =>
      route.fulfill({
        status: 409,
        json: { code: 'user.email-already-confirmed', requestId: 'r' },
      }),
    );
    await page.goto('/profile/email');
    await page.getByLabel('New e-mail').fill('anna.new@example.com');
    await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
    await page.getByRole('button', { name: 'Save' }).click();
    const messages = page.getByRole('region', { name: 'Messages' });
    await expect(messages).toContainText('Your e-mail is already confirmed.');
    server.signedIn = null;
    const other = await page.context().newPage();
    await server.serve(other);
    await other.goto('/locales/en/common.json');

    await other.evaluate(() => new BroadcastChannel('ilp.user').postMessage('user-changed'));

    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
    // A message of a done action goes by itself after a while: it is read at once, not waited for.
    expect(await messages.textContent()).not.toContain('Your e-mail is already confirmed.');
  });
});

test.describe('a refused link from a letter', () => {
  test.use({ user: GUEST });

  for (const letter of [
    { page: '/email-confirmation', api: '**/api/v1/email-confirmations' },
    { page: '/password-reset', api: '**/api/v1/password-resets' },
  ]) {
    test(`tells on ${letter.page} why the link was refused, also after a sign-in in another tab`, async ({
      page,
    }) => {
      const server = new Server();
      await server.serve(page);
      const answer = heldBack();
      let sent = 0;
      await page.route(letter.api, async (route) => {
        sent += 1;
        await answer.done;
        return route.fulfill({ status: 409, json: { code: 'auth.link-expired', requestId: 'r' } });
      });
      await page.goto(`${letter.page}#letter-one`);
      if (letter.page === '/password-reset') {
        await page.getByLabel('New password', { exact: true }).fill('a long new password');
        await page.getByRole('button', { name: 'Save password' }).click();
      }
      await expect.poll(() => sent).toBe(1);
      const other = await page.context().newPage();
      await server.serve(other);
      await other.goto('/sign-in');
      await signIn(other, bob);
      await expect(page.getByRole('navigation', { name: 'Sections' })).toBeAttached();

      answer.letGo();

      await expect(page.getByText('The link has expired.')).toBeVisible();
      expect(sent).toBe(1);
    });
  }

  test('a new password told to a guest is told again for the user signed in since', async ({
    page,
  }) => {
    const server = new Server();
    await server.serve(page);
    await page.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
    await page.goto('/password-reset#letter-one');
    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText('Password changed. Sign in with the new password.')).toBeVisible();
    await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click();
    await signIn(page, anna);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

    // The sign-in may leave one entry of the history or two, as the browser keeps them.
    for (let step = 0; step < 3 && !page.url().endsWith('/password-reset'); step += 1) {
      await page.goBack();
    }
    await expect(page).toHaveURL(/\/password-reset$/);

    await expect(
      page.getByText('The password of the account from the link has been changed.'),
    ).toBeVisible();
    await expect(page.getByText('Password changed. Sign in with the new password.')).toHaveCount(0);
  });
});

test.describe('an action asked for once at a time', () => {
  test.use({ user: GUEST });

  test('sends one letter for a double click of Send again', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const answer = heldBack();
    let sent = 0;
    await page.route('**/api/v1/email-confirmation-letters', async (route) => {
      sent += 1;
      await answer.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile');

    await page.getByRole('button', { name: 'Send again' }).dblclick();
    answer.letGo();

    await expect(page.getByText('Letter sent.')).toBeVisible();
    expect(sent).toBe(1);
  });

  test('does not hold the next user with the letter of the user before', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const answer = heldBack();
    let sent = 0;
    await page.route('**/api/v1/email-confirmation-letters', async (route) => {
      sent += 1;
      if (sent === 1) {
        await answer.done;
      }
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Send again' }).click();
    await expect.poll(() => sent).toBe(1);
    server.signedIn = { ...bob, emailConfirmed: false };
    const other = await page.context().newPage();
    await server.serve(other);
    await other.goto('/locales/en/common.json');

    await other.evaluate(() => new BroadcastChannel('ilp.user').postMessage('user-changed'));

    await expect(page.getByRole('link', { name: `Name ${BOB}` })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send again' })).toBeEnabled();
    answer.letGo();
  });

  test('sends one leaving for a double click of Leave, and keeps the groups closed on the page opened again', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = { ...anna, roles: ['learner'] };
    await server.serve(page);
    const answer = heldBack();
    let left = 0;
    await page.route('**/api/v1/groups/*/membership', async (route) => {
      left += 1;
      await answer.done;
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).click();

    await page.getByRole('button', { name: 'Leave', exact: true }).dblclick();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('link', { name: /^My groups/ }).click();

    await expect(page.getByRole('button', { name: 'Leave group' })).toBeDisabled();
    answer.letGo();
    await expect(page.getByText('You left the group.')).toBeAttached();
    expect(left).toBe(1);
  });
});

test.describe('a failure of an action started in a question window', () => {
  test.use({ user: GUEST });

  test('stays in the window when the same failure of another action comes', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, roles: ['learner'] };
    await server.serve(page);
    const answer = heldBack();
    await page.route('**/api/v1/groups/*/membership', async (route) => {
      await answer.done;
      return route.abort();
    });
    await page.route('**/api/v1/users/me/teaching', (route) => route.abort());
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).click();
    await page.getByRole('button', { name: 'Leave', exact: true }).click();
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: 'Back' }).click();
    await page.getByRole('button', { name: 'I teach' }).click();
    const question = page.getByRole('dialog', { name: 'Start teaching?' });
    await question.getByRole('button', { name: 'Start teaching' }).click();
    await expect(question.getByRole('alert')).toContainText('No connection');

    answer.letGo();

    await expect(page.getByRole('region', { name: 'Messages' })).toContainText('No connection');
    await expect(question.getByRole('alert')).toContainText('No connection');
  });

  test('stays in the lower window after a window over it has closed', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, roles: ['learner'], emailConfirmed: false };
    await server.serve(page);
    const answer = heldBack();
    await page.route('**/api/v1/email-confirmation-letters', async (route) => {
      await answer.done;
      return route.fulfill({
        status: 409,
        json: { code: 'user.email-already-confirmed', requestId: 'r' },
      });
    });
    await page.route('**/api/v1/users/me/teaching', (route) => route.abort());
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Send again' }).click();
    await page.getByRole('button', { name: 'I teach' }).click();
    const question = page.getByRole('dialog', { name: 'Start teaching?' });
    await expect(question).toBeVisible();
    server.signedIn = {
      ...server.signedIn,
      emailConfirmed: true,
      statisticsConsentQuestionPending: true,
    };
    answer.letGo();
    const statistics = page.getByRole('dialog', { name: 'Count how you use ILP?' });
    await statistics.getByRole('button', { name: 'Cancel' }).click();
    await expect(statistics).toBeHidden();

    await question.getByRole('button', { name: 'Start teaching' }).click();

    await expect(question.getByRole('alert')).toContainText('No connection');
  });
});
