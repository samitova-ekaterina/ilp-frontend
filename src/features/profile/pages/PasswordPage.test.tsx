import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { withRequests } from '../../../shared/testing/render';
import { setWideScreen } from '../../../shared/testing/screenWidth';
import { liza, problem, server, signedInAs } from '../../../shared/testing/server';
import PasswordPage from './PasswordPage';
import ProfilePage from './ProfilePage';

const PASSWORD_PATH = '/api/v1/users/me/password';
const NEW_PASSWORD = 'a new password long enough';

function openThePassword(at = '/profile/password') {
  server.use(signedInAs(liza));
  const router = createMemoryRouter(
    [
      { path: '/profile', Component: ProfilePage },
      { path: '/profile/password', Component: PasswordPage },
    ],
    { initialEntries: [at] },
  );
  render(withRequests(<RouterProvider router={router} />));
  return router;
}

async function fillAndSend(current = 'the current one', fresh = NEW_PASSWORD) {
  const user = userEvent.setup();
  if (current) {
    await user.type(await screen.findByLabelText('Current password'), current);
  }
  if (fresh) {
    await user.type(screen.getByLabelText('New password'), fresh);
  }
  await user.click(screen.getByRole('button', { name: 'Save password' }));
}

it('gives a phone a screen of its own with Back, the two fields and Save password', async () => {
  openThePassword();

  expect(await screen.findByRole('heading', { level: 1, name: 'Change password' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/profile');
  expect(screen.getByLabelText('New password')).toHaveAttribute('autocomplete', 'new-password');
  expect(screen.getByLabelText('Current password')).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
});

it('opens the form in the row of the profile on a computer, with Cancel back to the profile', async () => {
  setWideScreen(true);
  const user = userEvent.setup();
  const router = openThePassword();

  const form = await screen.findByRole('form', { name: 'Change password' });
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(within(form).getByRole('heading', { level: 2, name: 'Change password' })).toBeVisible();
  await user.click(within(form).getByRole('button', { name: 'Cancel' }));

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(screen.queryByRole('form')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Change password' })).toHaveAttribute(
    'href',
    '/profile/password',
  );
});

it('turns from the screen of its own to the row of the profile when the window becomes wide', async () => {
  openThePassword();
  await screen.findByRole('heading', { level: 1, name: 'Change password' });

  act(() => setWideScreen(true));

  expect(await screen.findByRole('form', { name: 'Change password' })).toBeVisible();
  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});

it.each([
  ['the screen of a phone', false],
  ['the row of the profile on a computer', true],
])('changes the password on %s and says that other devices are signed out', async (_, wide) => {
  setWideScreen(wide);
  let sent: unknown = null;
  server.use(
    http.put(PASSWORD_PATH, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openThePassword();

  await fillAndSend();

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual({ currentPassword: 'the current one', password: NEW_PASSWORD });
  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'done', text: 'Password changed. Other devices are signed out.' },
  ]);
});

it('asks for the current password and tells the rule of a new one before it sends anything', async () => {
  openThePassword();

  await fillAndSend('', '');

  expect(await screen.findByText('Enter your current password')).toBeVisible();
  expect(screen.getByLabelText('New password')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getAllByText('At least 15 characters').length).toBeGreaterThan(0);
});

it('says the rule of a new password that is too long', async () => {
  openThePassword();

  await fillAndSend('the current one', 'a'.repeat(129));

  expect(await screen.findByText('At most 128 characters')).toBeVisible();
});

it.each([
  ['currentPassword', 'incorrect', 'Current password is incorrect'],
  ['password', 'compromised', 'Found among leaked passwords'],
  ['password', 'size', 'Check this field'],
])('says the refusal %s %s under its field', async (field, code, text) => {
  silenceTheErrorLog();
  server.use(
    http.put(PASSWORD_PATH, () =>
      HttpResponse.json(
        { ...problem(400, 'common.bad-request'), errors: [{ field, code }] },
        { status: 400 },
      ),
    ),
  );
  openThePassword();

  await fillAndSend();

  expect(await screen.findByText(text)).toBeVisible();
});

it('keeps the button closed during a pause of the server and marks both fields by the line', async () => {
  silenceTheErrorLog();
  server.use(
    http.put(PASSWORD_PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '30' },
      }),
    ),
  );
  openThePassword();

  await fillAndSend();

  const line = await screen.findByText(/^Too many attempts\./);
  const id = line.closest('[id]')!.id;
  expect(screen.getByRole('button', { name: 'Save password' })).toBeDisabled();
  expect(screen.getByLabelText('Current password')).toHaveAttribute(
    'aria-describedby',
    expect.stringContaining(id),
  );
  expect(screen.getByLabelText('New password')).toHaveAttribute(
    'aria-describedby',
    expect.stringContaining(id),
  );
});

it('opens the form in the row of the profile on a computer also by the address with a slash at the end', async () => {
  setWideScreen(true);
  openThePassword('/profile/password/');

  const form = await screen.findByRole('form', { name: 'Change password' });

  expect(screen.getByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
  expect(within(form).getByLabelText('Current password')).toBeVisible();
});
