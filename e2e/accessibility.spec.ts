import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, GUEST, GUEST_PAGES, PAGES, test } from './app.ts';

// WCAG 2.1, levels A and AA; the contrast of text is one of the rules of level AA.
const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

async function problemsOn(page: Page) {
  const result = await new AxeBuilder({ page }).withTags(RULES).analyze();
  return result.violations.map((violation) => ({
    rule: violation.id,
    where: violation.nodes.map((node) => node.target.join(' ')),
  }));
}

async function widthBeyondTheWindow(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

function checkThePage(path: string, heading: string): void {
  test(`the page "${heading}" has no accessibility errors and does not scroll sideways`, async ({
    page,
  }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();

    const problems = await problemsOn(page);

    expect(problems).toEqual([]);
    expect(await widthBeyondTheWindow(page)).toBe(0);
  });
}

for (const { path, heading } of PAGES) {
  checkThePage(path, heading);
}

test.describe('a guest', () => {
  test.use({ person: GUEST });

  for (const { path, heading } of GUEST_PAGES) {
    checkThePage(path, heading);
  }

  test('a message about a failure has no accessibility errors', async ({ page }) => {
    await page.route('**/api/v1/languages', (route) =>
      route.fulfill({ status: 400, json: { code: 'bad-request', requestId: 'prepared-request' } }),
    );
    await page.goto('/sign-in');
    await expect(page.getByText('It did not work.')).toBeVisible();

    const problems = await problemsOn(page);

    expect(problems).toEqual([]);
  });
});

test('the page "Nothing found" has no accessibility errors', async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { level: 1, name: 'Nothing found' })).toBeVisible();

  const problems = await problemsOn(page);

  expect(problems).toEqual([]);
});

test('the page shown when a page failed to open has no accessibility errors', async ({ page }) => {
  await page.route('**/assets/LessonsPage-*.js', (route) => route.abort());
  await page.goto('/lessons');
  await expect(
    page.getByRole('heading', { level: 1, name: 'This page failed to open' }),
  ).toBeVisible();

  const problems = await problemsOn(page);

  expect(problems).toEqual([]);
});
