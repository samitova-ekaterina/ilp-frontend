import type { Page } from '@playwright/test';
import { expect, GUEST, learner, test, withTheToken } from './app.ts';
import { anna, anotherTab, OneUser } from './twoUsers.ts';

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

  test('finds the second screen of the registration at its beginning on a low screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 740, height: 320 });
    await page.goto('/create-account');
    await page.getByLabel('E-mail').fill('anna@example.com');
    await page.getByLabel('Password', { exact: true }).fill('a password long enough');
    await page.getByLabel('Country').selectOption('LT');
    await page.getByRole('button', { name: 'Next' }).focus();
    await page.keyboard.press('Enter');

    await theFocusIsOn(page, 'Create account');
    await expect(page.getByRole('link', { name: 'Back' })).toBeInViewport({ ratio: 1 });
    await expect(page.getByLabel('Age', { exact: true })).toBeInViewport({ ratio: 1 });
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

  // The window goes, the title of the tab changes and the heading is new, all at once: only so WebKit refuses the focus.
  test('goes to the heading of the page that Back opens from under a question', async ({
    page,
  }) => {
    await page.goto('/today');
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('link', { name: 'Profile' })
      .click();
    await page.getByRole('button', { name: 'I teach' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await theFocusIsOn(page, 'Today');
  });

  // On these pages the heading is not drawn again with the user: nothing but the question itself gives the focus back.
  for (const { path, heading } of [
    { path: '/today/tasks/4', heading: 'Task and answer result' },
    { path: '/level', heading: 'Level' },
    { path: '/email-confirmation', heading: 'E-mail confirmation' },
  ]) {
    for (const where of ['here', 'in another tab'] as const) {
      test(`goes to the heading of ${path} from a question answered ${where}`, async ({ page }) => {
        const server = new OneUser({ ...anna, statisticsConsentQuestionPending: true });
        await server.serve(page);
        await page.goto(path);
        const save = page.getByRole('dialog').getByRole('button', { name: 'Save' });
        await save.focus();
        if (where === 'here') {
          await page.keyboard.press('Enter');
        } else {
          const other = await anotherTab(page, server);
          await other.goto('/profile');
          await other.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
        }

        await expect(page.getByRole('dialog')).toHaveCount(0);
        await theFocusIsOn(page, heading);
      });
    }
  }
});
