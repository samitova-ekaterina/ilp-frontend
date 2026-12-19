import { expect, GUEST, teacherAndLearner, test, withTheToken } from './app.ts';

test.describe('a guest', () => {
  test.use({ user: GUEST });

  test('a guest who forgot the password asks for a link and reads the same answer for any address', async ({
    page,
  }) => {
    await withTheToken(page);
    let sent: unknown = null;
    await page.route('**/api/v1/password-reset-letters', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
    });
    await page.goto('/sign-in');

    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
    await page.getByLabel('E-mail').fill('liza@example.com');
    await page.getByRole('button', { name: 'Send link' }).click();

    await expect(
      page.getByText('If an account with this e-mail exists, a letter with a link is on its way.'),
    ).toBeVisible();
    expect(sent).toEqual({ email: 'liza@example.com' });
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  test('a guest sets a new password by the link from the letter, and the link leaves the address', async ({
    page,
  }) => {
    await withTheToken(page);
    let sent: unknown = null;
    await page.route('**/api/v1/password-resets', async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ status: 204 });
    });
    await page.goto('/password-reset#value-from-the-letter');
    await expect(page).toHaveURL(/\/password-reset$/);

    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();

    await expect(page.getByText('Password changed. Sign in with the new password.')).toBeVisible();
    expect(sent).toEqual({ value: 'value-from-the-letter', password: 'a long new password' });
    await page.getByRole('link', { name: 'Sign in' }).filter({ visible: true }).first().click();
    await expect(page.getByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  });

  test('a guest with an expired link asks for a new one', async ({ page }) => {
    await withTheToken(page);
    await page.route('**/api/v1/password-resets', (route) =>
      route.fulfill({ status: 409, json: { code: 'auth.link-expired', requestId: 'prepared' } }),
    );
    await page.goto('/password-reset#an-old-value');

    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();

    await expect(page.getByText('The link has expired.')).toBeVisible();
    await page.getByRole('link', { name: 'Request a new link' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
  });

  test('a guest confirms the address by the link from the letter and is led to the sign-in', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/email-confirmations', (route) => route.fulfill({ status: 204 }));
    await page.goto('/email-confirmation#value-from-the-letter');

    await expect(page.getByText('Your e-mail is confirmed.')).toBeVisible();
    await expect(page).toHaveURL(/\/email-confirmation$/);
    await expect(page.getByRole('navigation', { name: 'Account' })).toBeAttached();
  });
});

test.describe('a user whose address is not confirmed', () => {
  test.use({ user: { ...teacherAndLearner, emailConfirmed: false } });

  test('a user reads the request to confirm the address above the page and sends the letter again', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/email-confirmation-letters', (route) =>
      route.fulfill({ status: 204 }),
    );
    await page.goto('/lessons');
    await expect(page.getByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();

    await page.getByRole('button', { name: 'Send again' }).click();

    await expect(page.getByText('Letter sent.')).toBeVisible();
  });

  test('a user opens the page of a link for everyone with the menu of the sections', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/email-confirmations', (route) =>
      route.fulfill({ status: 409, json: { code: 'auth.link-used', requestId: 'prepared' } }),
    );
    await page.goto('/email-confirmation#a-used-value');

    await expect(
      page.getByText('The link has already been used or replaced by a newer one.'),
    ).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeAttached();
    await expect(page.getByRole('button', { name: 'Send again' })).toHaveCount(1);
  });
});

test.describe('a signed-in user', () => {
  test.use({ user: teacherAndLearner });

  test('a signed-in user with an expired link of another account asks for a new one on the page of a forgotten password', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/password-resets', (route) =>
      route.fulfill({ status: 409, json: { code: 'auth.link-expired', requestId: 'prepared' } }),
    );
    await page.goto('/password-reset#an-old-value');

    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();
    await expect(page.getByText('The link has expired.')).toBeVisible();
    await page.getByRole('link', { name: 'Request a new link' }).click();

    await expect(page.getByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeAttached();
  });

  test('a signed-in user who sets a new password by a link of another account stays signed in', async ({
    page,
  }) => {
    await withTheToken(page);
    await page.route('**/api/v1/password-resets', (route) => route.fulfill({ status: 204 }));
    await page.goto('/password-reset#a-value-of-another-account');

    await page.getByLabel('New password', { exact: true }).fill('a long new password');
    await page.getByRole('button', { name: 'Save password' }).click();

    await expect(
      page.getByText(
        'The password of the account from the link has been changed. You are still signed in to your own account.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeAttached();
  });
});
