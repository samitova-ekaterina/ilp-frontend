import type { Page } from '@playwright/test';
import {
  expect,
  inTheLibrary,
  teacherAndLearner,
  test,
  theReport,
  withTheLibrary,
  withTheReport,
} from './app.ts';
import { problemsOn } from './axe.ts';

const LIBRARY = '/library';
const REPORT = '/library/materials/id-of-Clothes/report';
// As long as a name may be, with no place to break.
const LONG_NAME = 'W'.repeat(100);

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test('a row of the library opens the report by its name and the places by their number', async ({
  page,
}) => {
  await withTheLibrary(page, [
    inTheLibrary('Clothes', { approvedExerciseCount: 3, pendingFlagCount: 5 }),
  ]);
  await page.goto(LIBRARY);
  const toTheReport = page.getByRole('link', { name: /^Clothes .*Approved: 3 exercises/ });
  const toThePlaces = page.getByRole('link', { name: 'Clothes, 5 places to check' });
  expect(await problemsOn(page)).toEqual([]);

  await toTheReport.press('Enter');

  await expect(heading(page, 'Clothes worksheet')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Check flagged places · 5' })).toBeVisible();
  await page.getByRole('link', { name: 'Back' }).click();
  await expect(toThePlaces).toBeVisible();

  await toThePlaces.click();

  await expect(page).toHaveURL(/\/library\/materials\/id-of-Clothes\/flagged\?place=/);
  await page.goBack();
  await expect(toThePlaces).toBeVisible();
});

test('the words about what was not parsed open from the keyboard, inside the screen', async ({
  page,
}) => {
  const tasks = { total: 30, recognized: 24, flagged: 3, notParsed: 3 };
  await withTheReport(page, theReport({ tasks }));
  await page.goto(REPORT);
  const tile = page.getByRole('button', { name: /Not parsed/ });

  await tile.press('Enter');

  const cloud = page.getByText(
    'The exercise type was not recognised. Such exercises can only be excluded.',
  );
  await expect(cloud).toBeInViewport({ ratio: 1 });
  expect(await problemsOn(page)).toEqual([]);

  await page.keyboard.press('Escape');
  await expect(cloud).toBeHidden();
  await expect(tile).toBeFocused();
});

for (const language of ['en', 'ru'] as const) {
  test.describe(`with the texts in ${language}`, () => {
    test.use({ user: { ...teacherAndLearner, interfaceLanguage: language } });

    test('a long name and large numbers stay inside the page and its tiles', async ({ page }) => {
      const tasks = { total: 2000, recognized: 1111, flagged: 777, notParsed: 112 };
      await withTheReport(page, theReport({ name: LONG_NAME, pendingFlagCount: 777, tasks }));
      for (const { width, inARow } of [
        { width: 360, inARow: 2 },
        { width: 768, inARow: 2 },
        { width: 1280, inARow: 4 },
      ]) {
        await page.setViewportSize({ width, height: 740 });
        await page.goto(REPORT);
        await expect(heading(page, LONG_NAME)).toBeVisible();

        const sizes = await page.evaluate(() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          const list = document.querySelector('main ul')!;
          const tiles = [...list.children].map((tile) => ({
            top: Math.round(tile.getBoundingClientRect().top),
            hidden: tile.scrollWidth - tile.clientWidth,
          }));
          return { aside: scrollWidth - clientWidth, tiles };
        });

        expect(sizes.aside).toBeLessThanOrEqual(0);
        expect(sizes.tiles.map(({ hidden }) => hidden)).toEqual([0, 0, 0, 0]);
        const first = sizes.tiles[0].top;
        expect(sizes.tiles.filter(({ top }) => top === first)).toHaveLength(inARow);
      }
    });
  });
}
