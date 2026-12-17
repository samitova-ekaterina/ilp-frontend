import { expect, learner, test } from './app.ts';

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
