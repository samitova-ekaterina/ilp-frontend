import type { Page, Response } from '@playwright/test';
import type { MeResponse } from '../src/shared/models/api/index.ts';
import { expect, GUEST, test } from './app.ts';
import {
  ANNA,
  anna,
  BOB,
  bob,
  deafToTheOtherTabs,
  type Held,
  heldBack,
  Server,
  signIn,
} from './twoUsers.ts';

const QUESTION = 'Count how you use ILP?';
const NEW_ADDRESS = 'anna.new@example.com';

// Only the storage carries the messages, and it takes values until the test fills it up.
async function onlyTheStorage(page: Page): Promise<void> {
  await page.addInitScript(() => Reflect.deleteProperty(window, 'BroadcastChannel'));
}

async function fillTheStorageUp(page: Page): Promise<void> {
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('The storage is full.', 'QuotaExceededError');
    };
  });
}

// The server corrects the address at once; its answer may be held back.
async function correctionsOfTheAddress(page: Page, server: Server, answer?: Held): Promise<void> {
  await page.route('**/api/v1/users/me/email', async (route) => {
    const { email } = route.request().postDataJSON() as { email: string };
    if (server.signedIn !== null) {
      server.signedIn = { ...server.signedIn, email };
    }
    await answer?.done;
    return route.fulfill({ status: 204 });
  });
}

// The next answer "who am I" to this tab, as things stand when it is asked, reaches the page when the test lets it go.
async function holdTheNextReadOf(page: Page, server: Server) {
  const held = heldBack();
  let taken = false;
  await page.route('**/api/v1/users/me', async (route) => {
    if (taken || route.request().method() !== 'GET') {
      return route.fallback();
    }
    taken = true;
    const user = server.signedIn;
    await held.done;
    // The page may have withdrawn the question meanwhile: then nobody waits for the answer.
    return route.fulfill({ json: user }).catch(() => undefined);
  });
  return { letGo: held.letGo, asked: () => taken };
}

async function sendsTheCorrection(page: Page): Promise<void> {
  await page.goto('/profile/email');
  await page.getByLabel('New e-mail').fill(NEW_ADDRESS);
  await page.getByLabel('Current password', { exact: true }).fill('a password of the test');
  await page.getByRole('button', { name: 'Save' }).click();
}

async function correctsTheAddress(page: Page): Promise<void> {
  await sendsTheCorrection(page);
  await expect(page.getByText(NEW_ADDRESS)).toBeVisible();
}

async function signsOutAndInAs(page: Page, user: MeResponse): Promise<void> {
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  await signIn(page, user);
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
}

async function openFromTheProfile(page: Page, row: RegExp): Promise<void> {
  await page.getByRole('link', { name: row }).filter({ visible: true }).first().click();
}

function isAnswerWhoAmI(answer: Response): boolean {
  return answer.url().endsWith('/api/v1/users/me') && answer.request().method() === 'GET';
}

async function giveTheConsent(page: Page, server: Server): Promise<Held> {
  const consent = heldBack();
  server.heldConsent = consent;
  await page.getByRole('switch', { name: 'Statistics' }).click();
  await expect.poll(() => server.consents).toEqual([true]);
  return consent;
}

test.describe('the address of the user before corrected in another tab, then another user', () => {
  test.use({ user: GUEST });

  // The first tab waits for the answer to its choice while the second one corrects the address and changes the user.
  async function twoTabsOfAnna(page: Page, row: RegExp) {
    await onlyTheStorage(page);
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const other = await page.context().newPage();
    await onlyTheStorage(other);
    await server.serve(other);
    await correctionsOfTheAddress(other, server);
    await page.goto('/profile');
    const consent = await giveTheConsent(page, server);
    await openFromTheProfile(page, row);
    return { server, other, consent };
  }
  type Users = Awaited<ReturnType<typeof twoTabsOfAnna>>;

  // Bob may have the address Anna has given up: a mistake in it was what she corrected.
  for (const [whose, next] of [
    ['of his own', bob],
    ['given up by the user before', { ...bob, email: anna.email }],
  ] as const) {
    for (const readBefore of [false, true]) {
      const order = `${readBefore ? 'after' : 'before'} the corrected address is read, with an address ${whose}`;

      // The tab of Anna: the message of the correction has come, the one of the sign-in of Bob is lost.
      async function nextSignsIn(page: Page, { server, other, consent }: Users): Promise<void> {
        const read = await holdTheNextReadOf(page, server);
        if (readBefore) {
          read.letGo();
        }
        await correctsTheAddress(other);
        await expect.poll(read.asked).toBe(true);
        await fillTheStorageUp(other);
        server.accounts = [next];
        await signsOutAndInAs(other, next);
        consent.letGo();
        read.letGo();
      }

      test(`the draft is gone when the next user signs in ${order}`, async ({ page }) => {
        const users = await twoTabsOfAnna(page, /^Name/);
        const field = page.getByRole('textbox', { name: 'Name' });
        await field.fill('Anna draft');

        await nextSignsIn(page, users);

        await expect(field).toHaveValue(new RegExp(`^(${ANNA}|${BOB})$`));
        await field.fill('Typed before Bob is known');
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(field).toHaveValue(BOB);
        expect(users.server.writes).toEqual([]);
      });

      test(`the group is not left when the next user signs in ${order}`, async ({ page }) => {
        const left: string[] = [];
        await page.route('**/api/v1/groups/*/membership', (route) => {
          left.push(route.request().url());
          return route.fulfill({ status: 204 });
        });
        const users = await twoTabsOfAnna(page, /^My groups/);
        await expect(page.getByText(`Group of ${ANNA}`)).toBeVisible();

        await nextSignsIn(page, users);

        await page.getByRole('button', { name: 'Leave group' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Leave' }).click();
        // The list may be of Bob already while the tab still shows Anna: the window closes when Bob is known.
        await expect(page.getByRole('dialog')).toHaveCount(0);
        await expect(page.getByText(`Group of ${BOB}`)).toBeVisible();
        await expect(page.getByText(`Group of ${ANNA}`)).toHaveCount(0);
        expect(left).toEqual([]);
      });
    }
  }
});

test.describe('the own address corrected while another action is on its way', () => {
  test.use({ user: GUEST });

  // The answer of the action asks "who am I" anew: the question asked for the corrected address is withdrawn.
  test('in another tab: the draft stays, and the accepted name is told as saved', async ({
    page,
  }) => {
    const server = new Server();
    server.appliesWrites = true;
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const other = await page.context().newPage();
    await server.serve(other);
    await correctionsOfTheAddress(other, server);
    await page.goto('/profile');
    const consent = await giveTheConsent(page, server);
    await openFromTheProfile(page, /^Name/);
    const field = page.getByRole('textbox', { name: 'Name' });
    await field.fill('Anna draft');
    const read = await holdTheNextReadOf(page, server);
    await correctsTheAddress(other);
    await expect.poll(read.asked).toBe(true);

    const anew = page.waitForResponse((answer) => isAnswerWhoAmI(answer));
    consent.letGo();
    await anew;
    read.letGo();

    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Name saved.')).toBeVisible();
    await expect(page.getByText('Anna draft')).toBeVisible();
    expect(server.writes).toEqual([{ name: 'Anna draft', signedIn: NEW_ADDRESS, status: 204 }]);
  });

  test('in this tab: the draft stays when the new address is read before the correction is answered', async ({
    page,
  }) => {
    const server = new Server();
    server.signedIn = { ...anna, emailConfirmed: false };
    await server.serve(page);
    const correction = heldBack();
    await correctionsOfTheAddress(page, server, correction);
    await sendsTheCorrection(page);
    await expect.poll(() => server.signedIn?.email).toBe(NEW_ADDRESS);
    await openFromTheProfile(page, /^Profile/);
    const consent = await giveTheConsent(page, server);
    await openFromTheProfile(page, /^Name/);
    const field = page.getByRole('textbox', { name: 'Name' });
    await field.fill('Anna draft');

    const read = page.waitForResponse((answer) => isAnswerWhoAmI(answer));
    consent.letGo();
    await read;
    correction.letGo();

    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(NEW_ADDRESS)).toBeVisible();
    expect(server.writes).toEqual([{ name: 'Anna draft', signedIn: NEW_ADDRESS, status: 204 }]);
  });
});

test.describe('the question about the statistics after 18 when the user changes', () => {
  test.use({ user: GUEST });
  const asked = (user: MeResponse): MeResponse => ({
    ...user,
    statisticsConsentQuestionPending: true,
  });

  for (const closed of [false, true]) {
    const how = closed ? 'closed with Cancel' : 'open';
    test(`starts anew for the next user with the switch off, the question before left ${how}`, async ({
      page,
    }) => {
      await onlyTheStorage(page);
      const server = new Server();
      server.signedIn = asked(anna);
      await server.serve(page);
      const consent = heldBack();
      server.heldConsent = consent;
      await page.goto('/profile');
      await expect(page.getByText(ANNA)).toBeVisible();
      const question = page.getByRole('dialog', { name: QUESTION });
      await question.getByRole('switch', { name: 'Statistics' }).click();
      await question.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => server.consents).toEqual([true]);
      if (closed) {
        await question.getByRole('button', { name: 'Cancel' }).click();
        await expect(question).toBeHidden();
      }
      // Another tab has signed Bob in; no message comes. The server has kept the choice for Anna.
      server.signedIn = asked(bob);
      server.heldConsent = null;

      consent.letGo();

      await expect(page.getByText(BOB)).toBeVisible();
      const its = question.getByRole('switch', { name: 'Statistics' });
      await expect(its).toBeVisible();
      await expect(its).not.toBeChecked();
      // With the mouse, once the question has been read: a press at once would be taken for a part of the last one.
      await page.waitForFunction(
        (since) => performance.now() - since > 600,
        await page.evaluate(() => performance.now()),
      );
      await question.getByRole('button', { name: 'Save' }).click();
      await expect.poll(() => server.consents).toEqual([true, false]);
    });
  }
});

test.describe('the question after 18 put off by the user before', () => {
  test.use({ user: GUEST });

  test('is asked of the next user with the switch off', async ({ page }) => {
    await deafToTheOtherTabs(page);
    const asked = (user: MeResponse) => ({ ...user, statisticsConsentQuestionPending: true });
    const server = new Server();
    server.signedIn = asked(anna);
    await server.serve(page);
    const answer = heldBack();
    let sent = false;
    await page.route('**/api/v1/users/me', async (route) => {
      if (route.request().method() === 'PATCH') {
        sent = true;
        await answer.done;
      }
      return route.fallback();
    });
    await page.goto('/profile');
    const question = page.getByRole('dialog', { name: QUESTION });
    await question.getByRole('switch', { name: 'Statistics' }).click();
    await question.getByRole('button', { name: 'Cancel' }).click();
    await openFromTheProfile(page, /^Name/);
    await page.getByRole('textbox', { name: 'Name' }).fill('Anna Two');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => sent).toBe(true);
    server.signedIn = asked(bob);

    answer.letGo();

    await expect(question).toBeVisible();
    await expect(question.getByRole('switch', { name: 'Statistics' })).not.toBeChecked();
    await question.getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => server.consents).toEqual([false]);
  });
});

test.describe('the choice of the question after 18 saved while "who am I" fails', () => {
  test.use({ user: GUEST });

  test('closes the question: Try again asks only who has signed in', async ({ page }) => {
    const server = new Server();
    server.signedIn = { ...anna, statisticsConsentQuestionPending: true };
    await server.serve(page);
    await page.goto('/profile');
    const question = page.getByRole('dialog', { name: QUESTION });
    await question.getByRole('switch', { name: 'Statistics' }).click();
    server.readsFail = 503;

    await question.getByRole('button', { name: 'Save' }).click();

    // Three answers fail, one after another, before the frame says so.
    const again = page.getByRole('button', { name: 'Try again' });
    await expect(again).toBeVisible({ timeout: 15_000 });
    await expect(question).toBeHidden();
    server.readsFail = null;
    await again.click();
    await expect(page.getByRole('switch', { name: 'Statistics' })).toBeChecked();
    await expect(question).toBeHidden();
    expect(server.consents).toEqual([true]);
  });
});
