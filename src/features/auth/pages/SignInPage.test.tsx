import { MutationCache, onlineManager, QueryClient } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import type { Problem } from '../../../shared/models/api';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { askOnce } from '../../../shared/services/actions';
import { aTurnForTheMessages } from '../../../shared/testing/otherTab';
import { withRequests } from '../../../shared/testing/render';
import { ME_PATH, problem, server, teacher } from '../../../shared/testing/server';
import SignInPage from './SignInPage';

const SESSIONS_PATH = '/api/v1/sessions';

let sent: unknown[] = [];
let asksWhoAmI = 0;
let marks: unknown[] = [];

function theServerAnswersTheSignIn(answer: () => Response | Promise<Response>): void {
  server.use(
    http.post(SESSIONS_PATH, async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
    http.get(ME_PATH, () => {
      asksWhoAmI += 1;
      return HttpResponse.json(teacher);
    }),
  );
}

function refusal(status: number, body: Problem, headers?: Record<string, string>): Response {
  return HttpResponse.json(body, { status, headers });
}

function openThePage(address = '/sign-in', page = <SignInPage />) {
  const requests = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    // Only what the request of the form is marked with is seen here: the common handler of the application reads the mark.
    mutationCache: new MutationCache({
      onError: (_error, _variables, _result, mutation) => {
        marks.push(mutation.meta);
      },
    }),
  });
  render(<MemoryRouter initialEntries={[address]}>{withRequests(page, requests)}</MemoryRouter>);
  return { requests, user: userEvent.setup() };
}

async function signInAs(user: ReturnType<typeof userEvent.setup>, email: string, password: string) {
  await screen.findByRole('heading', { level: 1 });
  if (email) {
    await user.type(screen.getByLabelText('E-mail'), email);
  }
  if (password) {
    await user.type(screen.getByLabelText('Password'), password);
  }
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}

afterEach(() => {
  vi.useRealTimers();
  sent = [];
  asksWhoAmI = 0;
  marks = [];
});

it('shows the fields of the frame, ready for the manager of passwords', async () => {
  openThePage();

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  const email = screen.getByLabelText('E-mail');
  expect(email).toHaveAttribute('type', 'email');
  expect(email).toHaveAttribute('autocomplete', 'username');
  expect(email).toHaveAttribute('spellcheck', 'false');
  expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
});

it('signs in and asks "who am I" again before letting the user go, with no message', async () => {
  theServerAnswersTheSignIn(() => new HttpResponse(null, { status: 201 }));
  const { requests, user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a long password of the teacher');

  await waitFor(() => expect(asksWhoAmI).toBe(1));
  expect(sent).toEqual([{ email: 'anna@example.com', password: 'a long password of the teacher' }]);
  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(teacher));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(marks).toEqual([]);
});

it('keeps the button busy until the new answer "who am I" is there', async () => {
  let answerWhoAmI = () => {};
  const untilTheAnswer = new Promise<void>((resolve) => {
    answerWhoAmI = resolve;
  });
  server.use(
    http.post(SESSIONS_PATH, () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, async () => {
      await untilTheAnswer;
      return HttpResponse.json(teacher);
    }),
  );
  const requests = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<MemoryRouter>{withRequests(<SignInPage />, requests)}</MemoryRouter>);
  const user = userEvent.setup();

  await signInAs(user, 'anna@example.com', 'a long password of the teacher');

  const busy = await screen.findByRole('button', { name: 'Signing in…' });
  expect(busy).toBeDisabled();
  answerWhoAmI();
  expect(await screen.findByRole('button', { name: 'Sign in' })).toBeEnabled();
});

it('says that both fields are needed and sends nothing', async () => {
  const { user } = openThePage();
  await screen.findByRole('heading', { level: 1 });

  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  expect(await screen.findByText('Enter an e-mail address')).toBeVisible();
  expect(screen.getByText('Enter your password')).toBeVisible();
  expect(screen.getByLabelText('E-mail')).toHaveFocus();
  expect(sent).toEqual([]);
});

it('shows wrong data under the password, marks both fields and starts the password anew', async () => {
  theServerAnswersTheSignIn(() => refusal(401, problem(401, 'auth.invalid-credentials')));
  const { user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a wrong password');

  const line = await screen.findByRole('alert');
  expect(line).toHaveTextContent('Incorrect e-mail or password.');
  const email = screen.getByLabelText('E-mail');
  const password = screen.getByLabelText('Password');
  for (const field of [email, password]) {
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toContain(line.id);
  }
  expect(password).toHaveValue('');
  expect(password).toHaveFocus();
  expect(email).toHaveValue('anna@example.com');
  expect(marks).toEqual([{ refusalShownByForm: true, nameOfTheForm: 'auth:signIn.title' }]);
});

it('takes the refusal away at the next try', async () => {
  let answers = 0;
  theServerAnswersTheSignIn(() => {
    answers += 1;
    return answers === 1
      ? refusal(401, problem(401, 'auth.invalid-credentials'))
      : new HttpResponse(null, { status: 201 });
  });
  const { user } = openThePage();
  await signInAs(user, 'anna@example.com', 'a wrong password');
  await screen.findByRole('alert');

  await signInAs(user, '', 'the right password');

  await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid');
});

it('counts the pause down every second from the answer, keeps the button closed and frees it at the end', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  theServerAnswersTheSignIn(() =>
    refusal(429, problem(429, 'auth.too-many-attempts'), { 'Retry-After': '3' }),
  );
  openThePage();
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

  await signInAs(user, 'anna@example.com', 'a password');

  const line = await screen.findByRole('alert');
  expect(line).toHaveTextContent('Too many attempts. Try again in 3 seconds.');
  const button = screen.getByRole('button', { name: 'Sign in' });
  expect(button).toBeDisabled();
  expect(screen.getByLabelText('Password')).not.toHaveAttribute('aria-invalid');
  expect(screen.getByLabelText('Password')).toHaveValue('');
  expect(screen.getByLabelText('E-mail')).toHaveValue('anna@example.com');
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(line).toHaveTextContent('Try again in 2 seconds.');
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(button).toBeEnabled();
});

it('shows a text the server could not read as a refusal of the whole form', async () => {
  theServerAnswersTheSignIn(() => refusal(400, problem(400, 'common.bad-request')));
  const { user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a password');

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The text has a hidden character. Type it again.',
  );
  expect(screen.getByLabelText('E-mail')).not.toHaveAttribute('aria-invalid');
});

it('puts a refused field under the field itself and the focus into it', async () => {
  theServerAnswersTheSignIn(() =>
    refusal(400, {
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'password', code: 'size' }],
    }),
  );
  const { user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a password');

  expect(await screen.findByText('At most 128 characters')).toBeVisible();
  expect(screen.getByLabelText('Password')).toHaveFocus();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('leaves a failure of the server to the common handler', async () => {
  theServerAnswersTheSignIn(async () => {
    await delay(1);
    return refusal(500, problem(500, 'common.internal-error'));
  });
  const { user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a password');

  await waitFor(() => expect(marks).toHaveLength(1));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
});

it('leads a user who forgot the password to the page that sends a link', async () => {
  openThePage();

  const link = await screen.findByRole('link', { name: 'Forgot password?' });

  expect(link).toHaveAttribute('href', '/forgot-password');
});

it('tells that the browser has not kept the session when the server sees nobody after the sign-in, and takes it away at the next try', async () => {
  server.use(
    http.post(SESSIONS_PATH, () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => {
      asksWhoAmI += 1;
      return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
  );
  const { requests, user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a long password of the teacher');

  expect(
    await screen.findByText(
      'You have signed in, but the browser did not keep the session. Allow cookies for this site and sign in again.',
    ),
  ).toBeVisible();
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();

  theServerAnswersTheSignIn(() => new HttpResponse(null, { status: 201 }));
  await user.click(screen.getByRole('button', { name: 'Sign in' }));

  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(teacher));
  expect(screen.queryByText(/did not keep the session/)).not.toBeInTheDocument();
});

it('leaves a failure of "who am I" after the sign-in to the frame and shows no refusal of its own', async () => {
  silenceTheErrorLog();
  server.use(
    http.post(SESSIONS_PATH, () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
  );
  const { requests, user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a long password of the teacher');

  await waitFor(() => expect(requests.getQueryState(['me'])?.status).toBe('error'));
  expect(marks).toEqual([]);
  expect(screen.queryByText(/did not keep the session/)).not.toBeInTheDocument();
});

it('keeps the address to return to on the link to a forgotten password', async () => {
  openThePage('/sign-in?from=%2Fprofile%2Fname');

  expect(await screen.findByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
    'href',
    '/forgot-password?from=%2Fprofile%2Fname',
  );
});

// The sign-in page and a button that takes the user to another page, as a link of the menu does.
function SignInOrElsewhere() {
  const [left, setLeft] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setLeft(true)}>
        Elsewhere
      </button>
      {left ? <h2>Another page</h2> : <SignInPage />}
    </>
  );
}

it('does not sign in when the user leaves the page while the sign-in waits for the network', async () => {
  theServerAnswersTheSignIn(() => new HttpResponse(null, { status: 201 }));
  const { user, requests } = openThePage('/sign-in', <SignInOrElsewhere />);
  act(() => onlineManager.setOnline(false));

  try {
    await signInAs(user, 'anna@example.com', 'a password');
    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Elsewhere' }));
    await screen.findByRole('heading', { name: 'Another page' });
  } finally {
    act(() => onlineManager.setOnline(true));
  }
  await aTurnForTheMessages();

  expect(sent).toEqual([]);
  expect(requests.getMutationCache().getAll()).toEqual([]);
});

it('signs in when the network comes back while the user is still on the page', async () => {
  theServerAnswersTheSignIn(() => new HttpResponse(null, { status: 201 }));
  const { user } = openThePage();
  act(() => onlineManager.setOnline(false));

  try {
    await signInAs(user, 'anna@example.com', 'a password');
    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled();
  } finally {
    act(() => onlineManager.setOnline(true));
  }

  await waitFor(() => expect(asksWhoAmI).toBe(1));
  expect(sent).toEqual([{ email: 'anna@example.com', password: 'a password' }]);
});

it('closes the fields while the sign-in is on its way and opens them for wrong data, with the focus on the password', async () => {
  const answer = anAnswerHeldBack();
  theServerAnswersTheSignIn(async () => {
    await answer.held();
    return refusal(401, problem(401, 'auth.invalid-credentials'));
  });
  const { user } = openThePage();

  await signInAs(user, 'anna@example.com', 'a password');
  await screen.findByRole('button', { name: 'Signing in…' });
  expect(screen.getByLabelText('E-mail')).toBeDisabled();
  expect(screen.getByLabelText('Password')).toBeDisabled();
  answer.letItGo();

  await waitFor(() => expect(screen.getByLabelText('Password')).toHaveFocus());
  expect(screen.getByLabelText('E-mail')).toBeEnabled();
});

it('keeps the page opened again closed while a sign-in sent before is on its way, and sends nothing more', async () => {
  theServerAnswersTheSignIn(() => new HttpResponse(null, { status: 201 }));
  askOnce('sign-in');
  const { user } = openThePage();

  const button = await screen.findByRole('button', { name: 'Signing in…' });
  expect(button).toBeDisabled();
  await user.type(screen.getByLabelText('E-mail'), 'anna@example.com');
  await user.type(screen.getByLabelText('Password'), 'a password');
  await act(async () => {
    fireEvent.submit(button.closest('form')!);
  });

  expect(sent).toEqual([]);
});

it('keeps the pause the server asked for after the page was left, and shows it on the page opened again', async () => {
  const answer = anAnswerHeldBack();
  theServerAnswersTheSignIn(async () => {
    await answer.held();
    return refusal(429, problem(429, 'auth.too-many-attempts'), { 'Retry-After': '60' });
  });
  const requests = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const page = () => <MemoryRouter>{withRequests(<SignInPage />, requests)}</MemoryRouter>;
  const { rerender } = render(page());
  const user = userEvent.setup();
  await signInAs(user, 'anna@example.com', 'a password');
  await waitFor(() => expect(answer.asked()).toBe(1));

  rerender(<MemoryRouter>{withRequests(<p>Another page</p>, requests)}</MemoryRouter>);
  rerender(page());
  answer.letItGo();

  expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 1 minute.');
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  expect(sent).toHaveLength(1);
});
