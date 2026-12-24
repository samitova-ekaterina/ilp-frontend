import type { Page } from '@playwright/test';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';

// A user of the keyboard or of a screen reader goes on from the heading of what has opened: the pressed button has gone.

async function theFocusIsOn(page: Page, heading: string) {
  await expect(page.getByRole('heading', { level: 1, name: heading })).toBeFocused();
}

test.describe('of a guest', () => {
  test.use({ user: GUEST });

  test('goes to the heading of the second screen of the registration and of the first one after Back', async ({
    page,
  }) => {
    await page.goto('/create-account');
    await page.getByLabel('E-mail').fill('anna@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password long enough');
    await page.getByLabel('Country').selectOption('LT');
    await page.getByRole('button', { name: 'Next' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('2/2')).toBeVisible();
    await theFocusIsOn(page, 'Create account');

    await page.getByRole('link', { name: 'Back' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('1/2')).toBeVisible();
    await theFocusIsOn(page, 'Create account');
  });

  test('is not taken by the page that opens first', async ({ page }) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();

    await expect(page.locator('body')).toBeFocused();
  });
});

test.describe('of a learner', () => {
  test.use({ user: learner });

  test('goes to the heading of the profile after a saved name', async ({ page }) => {
    await withTheToken(page);
    await page.route('**/api/v1/users/me', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 204 })
        : route.fulfill({ json: learner }),
    );
    await page.goto('/profile/name');
    await page.getByRole('textbox', { name: 'Name' }).fill('Nina');
    await page.keyboard.press('Enter');

    await expect(page.getByText('Name saved.')).toBeVisible();
    await theFocusIsOn(page, 'Profile');
  });

  test('goes to the heading when the group asked about has gone from the list', async ({
    page,
  }) => {
    await withTheToken(page);
    let groups = [
      { id: 'g-1', name: 'B1 Evening' },
      { id: 'g-2', name: 'B1 Morning' },
    ];
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({
        json: [
          {
            id: 'link-1',
            kind: 'with_teacher',
            groups,
            startedAt: '2026-12-01T10:00:00Z',
            studyLanguage: 'en',
            teacherName: 'Anna Kowalska',
          },
        ],
      }),
    );
    await page.route('**/api/v1/groups/g-1/membership', (route) => {
      groups = groups.slice(1);
      return route.fulfill({ status: 204 });
    });
    await page.goto('/profile/groups');
    await page.getByRole('button', { name: 'Leave group' }).first().focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('button', { name: 'Leave' }).focus();
    await page.keyboard.press('Enter');

    await expect(page.getByText('B1 Evening')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await theFocusIsOn(page, 'My groups');
  });

  test('stays on the link of the menu that has been pressed', async ({ page }) => {
    await page.goto('/today');
    const link = page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('link', { name: 'Profile' });
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();

    await expect(link).toBeFocused();
  });

  test('goes to the heading from a question that opened by itself and is put off', async ({
    page,
  }) => {
    await page.route('**/api/v1/users/me', (route) =>
      route.fulfill({ json: { ...learner, statisticsConsentQuestionPending: true } }),
    );
    await page.goto('/today');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).focus();
    await page.keyboard.press('Enter');

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await theFocusIsOn(page, 'Today');
  });
});
