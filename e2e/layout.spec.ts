import type { Page } from '@playwright/test';
import { expect, GUEST, test } from './app.ts';
import { heldBack } from './twoUsers.ts';

// On a computer the design puts a message 20 px from the top, at the padding of the page from the edge of the content, 480 px wide.
const MESSAGE_TOP = 20;
const PAGE_PADDING = 40;
const MESSAGE_WIDTH = 480;
// The column of a guest on a computer is 400 px wide, as on the frame SignInDesktop.
const COLUMN_WIDTH = 400;
// The words of a wait change after ten seconds, so a bar of waiting is known by either of them.
const WAITING = /^(Loading…|The app is starting\. This takes a few minutes\.)$/;

async function placesOnThePage(page: Page) {
  await page.goto('/lessons');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  const menu = await page.getByRole('navigation', { name: 'Sections' }).boundingBox();
  const content = await page.getByRole('main').boundingBox();
  return { menu: menu!, content: content! };
}

// A refusal of the list of languages makes the page show a message: no page of the application shows another one yet.
async function theMessageOn(page: Page, path: string, heading: string) {
  await page.route('**/api/v1/languages', (route) =>
    route.fulfill({ status: 400, json: { code: 'bad-request', requestId: 'prepared-request' } }),
  );
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  const message = page.getByRole('alert').filter({ hasText: 'It did not work.' });
  await expect(message).toBeVisible();
  return (await message.boundingBox())!;
}

// The height the page keeps under the place of the main button of a screen for the menu at the bottom.
async function heightKeptForTheMenu(page: Page): Promise<number> {
  return page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.flex = 'none';
    probe.style.height = 'var(--bottom-menu-height)';
    document.querySelector('main')!.append(probe);
    const { height } = probe.getBoundingClientRect();
    probe.remove();
    return height;
  });
}

// Without its font the browser takes one of the computer and says nothing.
test('writes the text in the font of the design, which the site gives itself', async ({ page }) => {
  await placesOnThePage(page);

  // The text of the page and its heading: each takes the font from a variable of its own. Each alphabet lies in a file of its own.
  const written = await page.evaluate(async () => {
    const canvas = document.createElement('canvas').getContext('2d')!;
    const places = [document.body, document.querySelector('h1')!];
    const samples = places.flatMap((place) =>
      ['Lessons', 'Уроки'].map((text) => ({ place, text })),
    );
    return Promise.all(
      samples.map(async ({ place, text }) => {
        // One by one: the short form of all of them is empty as soon as a style adds a detail like equal digits.
        const { fontStyle, fontWeight, fontSize, fontFamily } = getComputedStyle(place);
        // Only the first font of a list writes the text.
        const font = `${fontStyle} ${fontWeight} ${fontSize} ${fontFamily.split(',')[0]!}`;
        const found = await document.fonts.load(font, text);
        // A letter that the loaded file does not have comes from the second font, and then the width depends on it.
        const [narrow, wide] = ['monospace', 'serif'].map((second) => {
          canvas.font = `${font}, ${second}`;
          return canvas.measureText(text).width;
        });
        // Firefox gives a name in the quotes of its rule.
        const faces = found.map(({ family, status }) => `${family.replaceAll('"', '')} ${status}`);
        return { text, faces, everyLetter: narrow === wide };
      }),
    );
  });

  const right = ['Lessons', 'Уроки'].map((text) => ({
    text,
    faces: ['Inter Variable loaded'],
    everyLetter: true,
  }));
  expect(written).toEqual([...right, ...right]);
});

test.describe('a guest while the server wakes up', () => {
  test.use({ user: GUEST });

  test('sees one bar of waiting, and the page does not move when two languages come', async ({
    page,
  }) => {
    const user = heldBack();
    const languages = heldBack();
    await page.route('**/api/v1/users/me', async (route) => {
      await user.done;
      return route.fallback();
    });
    await page.route('**/api/v1/languages', async (route) => {
      await languages.done;
      return route.fallback();
    });
    await page.goto('/sign-in');
    // The start page, shown before the frame, has one bar at any time: the bars are counted once the frame stands.
    const inTheFrame = page.getByRole('main').getByRole('status').filter({ hasText: WAITING });
    await expect(inTheFrame).toBeVisible();

    // A bar whose words are only for a screen reader is counted too.
    await expect(page.getByRole('status').filter({ hasText: WAITING })).toHaveCount(1);

    user.letGo();
    const heading = page.getByRole('heading', { level: 1, name: 'Sign in' });
    await expect(heading).toBeVisible();
    // The font of the design changes the size of the heading when it comes.
    await page.evaluate(() => document.fonts.ready);
    const before = (await heading.boundingBox())!;
    languages.letGo();
    await expect(page.getByRole('button', { name: 'Русский' })).toBeVisible();
    expect((await heading.boundingBox())!.y).toBeCloseTo(before.y, 0);
  });
});

test.describe('a window 767 px wide, one pixel narrower than the boundary', () => {
  test.use({ viewport: { width: 767, height: 800 } });

  test('shows the menu under the content of the page', async ({ page }) => {
    const { menu, content } = await placesOnThePage(page);

    expect(menu.y).toBeGreaterThanOrEqual(content.y + content.height);
    expect(menu.width).toBe(767);
  });

  test('keeps for the menu at the bottom as much height as the menu takes', async ({ page }) => {
    const { menu } = await placesOnThePage(page);

    const kept = await heightKeptForTheMenu(page);

    expect(kept).toBeCloseTo(menu.height, 0);
  });

  test.describe('a guest', () => {
    test.use({ user: GUEST });

    test('keeps for the menu of a guest at the bottom as much height as it takes', async ({
      page,
    }) => {
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      const menu = (await page.getByRole('navigation', { name: 'Account' }).boundingBox())!;

      const kept = await heightKeptForTheMenu(page);

      expect(kept).toBeCloseTo(menu.height, 0);
      expect(menu.y + menu.height).toBeCloseTo(800, 0);
    });

    test('keeps no height for a menu on a page without any menu', async ({ page }) => {
      await page.route('**/api/v1/users/me', (route) =>
        route.fulfill({ status: 400, json: { code: 'common.bad-request', requestId: 'prepared' } }),
      );
      await page.goto('/lessons');
      await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
      await expect(page.getByRole('navigation')).toHaveCount(0);

      const kept = await heightKeptForTheMenu(page);

      expect(kept).toBe(0);
    });
  });
});

test.describe('a window 768 px wide, as wide as the boundary', () => {
  test.use({ viewport: { width: 768, height: 800 } });

  test('shows the menu to the left of the content of the page', async ({ page }) => {
    const { menu, content } = await placesOnThePage(page);

    expect(menu.x + menu.width).toBeLessThanOrEqual(content.x);
    expect(menu.y).toBe(content.y);
  });

  test('keeps a message inside the content, narrower than 480 px', async ({ page }) => {
    const message = await theMessageOn(page, '/profile', 'Profile');
    const content = (await page.getByRole('main').boundingBox())!;

    expect(message.x).toBeCloseTo(content.x + PAGE_PADDING, 0);
    expect(message.x + message.width).toBeCloseTo(content.x + content.width - PAGE_PADDING, 0);
    expect(message.width).toBeLessThan(MESSAGE_WIDTH);
  });
});

test.describe('a computer 1280 px wide', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('shows a message at the top of the content, to the right of the menu', async ({ page }) => {
    const message = await theMessageOn(page, '/profile', 'Profile');
    const menu = (await page.getByRole('navigation', { name: 'Sections' }).boundingBox())!;

    expect(message.x).toBeCloseTo(menu.x + menu.width + PAGE_PADDING, 0);
    expect(message.y).toBeCloseTo(MESSAGE_TOP, 0);
    expect(message.width).toBeCloseTo(MESSAGE_WIDTH, 0);
  });

  test.describe('a guest', () => {
    test.use({ user: GUEST });

    test('shows the sign-in form in one column in the middle of the window, as on the frame', async ({
      page,
    }) => {
      await page.goto('/sign-in');
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
      const field = (await page.getByLabel('E-mail').locator('..').boundingBox())!;
      const button = (await page.getByRole('button', { name: 'Sign in' }).boundingBox())!;
      const other = (await page
        .getByRole('navigation', { name: 'Account' })
        .getByRole('link', { name: 'Create account' })
        .filter({ visible: true })
        .boundingBox())!;

      expect(field.width).toBeCloseTo(COLUMN_WIDTH, 0);
      expect(field.x).toBeCloseTo((1280 - COLUMN_WIDTH) / 2, 0);
      expect(button.width).toBeCloseTo(COLUMN_WIDTH, 0);
      expect(button.height).toBeCloseTo(52, 0);
      expect(other.width).toBeCloseTo(COLUMN_WIDTH, 0);
      expect(other.height).toBeCloseTo(48, 0);
      expect(other.y - (button.y + button.height)).toBeCloseTo(16, 0);
      await expect(
        page.getByRole('navigation', { name: 'Account' }).getByRole('list'),
      ).toBeHidden();
    });

    test('shows a page of a guest with no item in the menu in the same column, with a way back to the sign-in', async ({
      page,
    }) => {
      await page.goto('/forgot-password');
      await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
      const field = (await page.getByLabel('E-mail').locator('..').boundingBox())!;
      const button = (await page.getByRole('button', { name: 'Send link' }).boundingBox())!;
      const back = page
        .getByRole('navigation', { name: 'Account' })
        .getByRole('link', { name: 'Sign in' })
        .filter({ visible: true });

      expect(field.width).toBeCloseTo(COLUMN_WIDTH, 0);
      expect(field.x).toBeCloseTo((1280 - COLUMN_WIDTH) / 2, 0);
      expect(button.width).toBeCloseTo(COLUMN_WIDTH, 0);
      expect(button.height).toBeCloseTo(52, 0);
      await expect(back).toHaveAttribute('href', '/sign-in');
    });

    test('shows a message at the top of a page without the menu', async ({ page }) => {
      const message = await theMessageOn(page, '/sign-in', 'Sign in');

      expect(message.x).toBeCloseTo(PAGE_PADDING, 0);
      expect(message.y).toBeCloseTo(MESSAGE_TOP, 0);
      expect(message.width).toBeCloseTo(MESSAGE_WIDTH, 0);
    });
  });
});

test.describe('a guest in a very low window of a computer', () => {
  test.use({ user: GUEST, viewport: { width: 1280, height: 300 } });

  test('presses a field partly under the main button, and the page does not move', async ({
    page,
  }) => {
    await page.goto('/sign-in');
    const field = page.getByLabel('Password', { exact: true });
    await expect(field).toBeVisible();
    // The lower 20 px of the field stand under the button, and the press falls just above the button.
    const { x, y, covered } = await field.evaluate((element) => {
      const button = document.querySelector('main form [type="submit"]')!;
      const place = () => button.parentElement!.getBoundingClientRect();
      const box = () => element.getBoundingClientRect();
      window.scrollBy(0, box().bottom - 20 - place().top);
      return { x: box().left + 30, y: place().top - 5, covered: box().bottom - place().top };
    });
    // Safari scrolls by whole pixels.
    expect(Math.abs(covered - 20)).toBeLessThan(2);
    const before = await page.evaluate(() => window.scrollY);

    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(field).toBeFocused();
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    await page.mouse.up();

    expect(await page.evaluate(() => window.scrollY)).toBeCloseTo(before, 0);
    await expect(field).toBeFocused();
  });
});
