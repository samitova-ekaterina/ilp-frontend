import type { Page } from '@playwright/test';
import { expect, GUEST, learner, test } from './app.ts';

// A name of a text, as "rows.name" or "profile:rows.name", is never a word for the user.
const NAME_OF_A_TEXT = /\b[a-z][A-Za-z]*(?:[.:][a-z][A-Za-z-]*)+\b/;

async function noNamesOfTexts(page: Page) {
  expect(await page.locator('body').innerText()).not.toMatch(NAME_OF_A_TEXT);
}

// The server of the files has them again after `there` is called; 404 is not asked again by the library at once.
async function theTextsHaveGone(page: Page, files: string) {
  let gone = true;
  await page.route(files, (route) => (gone ? route.fulfill({ status: 404 }) : route.fallback()));
  return () => {
    gone = false;
  };
}

test.describe('the texts that have not come, of a learner', () => {
  test.use({ user: learner });

  test('a page without the texts of its section says so, and opens on the next visit', async ({
    page,
  }) => {
    const back = await theTextsHaveGone(page, '**/locales/*/profile.json');
    await page.goto('/today');
    const menu = page.getByRole('navigation', { name: 'Sections' });
    await menu.getByRole('link', { name: 'Profile' }).click();

    await expect(page.getByRole('alert').getByRole('heading')).toHaveText(
      'This page failed to open',
    );
    await noNamesOfTexts(page);

    back();
    await menu.getByRole('link', { name: 'Today' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
    await menu.getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Name/ })).toBeVisible();
  });

  test('a question whose texts have not come is not asked', async ({ page }) => {
    await theTextsHaveGone(page, '**/locales/*/profile.json');
    await page.route('**/api/v1/users/me', (route) =>
      route.fulfill({ json: { ...learner, statisticsConsentQuestionPending: true } }),
    );
    const asked = page.waitForResponse('**/locales/en/profile.json');
    await page.goto('/today');
    await asked;
    await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await noNamesOfTexts(page);
  });
});

test.describe('the texts that have not come, of a guest', () => {
  test.use({ user: GUEST });

  test('without the common texts the application says that it did not open', async ({ page }) => {
    await theTextsHaveGone(page, '**/locales/**');
    await page.goto('/sign-in');

    await expect(page.getByRole('alert')).toContainText('This page failed to open');
    await noNamesOfTexts(page);
  });

  test('a language whose texts have not come is asked for again when it is pressed again', async ({
    page,
  }) => {
    const back = await theTextsHaveGone(page, '**/locales/ru/**');
    await page.goto('/sign-in');
    const russian = page.locator('button[lang="ru"]');
    const asked = page.waitForResponse('**/locales/ru/auth.json');
    await russian.click();
    await asked;
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    back();
    await russian.click();

    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
    await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Sign in');
  });

  test('the page stays in its language when the English texts have not come', async ({ page }) => {
    await page.addInitScript(() => window.localStorage.setItem('ilp.language', 'ru'));
    await theTextsHaveGone(page, '**/locales/en/auth.json');
    await page.goto('/sign-in');
    const title = await page.getByRole('heading', { level: 1 }).innerText();
    const asked = page.waitForResponse('**/locales/en/auth.json');
    await page.locator('button[lang="en"]').click();
    await asked;

    await expect(page.locator('button[lang="en"]')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await noNamesOfTexts(page);
  });
});
