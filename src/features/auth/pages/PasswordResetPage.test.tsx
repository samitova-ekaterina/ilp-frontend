import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { Problem } from '../../../shared/models/api';
import { takeTheLinksOfTheLetters } from '../../../shared/services/linkValue';
import { startAnotherSession } from '../../../shared/services/request';
import { pausedSince } from '../../../shared/services/shownRefusal';
import { enter } from '../../../shared/testing/enter';
import { openAnotherLetter } from '../../../shared/testing/letter';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  learner,
  ME_PATH,
  nobodySignedIn,
  problem,
  server,
  signedInAs,
  teacher,
} from '../../../shared/testing/server';
import { LETTER_PAGES } from '../paths';
import PasswordResetPage from './PasswordResetPage';

const RESETS_PATH = '/api/v1/password-resets';
const GOOD_PASSWORD = 'a long new password';

let sent: unknown[] = [];

// After a saved password the page asks whether this tab is still signed in: by default the server has ended the session.
function theServerAnswers(answer: () => Response) {
  server.use(
    nobodySignedIn,
    http.post(RESETS_PATH, async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
}

function refusal(status: number, body: Problem) {
  return HttpResponse.json(body, { status });
}

const routers: { dispose: () => void }[] = [];

afterEach(() => {
  routers.splice(0).forEach((router) => router.dispose());
});

function openAt(address: string, requests = newRequests()) {
  // The page keeps the result of a link for the entry of the history of the browser, as in the application:
  // a page drawn anew without the link stands in the same entry.
  window.history.replaceState(window.history.state, '', address);
  takeTheLinksOfTheLetters(LETTER_PAGES);
  const router = createBrowserRouter([
    { path: '/password-reset', Component: PasswordResetPage },
    { path: '/sign-in', Component: () => <h1>Sign in</h1> },
    { path: '/forgot-password', Component: () => <h1>Forgot password</h1> },
  ]);
  routers.push(router);
  render(withRequests(<RouterProvider router={router} />, requests));
  return { router, user: userEvent.setup() };
}

async function save(user: ReturnType<typeof userEvent.setup>, password: string) {
  await screen.findByRole('heading', { level: 1, name: 'New password' });
  if (password) {
    await enter(user, screen.getByLabelText('New password'), password);
  }
  await user.click(screen.getByRole('button', { name: 'Save password' }));
}

afterEach(() => {
  sent = [];
});

it('asks to open the link from the letter again when the address has no value, and gives a guest the way to the sign-in', async () => {
  server.use(nobodySignedIn);
  openAt('/password-reset');

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Save password' })).not.toBeInTheDocument();
  expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
});

it('offers no sign-in to a user on the page without the value of the link', async () => {
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  openAt('/password-reset', requests);

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
});

it('takes the value of the link out of the address and offers the field of a new password', async () => {
  const { router } = openAt('/password-reset#a-value');

  expect(await screen.findByLabelText('New password')).toHaveAttribute(
    'autocomplete',
    'new-password',
  );
  expect(router.state.location.hash).toBe('');
});

it.each([
  ['', 'Enter your password'],
  ['short', 'At least 15 characters'],
  ['x'.repeat(129), 'At most 128 characters'],
])('sends no password the server would refuse for its length: %#', async (password, error) => {
  const { user } = openAt('/password-reset#a-value');

  await save(user, password);

  const field = screen.getByLabelText('New password');
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(field).toHaveAccessibleDescription(error);
  expect(sent).toEqual([]);
});

it('saves the password with the value of the link and leads to the sign-in', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  const { user } = openAt('/password-reset#a-value', requests);

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByRole('status')).toHaveTextContent(
    'Password changed. Sign in with the new password.',
  );
  expect(sent).toEqual([{ value: 'a-value', password: GOOD_PASSWORD }]);
  expect(requests.getQueryData(['me'])).toBeNull();
  await user.click(screen.getByRole('link', { name: 'Sign in' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
});

it.each([
  ['auth.link-expired', 'The link has expired.'],
  ['auth.link-used', 'The link has already been used or replaced by a newer one.'],
])('tells a link refused with %s and offers a new one', async (code, text) => {
  silenceTheErrorLog();
  theServerAnswers(() => refusal(409, problem(409, code)));
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByRole('alert')).toHaveTextContent(text);
  expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Request a new link' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
});

it('tells that a link from no letter does not work', async () => {
  silenceTheErrorLog();
  theServerAnswers(() =>
    refusal(400, {
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'value', code: 'unknown' }],
    }),
  );
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByRole('alert')).toHaveTextContent('This link does not work.');
  expect(screen.getByRole('link', { name: 'Request a new link' })).toBeVisible();
});

it('puts a password found among leaks under its field and keeps the form', async () => {
  silenceTheErrorLog();
  theServerAnswers(() =>
    refusal(400, {
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'password', code: 'compromised' }],
    }),
  );
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);

  const field = await screen.findByLabelText('New password');
  expect(await screen.findByText('Found among leaked passwords')).toBeVisible();
  expect(field).toHaveAttribute('aria-invalid', 'true');
  expect(screen.queryByRole('link', { name: 'Request a new link' })).not.toBeInTheDocument();
});

it('shows the word of saving on the button while the answer is on its way', async () => {
  let answer = () => undefined as unknown;
  server.use(
    nobodySignedIn,
    http.post(
      RESETS_PATH,
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(new HttpResponse(null, { status: 204 }));
        }),
    ),
  );
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByRole('button', { name: 'Saving…' })).toBeDisabled();
  answer();
  expect(await screen.findByRole('status')).toBeVisible();
});

it('leaves a failure of the server to the common handler and keeps the form', async () => {
  silenceTheErrorLog();
  theServerAnswers(() => refusal(500, problem(500, 'common.internal-error')));
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByRole('button', { name: 'Save password' })).toBeEnabled();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.getByLabelText('New password')).toBeVisible();
});

it('sends the value of a second link opened in the same tab, with nothing typed for the first one', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const { router, user } = openAt('/password-reset#first');
  await user.type(await screen.findByLabelText('New password'), 'typed for the first link');
  await waitFor(() => expect(router.state.location.hash).toBe(''));

  act(() => openAnotherLetter('/password-reset#second'));

  await waitFor(() => expect(screen.getByLabelText('New password')).toHaveValue(''));
  await save(user, GOOD_PASSWORD);
  await screen.findByRole('link', { name: 'Sign in' });
  expect(sent).toEqual([{ value: 'second', password: GOOD_PASSWORD }]);
});

it('offers the form again for a second link after the first one was refused', async () => {
  theServerAnswers(() =>
    refusal(400, {
      ...problem(400, 'common.bad-request'),
      errors: [{ field: 'value', code: 'expired' }],
    }),
  );
  const { user } = openAt('/password-reset#first');
  await save(user, GOOD_PASSWORD);
  await screen.findByRole('link', { name: 'Request a new link' });

  act(() => openAnotherLetter('/password-reset#second'));

  expect(await screen.findByLabelText('New password')).toHaveValue('');
  expect(screen.queryByRole('link', { name: 'Request a new link' })).not.toBeInTheDocument();
});

it('tells a user signed in to another account that the own account stays, with no way to the sign-in', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { user } = openAt('/password-reset#a-value-of-another-account', requests);

  await save(user, GOOD_PASSWORD);

  expect(
    await screen.findByText(
      'The password of the account from the link has been changed. You are still signed in to your own account.',
    ),
  ).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
  expect(requests.getQueryData(['me'])).toEqual(learner);
});

it.each([
  ['a password among the leaked', 'compromised', 'Found among leaked passwords'],
  ['a password too short', 'short', 'At least 15 characters'],
])(
  'tells on the page opened anew without the value why the password was refused: %s',
  async (_, code, text) => {
    silenceTheErrorLog();
    theServerAnswers(() =>
      refusal(400, {
        ...problem(400, 'common.bad-request'),
        errors: [{ field: 'password', code }],
      }),
    );
    const { user } = openAt('/password-reset#a-value');
    await save(user, GOOD_PASSWORD);
    await screen.findByText(text);
    cleanup();

    openAt('/password-reset');

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(screen.getByText('Open the link from the letter again.')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Request a new link' })).not.toBeInTheDocument();
  },
);

it('keeps the form with the reason when the request as a whole is refused, and holds it for a pause', async () => {
  silenceTheErrorLog();
  let answer = () => refusal(400, problem(400, 'common.bad-request'));
  theServerAnswers(() => answer());
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);
  expect(await screen.findByRole('alert')).toHaveTextContent('The text has a hidden character.');
  expect(screen.queryByRole('link', { name: 'Request a new link' })).not.toBeInTheDocument();
  answer = () =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': '120' },
    });
  await user.click(screen.getByRole('button', { name: 'Save password' }));

  expect(await screen.findByText(/Too many attempts/)).toBeVisible();
  expect(screen.queryByText(/hidden character/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save password' })).toBeDisabled();
});

it('does not say that the own session stays when the check after the password failed', async () => {
  silenceTheErrorLog();
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  server.use(
    http.get(ME_PATH, () => HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 })),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { user } = openAt('/password-reset#a-value-of-the-own-account', requests);

  await save(user, GOOD_PASSWORD);

  expect(await screen.findByText('Password changed. Sign in with the new password.')).toBeVisible();
  expect(screen.queryByText(/You are still signed in/)).not.toBeInTheDocument();

  // The way to the sign-in asks first who is signed in: the link was of another account.
  const held = anAnswerHeldBack();
  server.use(
    http.get(ME_PATH, async () => {
      await held.held();
      return HttpResponse.json(learner);
    }),
  );
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await screen.findByText('Loading…')).toBeVisible();
  held.letItGo();

  expect(await screen.findByText(/You are still signed in/)).toBeVisible();
});

it('tells again on the page opened anew that the own session stays, once the check has named the user', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { user } = openAt('/password-reset#a-value-of-another-account', requests);
  await save(user, GOOD_PASSWORD);
  await screen.findByText(/You are still signed in/);
  cleanup();

  openAt('/password-reset', requests);

  expect(await screen.findByText(/You are still signed in/)).toBeVisible();
});

it('closes the new password while it is being saved and opens it when the server refuses it', async () => {
  silenceTheErrorLog();
  const answer = anAnswerHeldBack();
  server.use(
    nobodySignedIn,
    http.post(RESETS_PATH, async () => {
      await answer.held();
      return refusal(400, {
        ...problem(400, 'common.bad-request'),
        errors: [{ field: 'password', code: 'compromised' }],
      });
    }),
  );
  const { user } = openAt('/password-reset#a-value');

  await save(user, GOOD_PASSWORD);
  await screen.findByRole('button', { name: 'Saving…' });
  expect(screen.getByLabelText('New password')).toBeDisabled();
  answer.letItGo();

  expect(await screen.findByText('Found among leaked passwords')).toBeVisible();
  expect(screen.getByLabelText('New password')).toBeEnabled();
});

// The page opened anew without the link, as after a sign-in or a sign-out in another tab while the password was on its way.
function openedAnewWhile(answer: () => Response) {
  const held = anAnswerHeldBack();
  server.use(
    nobodySignedIn,
    http.post(RESETS_PATH, async () => {
      await held.held();
      return answer();
    }),
  );
  return held;
}

it('tells on the page opened anew that the password is on its way, then that it has changed', async () => {
  const held = openedAnewWhile(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  const { user } = openAt('/password-reset#a-value', requests);
  await save(user, GOOD_PASSWORD);
  await waitFor(() => expect(held.asked()).toBe(1));

  // The page is drawn anew, without the link: as the frame does after a change of the user.
  cleanup();
  openAt('/password-reset', requests);
  expect(await screen.findByText('Saving…')).toBeVisible();
  held.letItGo();

  expect(await screen.findByText('Password changed. Sign in with the new password.')).toBeVisible();
});

it.each([
  [
    'a refused value of the link',
    () =>
      refusal(400, {
        ...problem(400, 'common.bad-request'),
        errors: [{ field: 'value', code: 'unknown' }],
      }),
    'This link does not work.',
  ],
  [
    'an expired link',
    () => refusal(409, problem(409, 'auth.link-expired')),
    'The link has expired.',
  ],
])('tells on the page opened anew why the link was refused: %s', async (_case, answer, text) => {
  const held = openedAnewWhile(answer);
  const { user } = openAt('/password-reset#a-value');
  await save(user, GOOD_PASSWORD);
  await waitFor(() => expect(held.asked()).toBe(1));

  cleanup();
  openAt('/password-reset');
  held.letItGo();

  expect(await screen.findByText(text)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Request a new link' })).toBeVisible();
});

it('asks for the link again on the page opened anew when the password failed for another reason', async () => {
  silenceTheErrorLog();
  const held = openedAnewWhile(() => refusal(503, problem(503, 'common.unavailable')));
  const { user } = openAt('/password-reset#a-value');
  await save(user, GOOD_PASSWORD);
  await waitFor(() => expect(held.asked()).toBe(1));

  cleanup();
  openAt('/password-reset');
  held.letItGo();

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
});

it('sends the password once when the form is sent twice at the same moment', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const { user } = openAt('/password-reset#a-value');
  await user.type(await screen.findByLabelText('New password'), GOOD_PASSWORD);
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Save password' });

  act(() => {
    button.click();
    button.click();
  });

  expect(await screen.findByText(/^Password changed/)).toBeVisible();
  expect(sent).toHaveLength(1);
});

it('says to a guest who has signed in after the new password and comes back that the user is signed in', async () => {
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  const { user } = openAt('/password-reset#a-value', requests);
  await save(user, GOOD_PASSWORD);
  expect(await screen.findByText('Password changed. Sign in with the new password.')).toBeVisible();
  cleanup();

  server.use(signedInAs(learner));
  startAnotherSession();
  requests.setQueryData(['me'], learner);
  openAt('/password-reset', requests);

  expect(await screen.findByText(/You are still signed in/)).toBeVisible();
});

it('keeps the password of a second link in its form when the first one is answered with a pause before it goes', async () => {
  silenceTheErrorLog();
  const first = anAnswerHeldBack();
  server.use(
    nobodySignedIn,
    http.post(RESETS_PATH, async ({ request }) => {
      sent.push(await request.json());
      await first.held();
      return HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '300' },
      });
    }),
  );
  const { user } = openAt('/password-reset#first');
  await save(user, GOOD_PASSWORD);
  await waitFor(() => expect(first.asked()).toBe(1));
  onlineManager.setOnline(false);
  act(() => openAnotherLetter('/password-reset#second'));
  await waitFor(() => expect(screen.getByLabelText('New password')).toHaveValue(''));
  await save(user, 'the password of the second');
  expect(await screen.findByText('Saving…')).toBeVisible();
  first.letItGo();
  await waitFor(() => expect(pausedSince('password-reset:first')).not.toBeNull());

  act(() => onlineManager.setOnline(true));

  expect(await screen.findByRole('button', { name: 'Save password' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Too many attempts. Try again in 5 minutes.');
  expect(screen.getByLabelText('New password')).toHaveValue('the password of the second');
  expect(sent).toEqual([{ value: 'first', password: GOOD_PASSWORD }]);
});

describe('the same letter opened again while its password is on its way', () => {
  async function openedAgain(answer: () => Response) {
    const held = anAnswerHeldBack();
    server.use(
      nobodySignedIn,
      http.post(RESETS_PATH, async ({ request }) => {
        sent.push(await request.json());
        await held.held();
        return answer();
      }),
    );
    const { user } = openAt('/password-reset#first');
    await save(user, GOOD_PASSWORD);
    await waitFor(() => expect(held.asked()).toBe(1));
    act(() => openAnotherLetter('/password-reset#second'));
    await screen.findByLabelText('New password');
    act(() => openAnotherLetter('/password-reset#first'));
    return { held };
  }

  it('waits for the one answer and shows it', async () => {
    const { held } = await openedAgain(() => new HttpResponse(null, { status: 204 }));
    expect(await screen.findByText('Saving…')).toBeVisible();
    expect(screen.queryByLabelText('New password')).not.toBeInTheDocument();

    held.letItGo();

    expect(
      await screen.findByText('Password changed. Sign in with the new password.'),
    ).toBeVisible();
    expect(sent).toHaveLength(1);
  });

  it('offers the form with the reason when the password was refused', async () => {
    const { held } = await openedAgain(() =>
      refusal(400, {
        ...problem(400, 'common.bad-request'),
        errors: [{ field: 'password', code: 'compromised' }],
      }),
    );

    held.letItGo();

    expect(await screen.findByText('Found among leaked passwords')).toBeVisible();
    expect(screen.getByLabelText('New password')).toHaveValue('');
  });
});
