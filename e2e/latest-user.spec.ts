import type { Page } from '@playwright/test';
import { everythingHasGone, untilUsed } from './answers.ts';
import type { MeResponse } from '../src/shared/models/api/index.ts';
import { comesBackToTheTab, expect, GUEST, test, withTheToken } from './app.ts';
import { anna, anotherTab, deafToTheOtherTabs, heldBack, OneUser } from './twoUsers.ts';

// Of several questions "who am I" on their way at once only the answer to the one asked last counts.
test.use({ user: GUEST });

const ME = '/api/v1/users/me';
const CONSENT = '**/api/v1/users/me/statistics-consent';
const TOKEN_SOURCE = '**/api/v1/languages';
const QUESTION = 'Count how you use ILP?';
const UNAVAILABLE = { status: 503, json: { code: 'common.unavailable', requestId: 'prepared' } };
const REFUSED_TOKEN = { status: 403, json: { code: 'auth.csrf', requestId: 'prepared' } };

const network = (page: Page, state: 'offline' | 'online') =>
  page.evaluate((name) => window.dispatchEvent(new Event(name)), state);
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

// The next "who am I" of this tab is answered with what is saved when it is asked, but only once it is let go.
async function holdTheNextQuestion(page: Page) {
  const held = heldBack();
  let asked = false;
  await page.route(
    `**${ME}`,
    async (route) => {
      if (route.request().method() !== 'GET') {
        return route.fallback();
      }
      asked = true;
      const answer = holdTheNextQuestion.answerNow();
      await held.done;
      return route.fulfill({ status: 200, json: answer });
    },
    { times: 1 },
  );
  return { letGo: held.letGo, asked: () => asked };
}
holdTheNextQuestion.answerNow = (): unknown => null;

const FAILURES: Record<string, (page: Page) => Promise<unknown>> = {
  'a failure of the server': (page) =>
    page.route(CONSENT, (route) => route.fulfill(UNAVAILABLE), { times: 1 }),
  'a lost answer': (page) => page.route(CONSENT, (route) => route.abort(), { times: 1 }),
  'a refused token and no new one': async (page) => {
    await page.route(CONSENT, (route) => route.fulfill(REFUSED_TOKEN), { times: 1 });
    await page.route(TOKEN_SOURCE, (route) => route.fulfill(UNAVAILABLE), { times: 1 });
  },
  'a refused token and a failed check before the second try': async (page) => {
    await page.route(
      CONSENT,
      async (route) => {
        await page.route(`**${ME}`, (check) => check.fulfill(UNAVAILABLE), { times: 1 });
        return route.fulfill(REFUSED_TOKEN);
      },
      { times: 1 },
    );
    await page.route(
      TOKEN_SOURCE,
      async (route) => {
        const url = 'http://localhost:4173';
        await page.context().addCookies([{ name: 'XSRF-TOKEN', value: 'a new token', url }]);
        return route.fulfill({ json: [{ code: 'en', name: 'English' }] });
      },
      { times: 1 },
    );
  },
};

for (const [failure, prepare] of Object.entries(FAILURES)) {
  test(`"yes" to the statistics pressed again after ${failure} does not replace a later "no" of another tab`, async ({
    page,
  }) => {
    const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
    await deafToTheOtherTabs(page);
    await server.serve(page);
    // The page asks for the languages itself: only the next question about them is the one for the token.
    const languages = page.waitForResponse(TOKEN_SOURCE);
    await page.goto('/profile');
    await languages;
    const question = page.getByRole('dialog', { name: QUESTION });
    await question.getByRole('switch', { name: 'Statistics' }).click();
    await prepare(page);
    await question.getByRole('button', { name: 'Save' }).click();
    await expect(question.getByRole('button', { name: 'Save' })).toBeEnabled();
    await everythingHasGone(page);
    const other = await anotherTab(page, server);
    await deafToTheOtherTabs(other);
    await other.goto('/profile');

    await network(page, 'offline');
    await question.getByRole('button', { name: 'Save' }).click();
    await other
      .getByRole('dialog', { name: QUESTION })
      .getByRole('button', { name: 'Save' })
      .click();
    await expect.poll(() => server.consents).toEqual([false]);
    await network(page, 'online');

    await expect(question).toBeHidden();
    await everythingHasGone(page);
    expect(server.consents).toEqual([false]);
    await expect(page.getByRole('switch', { name: 'Statistics' })).not.toBeChecked();
  });
}

// Three presses: "yes" in the other tab, "yes" waiting here, and "no" in the other tab, whose answer is lost.
for (const way of ['the channel', 'the storage of the browser'] as const) {
  test(`"yes" to the statistics waiting here does not replace a later "no" without an answer, through ${way}`, async ({
    page,
    context,
  }) => {
    if (way !== 'the channel') {
      await context.addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
    }
    const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
    await server.serve(page);
    await page.goto('/profile');
    const here = page.getByRole('dialog', { name: QUESTION });
    await here.getByRole('switch', { name: 'Statistics' }).click();
    const other = await anotherTab(page, server);
    await other.goto('/profile');
    const there = other.getByRole('dialog', { name: QUESTION });
    await there.getByRole('switch', { name: 'Statistics' }).click();
    server.heldConsent = heldBack();
    await there.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => server.consents).toEqual([true]);

    await network(page, 'offline');
    await here.getByRole('button', { name: 'Save' }).click();
    server.heldConsent.letGo();
    await expect(there).toBeHidden();
    const choice = other.getByRole('switch', { name: 'Statistics', disabled: false });
    await expect(choice).toBeChecked();
    await other.route(
      CONSENT,
      (route) => {
        server.change({ statisticsConsent: false });
        return route.abort();
      },
      { times: 1 },
    );
    await choice.click();
    await expect.poll(() => server.signedIn?.statisticsConsent).toBe(false);
    await everythingHasGone(other);
    await network(page, 'online');

    await expect(here).toBeHidden();
    await everythingHasGone(page);
    expect(server.consents).toEqual([true]);
    await expect(
      page.getByRole('switch', { name: 'Statistics', disabled: false }),
    ).not.toBeChecked();
  });
}

// The tab shows what was there before "yes" of the other tab, because its question about it has failed.
test('"yes" to the statistics pressed over what is out of date does not replace a later "no" without an answer', async ({
  page,
}) => {
  const server = new OneUser(anna);
  await server.serve(page);
  await page.goto('/profile');
  const here = page.getByRole('switch', { name: 'Statistics' });
  await expect(here).not.toBeChecked();
  const other = await anotherTab(page, server);
  await other.goto('/profile');
  const there = other.getByRole('switch', { name: 'Statistics', disabled: false });
  let failed = 0;
  await page.route(`**${ME}`, (route) => {
    failed += 1;
    return route.abort();
  });
  await there.click();
  await expect(there).toBeChecked();
  await expect.poll(() => failed).toBe(1);

  await network(page, 'offline');
  await here.click();
  await other.route(
    CONSENT,
    (route) => {
      server.change({ statisticsConsent: false });
      return route.abort();
    },
    { times: 1 },
  );
  await there.click();
  await expect.poll(() => failed).toBe(2);
  await everythingHasGone(other);
  await page.unroute(`**${ME}`);
  await server.serve(page);
  await network(page, 'online');

  await expect(page.getByRole('switch', { name: 'Statistics', disabled: false })).not.toBeChecked();
  await everythingHasGone(page);
  expect(server.consents).toEqual([true]);
});

test.describe('a change made there and back in another tab and read here both times', () => {
  // An address not confirmed yet: the tab asks who is signed in each time the user comes back to it.
  async function readsTwice(page: Page, server: OneUser, changes: Partial<MeResponse>[]) {
    for (const change of changes) {
      server.change(change);
      const read = page.waitForResponse(`**${ME}`);
      await comesBackToTheTab(page);
      await read;
      await everythingHasGone(page);
    }
  }

  test('holds back "yes" to the statistics', async ({ page }) => {
    const server = new OneUser({ ...anna, emailConfirmed: false });
    await deafToTheOtherTabs(page);
    await server.serve(page);
    await page.goto('/profile');
    const choice = page.getByRole('switch', { name: 'Statistics' });
    await expect(choice).not.toBeChecked();
    await network(page, 'offline');
    await choice.click();

    await readsTwice(page, server, [{ statisticsConsent: true }, { statisticsConsent: false }]);
    await network(page, 'online');

    await everythingHasGone(page);
    await expect(
      page.getByRole('switch', { name: 'Statistics', disabled: false }),
    ).not.toBeChecked();
    expect(server.consents).toEqual([]);
  });

  test('holds back a name, and the form says so', async ({ page }) => {
    const server = new OneUser({ ...anna, emailConfirmed: false });
    await deafToTheOtherTabs(page);
    await server.serve(page);
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Draft');
    await network(page, 'offline');
    await page.getByRole('button', { name: 'Save' }).click();

    await readsTwice(page, server, [{ displayName: 'Kate' }, { displayName: anna.displayName }]);
    await network(page, 'online');

    await expect(page.getByText('Changed in another window.')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Draft');
    expect(server.sent).toEqual([]);
  });
});

test('a name refused with its token is not taken for the own one when another tab saves the same', async ({
  page,
}) => {
  const server = new OneUser(anna);
  await deafToTheOtherTabs(page);
  await server.serve(page);
  await page.goto('/profile/name');
  const name = page.getByRole('textbox', { name: 'Name' });
  const save = page.getByRole('button', { name: 'Save' });
  let refused = false;
  await page.route(`**${ME}`, (route) => {
    if (refused || route.request().method() !== 'PATCH') {
      return route.fallback();
    }
    refused = true;
    return route.fulfill(REFUSED_TOKEN);
  });
  await page.route(TOKEN_SOURCE, (route) => route.fulfill(UNAVAILABLE), { times: 1 });
  await name.fill('First');
  await save.click();
  await expect(save).toBeEnabled();
  server.change({ displayName: 'First' });

  await name.fill('Draft');
  await save.click();

  await expect(page.getByText('Changed in another window.')).toBeVisible();
  await expect(name).toHaveValue('Draft');
  expect(server.signedIn?.displayName).toBe('First');
});

test('the check before a change does not bring back a name replaced since', async ({ page }) => {
  const server = new OneUser(anna);
  holdTheNextQuestion.answerNow = () => server.signedIn;
  await server.serve(page);
  await page.goto('/profile/name');
  await page.getByRole('textbox', { name: 'Name' }).fill('Draft');
  const other = await anotherTab(page, server);
  await other.goto('/profile/name');
  const save = async (name: string) => {
    await other.goto('/profile/name');
    await other.getByRole('textbox', { name: 'Name' }).fill(name);
    await other.getByRole('button', { name: 'Save' }).click();
    await expect(heading(other, 'Profile')).toBeVisible();
  };
  const inTheBackground = await holdTheNextQuestion(page);
  await network(page, 'offline');
  await page.getByRole('button', { name: 'Save' }).click();
  await save('First');
  await expect.poll(inTheBackground.asked).toBe(true);
  const check = await holdTheNextQuestion(page);
  await network(page, 'online');
  await expect.poll(check.asked).toBe(true);

  await save('Second');
  await page.getByRole('link', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('link', { name: /^Name Second/ })).toBeVisible();
  await untilUsed(page, ME, inTheBackground.letGo);
  await untilUsed(page, ME, check.letGo);
  await everythingHasGone(page);

  await expect(page.getByRole('link', { name: /^Name Second/ })).toBeVisible();
  expect(server.sent.filter((change) => change === `PATCH ${ME}`)).toHaveLength(2);
});

test('a name made of the letters "null" is not taken for no name', async ({ page }) => {
  const server = new OneUser({ ...anna, displayName: null });
  await deafToTheOtherTabs(page);
  await server.serve(page);
  await page.goto('/profile/name');
  await page.getByRole('textbox', { name: 'Name' }).fill('Draft');
  await network(page, 'offline');
  await page.getByRole('button', { name: 'Save' }).click();
  server.change({ displayName: 'null' });

  await network(page, 'online');

  await expect(page.getByText('Changed in another window.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Name' })).toHaveValue('Draft');
  expect(server.sent).toEqual([]);
});

test('an answer "nobody" asked before the one that names the user leaves no way to the sign-in', async ({
  page,
}) => {
  const server = new OneUser(anna);
  await server.serve(page);
  await page.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
  await page.goto('/password-reset#of-another-account');
  await page.getByLabel('New password', { exact: true }).fill('a password of the test');
  const late = heldBack();
  let asked = false;
  await page.route(
    `**${ME}`,
    async (route) => {
      asked = true;
      await late.done;
      return route.fulfill({ status: 401, json: { code: 'auth.unauthenticated', requestId: 'r' } });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect.poll(() => asked).toBe(true);
  const other = await anotherTab(page, server);
  await other.goto('/profile/name');
  await other.getByRole('textbox', { name: 'Name' }).fill('Later');
  const later = page.waitForResponse(`**${ME}`);
  await other.getByRole('button', { name: 'Save' }).click();
  await later;

  await untilUsed(page, ME, late.letGo);

  await expect(page.getByText(/You are still signed in to your own account\./)).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: 'Sign in' })).toHaveCount(0);
});

test('a role added in another tab is not asked for once more by a check that began before it', async ({
  page,
}) => {
  const server = new OneUser({ ...anna, roles: ['learner'] });
  holdTheNextQuestion.answerNow = () => server.signedIn;
  await server.serve(page);
  await page.goto('/profile');
  await page.getByRole('button', { name: 'I teach' }).click();
  const question = page.getByRole('dialog');
  const other = await anotherTab(page, server);
  await other.goto('/profile/name');
  const inTheBackground = await holdTheNextQuestion(page);
  await other.getByRole('textbox', { name: 'Name' }).fill('Nina');
  await other.getByRole('button', { name: 'Save' }).click();
  await expect.poll(inTheBackground.asked).toBe(true);
  const check = await holdTheNextQuestion(page);
  await question.getByRole('button', { name: 'Start teaching' }).click();
  await expect.poll(check.asked).toBe(true);

  await expect(heading(other, 'Profile')).toBeVisible();
  await other.getByRole('button', { name: 'I teach' }).click();
  await other.getByRole('dialog').getByRole('button', { name: 'Start teaching' }).click();
  await expect(question).toBeHidden();
  await untilUsed(page, ME, inTheBackground.letGo);
  await untilUsed(page, ME, check.letGo);
  await everythingHasGone(page);

  expect(server.sent.filter((change) => change === `PUT ${ME}/teaching`)).toHaveLength(1);
});

test('a letter that waited is not asked for once a link opened in the same tab has confirmed the address', async ({
  page,
}) => {
  const server = new OneUser({ ...anna, emailConfirmed: false });
  await server.serve(page);
  await page.route('**/api/v1/email-confirmation-letters', (route) =>
    route.fulfill({ status: 204 }),
  );
  // A page that reads no languages itself: the next question about them is the one for the token.
  await page.goto('/today');
  await page.context().clearCookies({ name: 'XSRF-TOKEN' });
  const token = heldBack();
  let waits = false;
  await page.route(
    TOKEN_SOURCE,
    async (route) => {
      waits = true;
      await token.done;
      return route.fallback();
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Send again' }).click();
  await expect.poll(() => waits).toBe(true);
  await withTheToken(page);
  holdTheNextQuestion.answerNow = () => server.signedIn;
  const profile = await holdTheNextQuestion(page);
  await page.evaluate(() => {
    window.history.pushState({ idx: 101, key: 'letter', usr: null }, '', '/email-confirmation#own');
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  });
  await expect.poll(profile.asked).toBe(true);

  await untilUsed(page, '/api/v1/languages', token.letGo);
  profile.letGo();
  await everythingHasGone(page);

  await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
  expect(server.sent).toEqual(['POST /api/v1/email-confirmations']);
});
