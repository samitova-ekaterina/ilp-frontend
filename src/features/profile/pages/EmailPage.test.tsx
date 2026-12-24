import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it } from 'vitest';
import { noteAnActionDone } from '../../../shared/services/owner';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { openPageAt } from '../../../shared/testing/pageAt';
import { liza, ME_PATH, problem, server } from '../../../shared/testing/server';
import EmailPage from './EmailPage';

const EMAIL_PATH = '/api/v1/users/me/email';
const unconfirmed = { ...liza, emailConfirmed: false };

afterEach(() => onlineManager.setOnline(true));

function openTheEmail(user = unconfirmed) {
  return openPageAt('/profile/email', EmailPage, user, '/profile');
}

async function fillAndSend(email = 'new@example.com', password = 'the current one') {
  const user = userEvent.setup();
  await user.type(await screen.findByRole('textbox', { name: 'New e-mail' }), email);
  await user.type(screen.getByLabelText('Current password'), password);
  await user.click(screen.getByRole('button', { name: 'Save' }));
}

function refuseWith(status: number, body: object) {
  server.use(http.put(EMAIL_PATH, () => HttpResponse.json(body, { status })));
}

it('explains the correction and asks for the new address and the current password', async () => {
  openTheEmail();

  expect(await screen.findByRole('heading', { level: 1, name: 'E-mail' })).toBeVisible();
  expect(
    screen.getByText(
      'You can correct the address while it is not confirmed. A new letter will come to the new address.',
    ),
  ).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'New e-mail' })).toHaveAttribute('type', 'email');
  expect(screen.getByLabelText('Current password')).toHaveAttribute(
    'autocomplete',
    'current-password',
  );
});

it('leads a user whose address is confirmed back to the profile', async () => {
  const router = openTheEmail(liza);

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
});

it('asks for both fields before it sends anything', async () => {
  const user = userEvent.setup();
  openTheEmail();

  await user.click(await screen.findByRole('button', { name: 'Save' }));

  expect(await screen.findByText('Enter an e-mail address')).toBeVisible();
  expect(screen.getByText('Enter your current password')).toBeVisible();
});

it('does not send an address longer than 254 characters', async () => {
  openTheEmail();

  await fillAndSend(`${'a'.repeat(245)}@example.com`);

  expect(await screen.findByText('At most 254 characters')).toBeVisible();
});

it('corrects the address, goes back to the profile and says what comes next', async () => {
  let sent: unknown = null;
  server.use(
    http.put(EMAIL_PATH, async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const router = openTheEmail();

  await fillAndSend();

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(sent).toEqual({ email: 'new@example.com', currentPassword: 'the current one' });
  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'done', text: 'E-mail changed. Confirm it with the link from the new letter.' },
  ]);
});

it('says under the address that another account has it', async () => {
  silenceTheErrorLog();
  refuseWith(409, problem(409, 'user.email-taken'));
  openTheEmail();

  await fillAndSend();

  expect(await screen.findByText('An account with this e-mail already exists.')).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'New e-mail' })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(screen.getByRole('textbox', { name: 'New e-mail' })).toHaveFocus();
});

it('says under the current password that it is wrong', async () => {
  silenceTheErrorLog();
  refuseWith(400, {
    ...problem(400, 'common.bad-request'),
    errors: [{ field: 'currentPassword', code: 'incorrect' }],
  });
  openTheEmail();

  await fillAndSend();

  expect(await screen.findByText('Current password is incorrect')).toBeVisible();
});

it('goes back to the profile and tells the reason when the address has been confirmed in the meantime', async () => {
  silenceTheErrorLog();
  let confirmed = false;
  const router = openTheEmail();
  server.use(
    http.put(EMAIL_PATH, () => {
      confirmed = true;
      return HttpResponse.json(problem(409, 'user.email-already-confirmed'), { status: 409 });
    }),
    http.get(ME_PATH, () => HttpResponse.json({ ...liza, emailConfirmed: confirmed })),
  );

  await fillAndSend();

  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
  expect(useToasts.getState().toasts).toMatchObject([
    { kind: 'done', text: 'Your e-mail is already confirmed.' },
  ]);
});

it('keeps the button closed during a pause of the server', async () => {
  silenceTheErrorLog();
  server.use(
    http.put(EMAIL_PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '58' },
      }),
    ),
  );
  openTheEmail();

  await fillAndSend();

  expect(await screen.findByText(/^Too many attempts\. Try again in 58 seconds\.$/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

it('closes both fields while the correction is being sent', async () => {
  const answer = anAnswerHeldBack();
  const router = openTheEmail();
  server.use(
    http.put(EMAIL_PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );

  await fillAndSend();
  await screen.findByRole('button', { name: 'Saving…' });

  expect(screen.getByRole('textbox', { name: 'New e-mail' })).toBeDisabled();
  expect(screen.getByLabelText('Current password')).toBeDisabled();
  answer.letItGo();
  await waitFor(() => expect(router.state.location.pathname).toBe('/profile'));
});

it('says under the address that another tab has corrected it meanwhile, and keeps what was typed', async () => {
  silenceTheErrorLog();
  let sent = 0;
  server.use(
    http.put(EMAIL_PATH, () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  openTheEmail();
  await screen.findByRole('textbox', { name: 'New e-mail' });
  act(() => onlineManager.setOnline(false));
  await fillAndSend();
  await screen.findByRole('button', { name: 'Saving…' });

  noteAnActionDone('email');
  act(() => onlineManager.setOnline(true));

  const address = screen.getByRole('textbox', { name: 'New e-mail' });
  await waitFor(() => expect(address).toHaveAccessibleDescription('Changed in another window.'));
  expect(address).toHaveFocus();
  expect(address).toHaveValue('new@example.com');
  expect(screen.getByLabelText('Current password')).toHaveValue('the current one');
  expect(screen.getByLabelText('Current password')).not.toHaveAttribute('aria-invalid', 'true');
  expect(sent).toBe(0);
});
