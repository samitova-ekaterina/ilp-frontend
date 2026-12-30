import type { Page } from '@playwright/test';
import { expect, inABusyBrowser, learner, teacherAndLearner, test } from './app.ts';
import { problemsOn } from './axe.ts';

const UPLOAD = '/library/upload';
const PDF = {
  name: 'Clothes worksheet.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF'),
};
const DOCUMENT = {
  name: 'notes.docx',
  mimeType: 'application/msword',
  buffer: Buffer.from('notes'),
};
// As long as a file system lets a name be, with no place to break.
const LONG_NAME = `${'worksheet_'.repeat(20)}.pdf`;

// Playwright catches the window of files only while somebody listens, and does not wait until the browser begins to:
// a quick press could come before that.
test.beforeEach(({ page }) => {
  page.on('filechooser', () => undefined);
});

async function openTheUpload(page: Page) {
  await page.goto(UPLOAD);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toBeVisible();
}

async function choose(page: Page, name: string, file: typeof PDF) {
  const asked = page.waitForEvent('filechooser');
  await page.getByRole('button', { name }).click();
  await (await asked).setFiles(file);
}

async function noScrollToTheSide(page: Page) {
  const { scrollWidth, clientWidth } = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return { scrollWidth, clientWidth };
  });
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
}

test('a user chooses a file, changes it and fills the form', async ({ page }) => {
  await openTheUpload(page);
  expect(await problemsOn(page)).toEqual([]);

  await choose(page, 'Choose a file', PDF);

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');

  await choose(page, 'Choose another file', { ...PDF, name: 'Travel.pdf' });

  await expect(page.getByText('Travel.pdf')).toBeVisible();
  await expect(page.getByText(PDF.name)).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
  await expect(page.getByRole('button', { name: 'Upload', exact: true })).toBeEnabled();
});

test('the same file can be chosen again', async ({ page }) => {
  await openTheUpload(page);
  await choose(page, 'Choose a file', DOCUMENT);
  await expect(page.locator('form').getByRole('alert')).toBeVisible();

  await choose(page, 'Choose another file', DOCUMENT);
  await choose(page, 'Choose another file', PDF);

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
});

test('a file that is not a PDF is refused at once, with one button to choose another', async ({
  page,
}) => {
  await openTheUpload(page);

  await choose(page, 'Choose a file', DOCUMENT);

  await expect(page.locator('form').getByRole('alert')).toHaveText(
    'The file is not a PDF or is damaged. Upload another PDF file.',
  );
  const another = page.getByRole('button', { name: 'Choose another file' });
  await expect(another).toHaveCount(1);
  await expect(another).toBeFocused();
  await expect(page.getByRole('button', { name: 'Upload', exact: true })).toHaveCount(0);
  expect(await problemsOn(page)).toEqual([]);
});

test('an empty form says what is missing, and the lines are seen', async ({ page }) => {
  await openTheUpload(page);

  await page.getByRole('button', { name: 'Upload', exact: true }).click();

  await expect(page.getByText('Choose a PDF file')).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Choose the material level')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeFocused();
  expect(await problemsOn(page)).toEqual([]);
});

test('the hint about the file opens over the form with the limits of the server', async ({
  page,
}) => {
  await openTheUpload(page);
  const hint = page.getByText('PDF with selectable text, up to 30 pages and 50 MB');
  await expect(hint).toBeHidden();

  await page.getByRole('button', { name: 'About the file' }).click();

  await expect(hint).toBeInViewport({ ratio: 1 });
  expect(await problemsOn(page)).toEqual([]);

  // The words can be pressed, to select them for example.
  await hint.click();
  await expect(hint).toBeVisible();

  // A press on the form itself closes it, and the hint is not in the way of the list under it.
  await page.getByRole('heading', { level: 1 }).click();
  await expect(hint).toBeHidden();
});

test('the file and the level stay when the window changes its width', async ({ page }) => {
  await openTheUpload(page);
  await choose(page, 'Choose a file', PDF);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('B1');

  for (const width of [360, 1280, 360]) {
    await page.setViewportSize({ width, height: 740 });
    await expect(page.getByText(PDF.name)).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('B1');
  }
});

for (const interfaceLanguage of ['en', 'ru'] as const) {
  test.describe(`a long name of a file on a screen in "${interfaceLanguage}"`, () => {
    test.use({
      user: { ...teacherAndLearner, interfaceLanguage },
      locale: interfaceLanguage,
    });

    test('breaks inside the form, and the ? stays beside it', async ({ page }) => {
      await page.goto(UPLOAD);
      const button = page.locator('form button').first();
      await expect(button).toBeVisible();
      const asked = page.waitForEvent('filechooser');
      await button.click();
      await (await asked).setFiles({ ...PDF, name: LONG_NAME });

      const name = page.getByText(LONG_NAME);
      await expect(name).toBeVisible();
      await noScrollToTheSide(page);
      const text = (await name.boundingBox())!;
      const hint = (await page.locator('button[aria-expanded]').boundingBox())!;
      expect(text.x + text.width).toBeLessThanOrEqual(hint.x - 8 + 0.5);
      expect(hint.x + hint.width).toBeLessThanOrEqual(page.viewportSize()!.width - 16 + 0.5);
      expect(hint.width).toBeGreaterThanOrEqual(48);
    });
  });
}

test.describe('the upload of a learner', () => {
  test.use({ user: learner });

  test('Back leads to the home page of the learner', async ({ page }) => {
    await openTheUpload(page);

    await page.getByRole('link', { name: 'Back' }).click();

    await expect(page).toHaveURL(/\/today$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  });
});

test('the address of the upload opens the same page whatever its letters and its last slash', async ({
  page,
}) => {
  await page.goto('/Library/Upload/');

  await expect(page.getByRole('heading', { level: 1, name: 'Upload material' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose a file' })).toBeVisible();
});

// What a user meets at the middle of each place of the menu: the menu itself, or something drawn over it.
async function coveredPlacesOfTheMenu(page: Page): Promise<string[]> {
  return page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link')
    .evaluateAll((links) =>
      links
        .filter((link) => {
          const { left, top, width, height } = link.getBoundingClientRect();
          const met = document.elementFromPoint(left + width / 2, top + height / 2);
          return !link.contains(met);
        })
        .map((link) => link.textContent ?? ''),
    );
}

// A phone on its side and a small window: the form is higher than the screen and goes under the menu.
for (const [width, height] of [
  [667, 375],
  [360, 420],
]) {
  test(`the form goes under the menu of the sections on a screen ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openTheUpload(page);
    await choose(page, 'Choose a file', PDF);

    for (let top = 0; top <= 400; top += 20) {
      await page.evaluate((top) => window.scrollTo(0, top), top);
      expect(await coveredPlacesOfTheMenu(page), `scrolled by ${top}`).toEqual([]);
    }
  });
}

test('the open hint is drawn over the menu on a very low screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 420 });
  await openTheUpload(page);
  await page.getByRole('button', { name: 'About the file' }).click();
  const hint = page.getByText('PDF with selectable text, up to 30 pages and 50 MB');
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await expect(hint).toBeVisible();

  // The window becomes as low as brings the menu under the middle of the hint.
  const { y, height } = (await hint.boundingBox())!;
  const high = (await menu.boundingBox())!.height;
  await page.setViewportSize({ width: 360, height: Math.round(y + height / 2 + high) });

  const met = await hint.evaluate((words) => {
    const box = words.getBoundingClientRect();
    const nav = document.querySelector('nav')!.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.bottom - 4];
    return {
      overlap: nav.top < y && box.bottom > nav.top,
      hint: words.contains(document.elementFromPoint(x, y)),
    };
  });
  expect(met).toEqual({ overlap: true, hint: true });
});

test('a file and a level stay chosen in a busy browser', async ({ page }) => {
  await inABusyBrowser(page);
  await openTheUpload(page);

  await choose(page, 'Choose a file', DOCUMENT);
  await expect(page.locator('form').getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Choose another file' })).toBeFocused();
  await choose(page, 'Choose another file', PDF);
  await page.getByRole('combobox', { name: 'Material level' }).selectOption('A2');

  await expect(page.getByText(PDF.name)).toBeVisible();
  await expect(page.locator('form').getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('combobox', { name: 'Material level' })).toHaveValue('A2');
});
