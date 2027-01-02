import type { Page } from '@playwright/test';
import {
  aPlace,
  expect,
  teacherAndLearner,
  test,
  thePlaces,
  withThePlaces,
  withTheToken,
} from './app.ts';
import { problemsOn } from './axe.ts';
import { heldBack } from './twoUsers.ts';

const PLACES = '/library/materials/food/flagged';
const PHONE = { width: 360, height: 740 };
const COMPUTER = { width: 1280, height: 800 };
const LONG = 'W'.repeat(100);

const CHECKED = { checked: true, actions: ['correct', 'exclude'] };
const inExercise = (number: string, other: Parameters<typeof aPlace>[1] = {}) =>
  aPlace(`place-${number}`, {
    exercise: { ...aPlace('any').exercise, id: `exercise-${number}`, number },
    ...other,
  });
const openPlace = (page: Page, number: string) =>
  page.getByRole('heading', { level: 2, name: `Exercise ${number}, page 2.` });

test('from the report through the places and back: confirmed, excluded and returned', async ({
  page,
}) => {
  await withTheToken(page);
  const places = [inExercise('1'), inExercise('2'), inExercise('3')];
  const before = [...places];
  await withThePlaces(page, places);
  await page.route('**/api/v1/flags/place-1/confirmation', (route) => {
    places[0] = { ...places[0], checked: true, actions: ['correct', 'exclude'] };
    return route.fulfill({ status: 204 });
  });
  await page.route('**/api/v1/exercises/exercise-2/exclusion', (route) => {
    const isBack = route.request().method() === 'DELETE';
    places.splice(1, isBack ? 0 : 1, ...(isBack ? [before[1]] : []));
    return route.fulfill({ status: 204 });
  });
  await page.goto('/library/materials/food/report');
  await page.getByRole('link', { name: /^Check flagged places/ }).press('Enter');
  await expect(openPlace(page, '1')).toBeVisible();
  expect(await problemsOn(page)).toEqual([]);

  await page.getByRole('button', { name: 'Confirm this place' }).press('Enter');
  await expect(openPlace(page, '2')).toBeFocused();
  await page.getByRole('button', { name: 'Exclude exercise' }).press('Enter');
  await expect(openPlace(page, '3')).toBeVisible();
  const back = page.getByRole('button', { name: 'Return' });
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport({ ratio: 1 });
  expect(await problemsOn(page)).toEqual([]);

  await back.press('Enter');
  await expect(openPlace(page, '2')).toBeFocused();
  await expect(page.getByText('2 of 3')).toBeVisible();

  // The arrows have left nothing in the history: one step leads to the report.
  await page.getByRole('button', { name: 'Next place' }).click();
  await expect(openPlace(page, '3')).toBeFocused();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: 'Clothes worksheet' })).toBeVisible();
});

test('the open place is the same after a reload, and the page has the whole phone', async ({
  page,
}) => {
  await withThePlaces(page, [inExercise('1'), inExercise('2')]);
  await page.setViewportSize(PHONE);
  await page.goto(PLACES);
  await expect(openPlace(page, '1')).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);

  await page.getByRole('button', { name: 'Next place' }).click();
  await expect(openPlace(page, '2')).toBeVisible();
  await page.reload();
  await expect(openPlace(page, '2')).toBeVisible();

  await page.setViewportSize(COMPUTER);
  await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
  const list = page.getByRole('navigation', { name: 'Places' });
  await list.getByRole('button', { name: /^Exercise 1/ }).click();
  await expect(openPlace(page, '1')).toBeVisible();
});

test('a material that is not there leaves the menu to go on with', async ({ page }) => {
  await page.route('**/api/v1/materials/*/flagged-places', (route) =>
    route.fulfill({ status: 404, json: { code: 'material.not-found', requestId: 'r' } }),
  );
  await page.setViewportSize(PHONE);
  await page.goto(PLACES);

  await expect(page.getByRole('heading', { level: 1, name: 'Nothing found' })).toBeVisible();
  const menu = page.getByRole('navigation', { name: 'Sections' });
  await menu.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
});

test('an answer that comes while the next page is loading does not keep the user here', async ({
  page,
}) => {
  await withTheToken(page);
  const places = [inExercise('1'), inExercise('2')];
  await withThePlaces(page, places);
  const confirmation = heldBack();
  await page.route('**/api/v1/flags/*/confirmation', async (route) => {
    await confirmation.done;
    places[0] = { ...places[0], ...CHECKED };
    return route.fulfill({ status: 204 });
  });
  const code = heldBack();
  await page.route('**/assets/ParsingReportPage*.js', async (route) => {
    await code.done;
    return route.continue();
  });
  await page.goto(PLACES);
  await page.getByRole('button', { name: 'Confirm this place' }).click();
  await page.getByRole('link', { name: 'Back' }).click();
  const read = page.waitForResponse('**/flagged-places');

  confirmation.letGo();
  await read;
  await expect(page.getByRole('button', { name: 'Exclude exercise' })).toBeEnabled();
  code.letGo();

  await expect(page.getByRole('heading', { level: 1, name: 'Clothes worksheet' })).toBeVisible();
});

test('the places that come after Back was pressed do not keep the user here', async ({ page }) => {
  const places = heldBack();
  await page.route('**/api/v1/materials/*/flagged-places', async (route) => {
    await places.done;
    return route.fulfill({ json: thePlaces([inExercise('1')]) });
  });
  const code = heldBack();
  await page.route('**/assets/ParsingReportPage*.js', async (route) => {
    await code.done;
    return route.continue();
  });
  await page.goto(PLACES);
  await page.getByRole('link', { name: 'Back' }).click();

  places.letGo();
  await expect(openPlace(page, '1')).toBeVisible();
  code.letGo();

  await expect(page.getByRole('heading', { level: 1, name: 'Clothes worksheet' })).toBeVisible();
});

test('a place opened far down the page begins from its top', async ({ page }) => {
  const long = { task: { number: 1, text: 'A long sentence. '.repeat(150), body: { parts: [] } } };
  await withThePlaces(page, [inExercise('1', long), inExercise('2', long)]);
  await withTheToken(page);
  await page.route('**/api/v1/flags/*/confirmation', (route) => route.fulfill({ status: 204 }));
  await page.setViewportSize(PHONE);
  await page.goto(PLACES);
  await page.getByRole('button', { name: 'Confirm this place' }).click();

  await expect(openPlace(page, '2')).toBeInViewport();

  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const language of ['en', 'ru'] as const) {
  test.describe(`with the texts in ${language}`, () => {
    test.use({ user: { ...teacherAndLearner, interfaceLanguage: language } });

    test('long names and words stay inside the page', async ({ page }) => {
      const { exercise } = aPlace('any');
      await withThePlaces(page, [
        aPlace('place-1', {
          exercise: { ...exercise, number: null, title: LONG, instruction: LONG },
          task: {
            number: 100,
            text: `${LONG} ___`,
            body: { parts: [{ id: 'g1', key: [LONG, LONG], position: 101 }] },
          },
        }),
        aPlace('place-2', { exercise: { ...exercise, hasType: false }, actions: ['exclude'] }),
      ]);
      for (const width of [360, 768, 1280]) {
        await page.setViewportSize({ width, height: 740 });
        for (const place of ['place-1', 'place-2']) {
          await page.goto(`${PLACES}?place=${place}`);
          await expect(page.getByRole('heading', { level: 2 })).toBeVisible();

          const aside = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );

          expect(aside, `${place}, ${width}`).toBeLessThanOrEqual(0);
        }
      }
    });
  });
}
