import type { Page, Route } from '@playwright/test';
import { everythingHasGone } from './answers.ts';
import {
  comesBackToTheTab,
  everyState,
  expect,
  inTheLibrary,
  teacherAndLearner,
  test,
  withTheLibrary,
} from './app.ts';
import { problemsOn } from './axe.ts';
import { bob, heldBack } from './twoUsers.ts';

const LIBRARY = '/library';
const LIST = /\/api\/v1\/materials\?/;
const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1280, height: 800 };
const TOO_LONG = 'Not parsed. Parsing took too long.';
// As long as a name may be, with no place to break.
const LONG_NAME = 'W'.repeat(100);

const failed = (route: Route) =>
  route.fulfill({ status: 500, json: { code: 'internal', requestId: 'r' } });

const rowOf = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

async function openTheLibrary(page: Page) {
  await page.goto(LIBRARY);
  await expect(page.getByText('Food')).toBeVisible();
}

test('a user sees the state of each material and how to upload another one', async ({ page }) => {
  await openTheLibrary(page);

  await expect(rowOf(page, 'Family').getByRole('img', { name: '2 places to check' })).toBeVisible();
  await expect(rowOf(page, 'Clothes').getByRole('progressbar', { name: 'Parsing' })).toBeVisible();
  await expect(rowOf(page, 'Past').getByRole('img', { name: 'Parsed' })).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);

  await page.getByRole('link', { name: 'Upload material' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Food')).toBeVisible();
});

test('the reason of a failed parsing opens from the keyboard over the rows, inside the screen', async ({
  page,
}) => {
  await openTheLibrary(page);
  const row = rowOf(page, 'Travel').getByRole('button');
  await row.focus();

  await page.keyboard.press('Enter');

  const cloud = page.getByRole('tooltip', { includeHidden: true }).filter({ hasText: TOO_LONG });
  await expect(cloud).toBeInViewport({ ratio: 1 });
  expect(await problemsOn(page)).toEqual([]);
  // What is seen in the middle of the cloud is the cloud, not a row, the main button or the menu over it.
  const isOnTop = await cloud.evaluate((element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(isOnTop).toBe(true);

  await page.keyboard.press('Escape');
  await expect(cloud).toBeHidden();
  await expect(row).toBeFocused();
});

test('a level folded on a phone stays folded after the screen was turned wide and back', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openTheLibrary(page);
  await page.getByRole('button', { name: 'A2, 2 materials' }).click();
  await expect(page.getByText('Past Simple')).toBeHidden();

  await page.setViewportSize(COMPUTER);
  await expect(page.getByText('Past Simple')).toBeVisible();
  await expect(page.getByRole('button', { name: /^A2/ })).toHaveCount(0);

  await page.setViewportSize(PHONE);
  await expect(page.getByText('Past Simple')).toBeHidden();
});

for (const language of ['en', 'ru'] as const) {
  test.describe(`with the texts in ${language}`, () => {
    test.use({ user: { ...teacherAndLearner, interfaceLanguage: language } });

    test('a long name breaks inside its row and leaves the marks their size', async ({ page }) => {
      await withTheLibrary(page, [
        inTheLibrary('Food', { name: `Food${LONG_NAME}`, pendingFlagCount: 1234 }),
        inTheLibrary('Queue', { name: LONG_NAME, status: 'processing', state: 'queued' }),
        inTheLibrary('Broken', { name: LONG_NAME, status: 'not_parsed', outcome: 'failed' }),
      ]);
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        await openTheLibrary(page);

        const sizes = await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          const rows = [...document.querySelectorAll('li:has([role=img])')].map((row) => ({
            row: row.getBoundingClientRect(),
            mark: row.querySelector('[role=img]')!.getBoundingClientRect(),
          }));
          return { aside: scrollWidth - clientWidth, rows };
        });

        expect(sizes.aside).toBeLessThanOrEqual(0);
        expect(sizes.rows).toHaveLength(3);
        for (const { row, mark } of sizes.rows) {
          expect(mark.width).toBeGreaterThanOrEqual(38);
          expect(mark.height).toBe(38);
          expect(mark.right).toBeLessThanOrEqual(row.right);
        }
      }
    });
  });
}

test('the next materials come at a press and stand after the first ones', async ({ page }) => {
  const many = Array.from({ length: 45 }, (_, index) => inTheLibrary(`Sheet ${index + 1}.`));
  await withTheLibrary(page, many);
  await page.goto(LIBRARY);
  const more = page.getByRole('button', { name: 'Show more' });
  await expect(rowOf(page, 'Sheet')).toHaveCount(20);

  await more.click();
  await expect(rowOf(page, 'Sheet')).toHaveCount(40);
  await more.click();

  await expect(rowOf(page, 'Sheet')).toHaveCount(45);
  await expect(more).toHaveCount(0);
  await expect(rowOf(page, 'Sheet').last()).toContainText('Sheet 45.');
});

test('a next page that fails is told once at the top and can be asked for again', async ({
  page,
}) => {
  const many = Array.from({ length: 21 }, (_, index) => inTheLibrary(`Sheet ${index + 1}.`));
  await withTheLibrary(page, many);
  await page.goto(LIBRARY);
  await expect(rowOf(page, 'Sheet')).toHaveCount(20);
  await page.route(LIST, failed);

  await page.getByRole('button', { name: 'Show more' }).click();

  await expect(page.getByText('It did not work. Try again in a minute.')).toHaveCount(1);
  await expect(rowOf(page, 'Sheet')).toHaveCount(20);

  await page.unroute(LIST, failed);
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(rowOf(page, 'Sheet')).toHaveCount(21);
});

test('a list that fails is told in its place only, and comes at another try', async ({ page }) => {
  await page.route(LIST, failed);
  await page.goto(LIBRARY);
  const reason = page.getByText('It did not work. Try again in a minute.');
  await expect(reason).toBeVisible();

  await expect(reason).toHaveCount(1);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('It did not work.');
  await expect(page.getByRole('link', { name: 'Upload material' })).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);

  await page.unroute(LIST, failed);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Food')).toBeVisible();
  await expect(reason).toHaveCount(0);
});

test('a library opened without a connection is read anew with the connection back', async ({
  page,
  context,
}) => {
  const materials = [...everyState];
  await withTheLibrary(page, materials);
  await openTheLibrary(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Lessons' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await context.setOffline(true);
  materials.push(inTheLibrary('Numbers', { level: 'C1' }));
  await page.getByRole('navigation').getByRole('link', { name: 'Library' }).click();
  // The rows read before are shown meanwhile.
  await expect(page.getByText('Food')).toBeVisible();
  await expect(page.getByText('Numbers')).toHaveCount(0);
  await expect(page.getByText('No connection. Check your internet connection.')).toHaveCount(1);

  await context.setOffline(false);

  await expect(page.getByText('Numbers')).toBeVisible();
  await expect(page.getByText('No connection. Check your internet connection.')).toHaveCount(0);
});

test('a user of the keyboard goes on from the same place after Show more and from the heading after the last page', async ({
  page,
}) => {
  const many = Array.from({ length: 45 }, (_, index) => inTheLibrary(`Sheet ${index + 1}.`));
  await withTheLibrary(page, many);
  await page.goto(LIBRARY);
  const more = page.getByRole('button', { name: 'Show more' });
  await more.focus();

  await page.keyboard.press('Enter');
  await expect(rowOf(page, 'Sheet')).toHaveCount(40);
  await expect(more).toBeFocused();

  await page.keyboard.press('Enter');
  await expect(rowOf(page, 'Sheet')).toHaveCount(45);
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeFocused();
});

test.describe('in a window 768 px wide', () => {
  test.use({
    viewport: { width: 768, height: 700 },
    user: { ...teacherAndLearner, interfaceLanguage: 'ru' },
  });

  test('a usual word of a name is not broken, and a press anywhere in the row opens its cloud', async ({
    page,
  }) => {
    const word = 'Неправильным';
    await withTheLibrary(page, [
      inTheLibrary('Queue', { name: word, status: 'processing', state: 'queued' }),
    ]);
    await page.goto(LIBRARY);
    const row = page.getByRole('main').getByRole('listitem');
    await expect(row).toBeVisible();

    const { lines, width } = await row.evaluate((item, text) => {
      const name = [...item.querySelectorAll('span')].find(
        (one) => one.childNodes.length === 1 && one.textContent === text,
      )!;
      const words = document.createRange();
      words.selectNodeContents(name);
      return { lines: words.getClientRects().length, width: item.clientWidth };
    }, word);
    expect(lines).toBe(1);

    await row.click({ position: { x: width - 20, y: 20 } });
    await expect(row.getByRole('button')).toHaveAttribute('aria-expanded', 'true');
  });
});

test('a session that has ended leads to the sign-in and from there back to the library', async ({
  page,
}) => {
  await openTheLibrary(page);
  await page.route(LIST, (route) =>
    route.fulfill({ status: 401, json: { code: 'auth.unauthenticated', requestId: 'r' } }),
  );

  await comesBackToTheTab(page);

  await expect(page).toHaveURL(/\/sign-in\?from=%2Flibrary$/);
  await expect(page.getByText('Your session has ended.')).toBeVisible();
});

// With an address not confirmed yet the tab asks who the user is at each return.
test.describe('back at the tab after another user has signed in', () => {
  test.use({ user: { ...teacherAndLearner, emailConfirmed: false } });

  test('another user of the same browser gets the own materials, and a late answer of the first one is not shown', async ({
    page,
  }) => {
    await openTheLibrary(page);
    const late = heldBack();
    let asked = 0;
    await page.route(LIST, async (route) => {
      asked += 1;
      const name = asked === 1 ? 'Sheet of Anna' : 'Sheet of Bob';
      if (asked === 1) {
        await late.done;
      }
      const page = { number: 0, size: 20, totalElements: 1, totalPages: 1 };
      // The page may have withdrawn the question meanwhile.
      await route.fulfill({ json: { content: [inTheLibrary(name)], page } }).catch(() => undefined);
    });
    await comesBackToTheTab(page);
    await expect.poll(() => asked).toBe(1);

    await page.route('**/api/v1/users/me', (route) => route.fulfill({ json: bob }));
    await comesBackToTheTab(page);
    await expect(page.getByText('Sheet of Bob')).toBeVisible();
    late.letGo();

    await everythingHasGone(page);
    await expect(page.getByText('Sheet of Bob')).toBeVisible();
    await expect(page.getByText('Food')).toHaveCount(0);
    await expect(page.getByText('Sheet of Anna')).toHaveCount(0);
  });
});

test('a library without materials says so above the main button', async ({ page }) => {
  await withTheLibrary(page, []);
  await page.goto(LIBRARY);

  await expect(page.getByText('No materials yet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Upload material' })).toBeInViewport();
  expect(await problemsOn(page)).toEqual([]);
});

test('a material uploaded in another tab comes when the user returns to this one', async ({
  page,
}) => {
  const materials = [...everyState];
  await withTheLibrary(page, materials);
  await openTheLibrary(page);
  await expect(page.getByText('Numbers')).toHaveCount(0);

  materials.push(inTheLibrary('Numbers', { level: 'C1' }));
  await comesBackToTheTab(page);

  await expect(page.getByText('Numbers')).toBeVisible();
});
