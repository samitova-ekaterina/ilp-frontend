import type { Page } from '@playwright/test';
import { expect, learner, test } from './app.ts';

// The device remembers the section a moment after its heading is on the screen.
async function remembers(page: Page, section: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => localStorage.getItem('ilp.section'))).toBe(section);
}

test('a user with both roles changes the role by its icon and comes back to it on the device', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  const roles = page.getByRole('group', { name: 'Role' });
  await expect(roles.getByRole('button', { name: 'Teaching' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await roles.getByRole('button', { name: 'Learning' }).click();

  await expect(page).toHaveURL(/\/today$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await expect(roles.getByRole('button', { name: 'Learning' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Profile' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  await remembers(page, '/profile');

  await page.goto('/sign-in');

  await expect(page).toHaveURL(/\/profile$/);
  await expect(
    page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Today' }),
  ).toBeVisible();
});

test('a user with both roles opens the lessons when the device remembers nothing', async ({
  page,
}) => {
  await page.goto('/today');
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await remembers(page, '/today');

  await page.evaluate(() => localStorage.clear());
  await page.goto('/sign-in');

  await expect(page).toHaveURL(/\/lessons$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});

test.describe('a learner with a teacher', () => {
  test.use({ user: learner });

  test('sees that there are no tasks today and no icons of the roles', async ({ page }) => {
    await page.route('**/api/v1/learning-links', (route) =>
      route.fulfill({
        json: [
          {
            id: 'with-teacher',
            kind: 'with_teacher',
            groups: [],
            startedAt: '2026-12-01T10:00:00Z',
            studyLanguage: 'en',
            teacherName: 'Anna Kowalska',
          },
        ],
      }),
    );

    await page.goto('/today');

    await expect(page.getByText('No tasks for today')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Role' })).toHaveCount(0);
  });
});

for (const [mine, others] of [
  ['Lessons', 'Today'],
  ['Today', 'Lessons'],
] as const) {
  test(`the section opened last is remembered with its own role: ${mine} here, ${others} in another tab before`, async ({
    page,
    context,
    user,
  }) => {
    const sections = page.getByRole('navigation', { name: 'Sections' });
    await page.goto(`/${mine.toLowerCase()}`);
    await expect(page.getByRole('heading', { level: 1, name: mine })).toBeVisible();
    const other = await context.newPage();
    await other.route('**/api/v1/languages', (route) => route.fulfill({ json: [] }));
    await other.route('**/api/v1/learning-links', (route) => route.fulfill({ json: [] }));
    await other.route('**/api/v1/users/me', (route) => route.fulfill({ json: user }));
    await other.goto(`/${others.toLowerCase()}`);
    await expect(other.getByRole('heading', { level: 1, name: others })).toBeVisible();
    await remembers(other, `/${others.toLowerCase()}`);
    await other.close();

    await sections.getByRole('link', { name: 'Profile' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
    await sections.getByRole('link', { name: mine }).click();
    await expect(page.getByRole('heading', { level: 1, name: mine })).toBeVisible();
    await remembers(page, `/${mine.toLowerCase()}`);

    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: mine })).toBeVisible();
  });
}

test('the section opened again from a page under it is the one opened last', async ({
  page,
  context,
  user,
}) => {
  await page.goto('/lessons/5');
  await expect(page.getByRole('heading', { level: 1, name: 'Lesson summary' })).toBeVisible();
  const other = await context.newPage();
  await other.route('**/api/v1/languages', (route) => route.fulfill({ json: [] }));
  await other.route('**/api/v1/learning-links', (route) => route.fulfill({ json: [] }));
  await other.route('**/api/v1/users/me', (route) => route.fulfill({ json: user }));
  await other.goto('/today');
  await expect(other.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible();
  await remembers(other, '/today');
  await other.close();

  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('link', { name: 'Lessons' })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  await remembers(page, '/lessons');

  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});
