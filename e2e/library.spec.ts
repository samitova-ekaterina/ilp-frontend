import type { Page, Route } from '@playwright/test';
import { everythingHasGone } from './answers.ts';
import {
  comesBackToTheTab,
  everyState,
  expect,
  expectTheSamePlace,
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
          // Browsers count in fractions of a pixel: sizes and places are compared within half a pixel.
          expect(mark.width).toBeGreaterThanOrEqual(37.5);
          expect(mark.height).toBeCloseTo(38, 0);
          expect(mark.right).toBeLessThanOrEqual(row.right + 0.5);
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

test('a next page that fails after the user has left the library is told nowhere', async ({
  page,
}) => {
  const many = Array.from({ length: 21 }, (_, index) => inTheLibrary(`Sheet ${index + 1}.`));
  await withTheLibrary(page, many);
  await page.goto(LIBRARY);
  await expect(rowOf(page, 'Sheet')).toHaveCount(20);
  const refusal = heldBack();
  let asked = 0;
  await page.route(LIST, async (route) => {
    asked += 1;
    await refusal.done;
    return failed(route);
  });
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect.poll(() => asked).toBe(1);

  await page.getByRole('navigation').getByRole('link', { name: 'Lessons' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  refusal.letGo();

  await everythingHasGone(page);
  await expect(page.getByText('It did not work. Try again in a minute.')).toHaveCount(0);
});

test('a press on Show more without a connection is taken once, and the materials come with it', async ({
  page,
  context,
}) => {
  const many = Array.from({ length: 21 }, (_, index) => inTheLibrary(`Sheet ${index + 1}.`));
  await withTheLibrary(page, many);
  await page.goto(LIBRARY);
  await expect(rowOf(page, 'Sheet')).toHaveCount(20);
  await context.setOffline(true);

  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.getByRole('button', { name: 'Loading…' })).toBeDisabled();

  await context.setOffline(false);
  await expect(rowOf(page, 'Sheet')).toHaveCount(21);
});

test('a user of the keyboard goes on from the heading when the rows change with the width', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await openTheLibrary(page);
  for (const size of [COMPUTER, PHONE]) {
    await rowOf(page, 'Travel').getByRole('button').focus();

    await page.setViewportSize(size);

    await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeFocused();
  }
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

test('a material goes from the queue to its exercises without a press, and then nothing more is asked', async ({
  page,
}) => {
  const travel = { name: 'Travel', level: 'B1' };
  const materials = [inTheLibrary('Travel', { ...travel, status: 'processing', state: 'queued' })];
  await withTheLibrary(page, materials);
  let questions = 0;
  page.on('request', (sent) => {
    questions += /\/materials\/[^/?]+$/.test(sent.url()) ? 1 : 0;
  });
  await page.goto(LIBRARY);
  await expect(page.getByRole('button', { name: /^Travel.*In queue$/ })).toBeVisible();

  materials[0] = inTheLibrary('Travel', { ...travel, status: 'processing', state: 'parsing' });
  await expect(page.getByRole('progressbar', { name: 'Parsing' })).toBeVisible();

  materials[0] = inTheLibrary('Travel', { ...travel, pendingFlagCount: 2 });
  await expect(page.getByRole('img', { name: '2 places to check' })).toBeVisible();
  const before = questions;
  await page.waitForTimeout(2500);
  expect(questions).toBe(before);
});

test('a failure of the questions about three materials is told once, and they stop', async ({
  page,
}) => {
  await withTheLibrary(
    page,
    ['Travel', 'Work', 'Weather'].map((name) =>
      inTheLibrary(name, { status: 'processing', state: 'queued' }),
    ),
  );
  let questions = 0;
  await page.route(/\/api\/v1\/materials\/[^/?]+$/, (route) => {
    questions += 1;
    return failed(route);
  });
  await page.goto(LIBRARY);

  const message = page.getByText('It did not work. Try again in a minute.');
  await expect(message).toBeVisible({ timeout: 15_000 });

  await expect(message).toHaveCount(1);
  await expect(rowOf(page, 'Travel')).toBeVisible();
  // Each of the three is asked about three times: the first question and two more attempts.
  await expect.poll(() => questions).toBe(9);
  await page.waitForTimeout(2500);
  expect(questions).toBe(9);
});

test('the order by level turns at a press of the arrows, and the focus stays on them', async ({
  page,
}) => {
  const [low, high] = [
    inTheLibrary('Food', { level: 'A1' }),
    inTheLibrary('Travel', { level: 'B1' }),
  ];
  await page.route(LIST, (route) => {
    const isTurned = new URL(route.request().url()).searchParams.get('sort') === 'level,desc';
    return route.fulfill({
      json: {
        content: isTurned ? [high, low] : [low, high],
        page: { number: 0, size: 20, totalElements: 2, totalPages: 1 },
      },
    });
  });
  await openTheLibrary(page);
  const rows = page.getByRole('main').getByRole('listitem');
  await expect(rows.first()).toContainText('Food');
  const arrows = page.getByRole('button', { name: 'Sort by level' });
  await arrows.focus();

  await page.keyboard.press('Enter');

  await expect(rows.first()).toContainText('Travel');
  await expect(arrows).toBeFocused();
  expect(await problemsOn(page)).toEqual([]);
});

test.describe('in a low window of a computer', () => {
  test.use({ viewport: { width: 1280, height: 620 } });

  test('the main button is in sight over a long list and covers no row with the focus', async ({
    page,
  }) => {
    const many = Array.from({ length: 20 }, (_, index) =>
      inTheLibrary(`Sheet ${index + 1}.`, { status: 'not_parsed', outcome: 'failed' }),
    );
    await withTheLibrary(page, many);
    await page.goto(LIBRARY);
    const upload = page.getByRole('link', { name: 'Upload material' });
    await expect(rowOf(page, 'Sheet')).toHaveCount(20);
    await expect(upload).toBeInViewport({ ratio: 1 });
    // The line parts the button from the rows under it, and goes at the end of the page, where no row is under it.
    await expect(page.locator('[data-over]')).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.locator('[data-over]')).toHaveCount(0);

    // Safari and the page itself scroll a moment after the focus has come.
    const covered = () =>
      page.evaluate(() => {
        const row = document.activeElement!.getBoundingClientRect();
        const place = document.querySelector('main > :last-child')!.getBoundingClientRect();
        return Math.max(row.bottom - place.top, -row.top);
      });
    await rowOf(page, 'Sheet 1.').getByRole('button').focus();
    for (let index = 1; index <= 20; index += 1) {
      await expect(rowOf(page, `Sheet ${index}.`).getByRole('button')).toBeFocused();
      await expect.poll(covered, { message: `row ${index}` }).toBeLessThanOrEqual(0.5);
      await expect(upload).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Tab');
    }
  });

  test('the main button stands right under a short list, with no line over it', async ({
    page,
  }) => {
    await withTheLibrary(page, everyState.slice(0, 2));
    await openTheLibrary(page);
    await expect(page.locator('[data-over]')).toHaveCount(0);

    const places = await page.evaluate(() => ({
      list: document.querySelector('main ul')!.getBoundingClientRect().bottom,
      button: document.querySelector('main > :last-child > a')!.getBoundingClientRect().top,
      over: document.querySelectorAll('[data-over]').length,
    }));

    expect(places.button - places.list).toBeCloseTo(24, 0);
    expect(places.over).toBe(0);
  });
});

// The code of the next page is on its way until the test lets it go.
async function heldCodeOf(page: Page, name: string) {
  const code = heldBack();
  const asked = heldBack();
  await page.route(`**/assets/${name}-*.js`, async (route) => {
    asked.letGo();
    await code.done;
    return route.fallback();
  });
  return { asked: asked.done, letGo: code.letGo };
}

const barsOn = (page: Page) => page.locator('[data-bar]:visible');

test('the library still waiting for its list keeps its one bar while the next page is on its way', async ({
  page,
}) => {
  const list = heldBack();
  await withTheLibrary(page, [inTheLibrary('Food', {})]);
  await page.route('**/api/v1/materials?*', async (route) => {
    await list.done;
    return route.fallback();
  });
  const profile = await heldCodeOf(page, 'ProfilePage');
  await page.goto(LIBRARY);
  const heading = page.getByRole('heading', { level: 1, name: 'Library' });
  await expect(heading).toBeVisible();
  await expect(barsOn(page)).toHaveCount(1);
  await page.evaluate(() => document.fonts.ready);
  const before = (await heading.boundingBox())!;

  await page.getByRole('link', { name: 'Profile' }).click();
  await profile.asked;

  // The frame has put its bar in, and it is not shown.
  await expect(page.locator('[data-bar]')).toHaveCount(2);
  await expect(barsOn(page)).toHaveCount(1);
  await expectTheSamePlace(heading, before);
  profile.letGo();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await expect(barsOn(page)).toHaveCount(0);
  list.letGo();
});

test('a library that has its list shows the bar of the next page', async ({ page }) => {
  await withTheLibrary(page, [inTheLibrary('Food', {})]);
  const profile = await heldCodeOf(page, 'ProfilePage');
  await openTheLibrary(page);
  await expect(barsOn(page)).toHaveCount(0);

  await page.getByRole('link', { name: 'Profile' }).click();

  await expect(barsOn(page)).toHaveCount(1);
  await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
  profile.letGo();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});

test('the bar of a file being parsed gives way to the bar of the next page', async ({ page }) => {
  const profile = await heldCodeOf(page, 'ProfilePage');
  await openTheLibrary(page);
  await expect(barsOn(page)).toHaveCount(1);
  const row = rowOf(page, 'Clothes');
  const before = (await row.boundingBox())!;

  await page.getByRole('link', { name: 'Profile' }).click();

  const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect(loading.locator('[data-bar]')).toBeVisible();
  await expect(barsOn(page)).toHaveCount(1);
  // The bar over the page moves the row; its size does not change.
  await expectTheSamePlace(row, before, ['x', 'width', 'height']);
  profile.letGo();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});

test('the bar of the next page is in sight also from the end of a long library', async ({
  page,
}) => {
  const many = Array.from({ length: 20 }, (_, index) =>
    inTheLibrary(
      `Sheet ${index + 1}.`,
      index === 19 ? { status: 'processing', state: 'parsing' } : {},
    ),
  );
  await withTheLibrary(page, many);
  const profile = await heldCodeOf(page, 'ProfilePage');
  await page.goto(LIBRARY);
  const last = page.getByRole('progressbar', { name: 'Parsing' });
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport();

  await page.getByRole('link', { name: 'Profile' }).click();

  const loading = page.getByRole('status').filter({ hasText: 'Loading…' });
  await expect(loading.locator('[data-bar]')).toBeInViewport({ ratio: 1 });
  await expect(barsOn(page)).toHaveCount(1);
  profile.letGo();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});
