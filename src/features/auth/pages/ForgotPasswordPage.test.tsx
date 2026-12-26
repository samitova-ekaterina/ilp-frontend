import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Problem } from '../../../shared/models/api';
import { enter } from '../../../shared/testing/enter';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { askOnce } from '../../../shared/services/actions';
import { withRequests } from '../../../shared/testing/render';
import { problem, server } from '../../../shared/testing/server';
import ForgotPasswordPage from './ForgotPasswordPage';

const LETTERS_PATH = '/api/v1/password-reset-letters';

let sent: unknown[] = [];

function theServerAnswers(answer: () => Response) {
  server.use(
    http.post(LETTERS_PATH, async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
}

function refusal(status: number, body: Problem, headers?: Record<string, string>) {
  return HttpResponse.json(body, { status, headers });
}

function openThePage(user = userEvent.setup()) {
  render(<MemoryRouter>{withRequests(<ForgotPasswordPage />)}</MemoryRouter>);
  return user;
}

async function ask(user: ReturnType<typeof userEvent.setup>, email: string) {
  await screen.findByRole('heading', { level: 1, name: 'Forgot password' });
  if (email) {
    await enter(user, screen.getByLabelText('E-mail'), email);
  }
  await user.click(screen.getByRole('button', { name: 'Send link' }));
}

afterEach(() => {
  sent = [];
  vi.useRealTimers();
});

it('tells what the page does and offers the field of the address for the manager of passwords', async () => {
  openThePage();

  expect(
    await screen.findByText(
      'Enter the e-mail of your account. We will send a link to set a new password.',
    ),
  ).toBeVisible();
  expect(screen.getByLabelText('E-mail')).toHaveAttribute('autocomplete', 'username');
});

it('says that the address is needed and sends nothing', async () => {
  const user = openThePage();

  await ask(user, '');

  expect(await screen.findByText('Enter an e-mail address')).toBeVisible();
  expect(sent).toEqual([]);
});

it.each([
  ['no @', 'anna.example.org', 'Enter an e-mail address'],
  ['too many characters', `${'a'.repeat(250)}@example.org`, 'At most 254 characters'],
])('does not send an address with %s and says why', async (_, address, why) => {
  const user = openThePage();

  await ask(user, address);

  expect(await screen.findByText(why)).toBeVisible();
  expect(sent).toEqual([]);
});

it('says the same after any address and keeps the form, so a wrong address can be corrected', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const user = openThePage();

  await ask(user, 'anna@example.com');

  expect(await screen.findByRole('status')).toHaveTextContent(
    'If an account with this e-mail exists, a letter with a link is on its way.',
  );
  expect(sent).toEqual([{ email: 'anna@example.com' }]);
  expect(screen.getByLabelText('E-mail')).toHaveValue('anna@example.com');
});

it('takes the line away when the address is sent again', async () => {
  let answer = () => new HttpResponse(null, { status: 204 }) as Response;
  theServerAnswers(() => answer());
  const user = openThePage();
  await ask(user, 'anna@example.com');
  await screen.findByRole('status');
  answer = () => refusal(400, { ...problem(400, 'common.bad-request'), errors: [] });
  silenceTheErrorLog();

  await user.click(screen.getByRole('button', { name: 'Send link' }));

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The text has a hidden character. Type it again.',
  );
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it('puts a refused address under its field', async () => {
  silenceTheErrorLog();
  theServerAnswers(() =>
    refusal(400, {
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'email', code: 'email' }],
    }),
  );
  const user = openThePage();

  await ask(user, 'anna@example');

  expect(await screen.findByText('Enter an e-mail address')).toBeVisible();
  expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true');
});

it('counts a pause down and keeps the button closed until its end', async () => {
  silenceTheErrorLog();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  theServerAnswers(() =>
    refusal(429, problem(429, 'auth.too-many-attempts'), { 'Retry-After': '2' }),
  );
  const user = openThePage(userEvent.setup({ advanceTimers: vi.advanceTimersByTime }));

  await ask(user, 'anna@example.com');

  const line = await screen.findByRole('alert');
  expect(line).toHaveTextContent('Too many attempts. Try again in 2 seconds.');
  const button = screen.getByRole('button', { name: 'Send link' });
  expect(button).toBeDisabled();
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(button).toBeEnabled();
});

it('shows the word of sending on the button while the answer is on its way', async () => {
  let answer = () => undefined as unknown;
  server.use(
    http.post(
      LETTERS_PATH,
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(new HttpResponse(null, { status: 204 }));
        }),
    ),
  );
  const user = openThePage();

  await ask(user, 'anna@example.com');

  expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();
  answer();
  expect(await screen.findByRole('button', { name: 'Send link' })).toBeEnabled();
});

it('closes the address while the letter is being asked for and opens it at the answer', async () => {
  const answer = anAnswerHeldBack();
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  server.use(
    http.post(LETTERS_PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = openThePage();

  await ask(user, 'anna@example.com');
  await screen.findByRole('button', { name: 'Sending…' });
  expect(screen.getByLabelText('E-mail')).toBeDisabled();
  answer.letItGo();

  await waitFor(() => expect(screen.getByLabelText('E-mail')).toBeEnabled());
});

it('takes away the answer about the letter once the address in the field is another one', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const user = openThePage();
  await ask(user, 'anna@example.com');
  const field = screen.getByLabelText('E-mail');
  expect(await screen.findByText(/If an account with this e-mail exists/)).toBeVisible();

  await user.type(field, 'x');
  expect(screen.queryByText(/If an account with this e-mail exists/)).not.toBeInTheDocument();
  await user.type(field, '{Backspace}');

  expect(screen.getByText(/If an account with this e-mail exists/)).toBeVisible();
});

it('keeps the page opened again closed while a letter asked for before is on its way, and asks for no other', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  askOnce('password-reset-letter');
  const user = openThePage();

  const button = await screen.findByRole('button', { name: 'Sending…' });
  expect(button).toBeDisabled();
  await user.type(screen.getByLabelText('E-mail'), 'anna@example.com');
  await act(async () => {
    fireEvent.submit(button.closest('form')!);
  });

  expect(sent).toEqual([]);
});
