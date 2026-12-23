import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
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

it.each([
  ['a phone turned on its side', false],
  ['a window made narrow', true],
])(
  'keeps the typed passwords and the form on %s before the passwords are sent',
  async (_, wide) => {
    setWideScreen(wide);
    const user = userEvent.setup();
    openThePassword();
    await user.type(await screen.findByLabelText('Current password'), 'the current one');

    act(() => setWideScreen(!wide));

    expect(screen.getByLabelText('Current password')).toHaveValue('the current one');
    expect(screen.queryByRole('heading', { level: 1, name: 'Profile' }) !== null).toBe(wide);
  },
);

it.each([
  ['changed', () => new HttpResponse(null, { status: 204 })],
  [
    'refused for a wrong current password',
    () =>
      HttpResponse.json(
        {
          ...problem(400, 'common.bad-request'),
          errors: [{ field: 'currentPassword', code: 'incorrect' }],
        },
        { status: 400 },
      ),
  ],
])(
  'keeps one form and its answer when the phone is turned while the password is being %s',
  async (outcome, answer) => {
    silenceTheErrorLog();
    const held = anAnswerHeldBack();
    server.use(
      http.put(PASSWORD_PATH, async () => {
        await held.held();
        return answer();
      }),
    );
    const router = openThePassword();
    await fillAndSend();
    await screen.findByRole('button', { name: 'Saving…' });
    expect(screen.getByLabelText('Current password')).toBeDisabled();

    act(() => setWideScreen(true));
    expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    held.letItGo();

    if (outcome === 'changed') {
      await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
      expect(useToasts.getState().toasts).toMatchObject([
        { kind: 'done', text: 'Password changed. Other devices are signed out.' },
      ]);
    } else {
      expect(await screen.findByText('Current password is incorrect')).toBeVisible();
      const current = screen.getByLabelText('Current password');
      expect(current).toBeEnabled();
      expect(current).toHaveFocus();
    }
  },
);

it('follows the width of the window again once the form is no longer in use', async () => {
  const user = userEvent.setup();
  openThePassword();
  await user.type(await screen.findByLabelText('Current password'), 'x');
  act(() => setWideScreen(true));
  await user.clear(screen.getByLabelText('Current password'));

  expect(await screen.findByRole('heading', { level: 1, name: 'Profile' })).toBeVisible();
});

it('takes back on Cancel a new password not sent yet, while it waits for the token', async () => {
  setWideScreen(true);
  const token = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http.put(PASSWORD_PATH, () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openThePassword();
  await screen.findByRole('form', { name: 'Change password' });
  await screen.findByText('English');
  // The token is asked from the server only now, for the new password.
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  server.use(
    http.get('/api/v1/languages', async () => {
      await token.held();
      document.cookie = 'XSRF-TOKEN=a-token; Path=/';
      return HttpResponse.json([]);
    }),
  );
  await fillAndSend();
  await waitFor(() => expect(token.asked()).toBe(1));

  await userEvent.setup().click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  token.letItGo();

  await waitFor(() => expect(screen.getByRole('link', { name: 'Change password' })).toBeVisible());
  await act(() => Promise.resolve());
  expect(sent).toBe(0);
});

it('keeps Cancel closed once the new password has gone, until its answer is told', async () => {
  setWideScreen(true);
  const answer = anAnswerHeldBack();
  server.use(
    http.put(PASSWORD_PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openThePassword();
  await screen.findByRole('form', { name: 'Change password' });
  await fillAndSend();
  await waitFor(() => expect(answer.asked()).toBe(1));

  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  answer.letItGo();
  await waitFor(() =>
    expect(useToasts.getState().toasts).toMatchObject([
      { kind: 'done', text: 'Password changed. Other devices are signed out.' },
    ]),
  );
});
