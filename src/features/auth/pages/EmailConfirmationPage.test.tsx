import { onlineManager } from '@tanstack/react-query';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { StrictMode, useLayoutEffect } from 'react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { askOnce, endTheLink, numberOf, ofTheLink } from '../../../shared/services/actions';
import { takeTheLinksOfTheLetters } from '../../../shared/services/linkValue';
import { forgetTheUser } from '../../../shared/services/me';
import { startAnotherSession } from '../../../shared/services/request';
import { pausedSince } from '../../../shared/services/shownRefusal';
import { aNewUserHasSignedIn } from '../../../shared/services/session';
import { shownMessages } from '../../../shared/testing/messages';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { openAnotherLetter } from '../../../shared/testing/letter';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  learner,
  ME_PATH,
  nobodySignedIn,
  problem,
  server,
  signedInAs,
} from '../../../shared/testing/server';
import { LETTER_PAGES } from '../paths';
import EmailConfirmationPage from './EmailConfirmationPage';

const CONFIRMATIONS_PATH = '/api/v1/email-confirmations';
const LETTERS_PATH = '/api/v1/email-confirmation-letters';
const confirmed: MeResponse = { ...learner, emailConfirmed: true };

let sent: unknown[] = [];

function theServerAnswers(answer: () => Response | Promise<Response>) {
  server.use(
    http.post(CONFIRMATIONS_PATH, async ({ request }) => {
      sent.push(await request.json());
      return answer();
    }),
  );
}

function linkRefused(code: string) {
  return () => HttpResponse.json(problem(409, code), { status: 409 });
}

const routers: { dispose: () => void }[] = [];

afterEach(() => {
  routers.splice(0).forEach((router) => router.dispose());
});

function openAt(
  address: string,
  requests = newRequests(),
  { anotherEntry = false, Page = EmailConfirmationPage } = {},
) {
  // The page keeps the result of a link for the entry of the history of the browser, as in the application:
  // a page drawn anew without the link stands in the same entry, a page opened from the menu in another one.
  if (anotherEntry) {
    window.history.pushState({ key: crypto.randomUUID(), idx: 1 }, '', address);
  } else {
    window.history.replaceState(window.history.state, '', address);
  }
  takeTheLinksOfTheLetters(LETTER_PAGES);
  const router = createBrowserRouter([
    { path: '/email-confirmation', Component: Page },
    { path: '/sign-in', Component: () => <h1>Sign in</h1> },
  ]);
  routers.push(router);
  render(<StrictMode>{withRequests(<RouterProvider router={router} />, requests)}</StrictMode>);
  return { router, user: userEvent.setup() };
}

afterEach(() => {
  sent = [];
});

it('asks to open the link from the letter again when the address has no value', async () => {
  server.use(nobodySignedIn);
  openAt('/email-confirmation');

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
  expect(sent).toEqual([]);
});

it('checks the link once, with its words on the bar of waiting', async () => {
  server.use(nobodySignedIn);
  let answer = () => undefined as unknown;
  theServerAnswers(
    () =>
      new Promise<Response>((resolve) => {
        answer = () => resolve(new HttpResponse(null, { status: 204 }));
      }),
  );
  const { router } = openAt('/email-confirmation#a-value');

  expect(await screen.findByRole('status')).toHaveTextContent('Checking the link…');
  expect(router.state.location.hash).toBe('');
  answer();
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toEqual([{ value: 'a-value' }]);
});

it('confirms the address of a guest and leads to the sign-in', async () => {
  server.use(nobodySignedIn);
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const { user } = openAt('/email-confirmation#a-value');

  expect(await screen.findByText('Your e-mail is confirmed.')).toHaveRole('status');
  await user.click(screen.getByRole('link', { name: 'Sign in' }));
  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
});

it('confirms the address of a signed-in user and asks "who am I" anew', async () => {
  let confirmedNow = false;
  server.use(http.get(ME_PATH, () => HttpResponse.json(confirmedNow ? confirmed : learner)));
  theServerAnswers(() => {
    confirmedNow = true;
    return new HttpResponse(null, { status: 204 });
  });
  openAt('/email-confirmation#a-value');

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
});

it('tells a guest why the link does not work and offers the sign-in', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  theServerAnswers(linkRefused('auth.link-expired'));
  openAt('/email-confirmation#a-value');

  expect(await screen.findByRole('alert')).toHaveTextContent('The link has expired.');
  expect(screen.getByRole('link', { name: 'Sign in' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument();
});

it('tells a signed-in user why the link does not work and sends a new letter', async () => {
  silenceTheErrorLog();
  let answer = () => undefined as unknown;
  server.use(
    signedInAs({ ...learner, interfaceLanguage: 'en' }),
    http.post(
      LETTERS_PATH,
      () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(new HttpResponse(null, { status: 204 }));
        }),
    ),
  );
  theServerAnswers(linkRefused('auth.link-used'));
  const { user } = openAt('/email-confirmation#a-value');

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'The link has already been used or replaced by a newer one.',
  );
  await user.click(screen.getByRole('button', { name: 'Send again' }));
  expect(await screen.findByRole('button', { name: 'Sending…' })).toBeDisabled();
  answer();
  await waitFor(() => expect(shownMessages()).toEqual(['Letter sent.']));
});

it('tells that a link from no letter does not work', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  theServerAnswers(() =>
    HttpResponse.json(
      { ...problem(400, 'common.bad-request'), errors: [{ field: 'value', code: 'unknown' }] },
      { status: 400 },
    ),
  );
  openAt('/email-confirmation#a-value');

  expect(await screen.findByRole('alert')).toHaveTextContent('This link does not work.');
});

it('tells a user whose address is confirmed already that it is, when an old link is opened', async () => {
  silenceTheErrorLog();
  server.use(signedInAs(confirmed));
  theServerAnswers(linkRefused('auth.link-used'));
  openAt('/email-confirmation#a-value');

  expect(await screen.findByText('Your e-mail is already confirmed.')).toHaveRole('status');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send again' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
});

it.each([
  ['an expired link', linkRefused('auth.link-expired'), 'The link has expired.'],
  [
    'an unknown link',
    () =>
      HttpResponse.json(
        { ...problem(400, 'common.bad-request'), errors: [{ field: 'value', code: 'unknown' }] },
        { status: 400 },
      ),
    'This link does not work.',
  ],
])(
  'tells a user whose address is confirmed already why %s was refused',
  async (_, answer, reason) => {
    silenceTheErrorLog();
    server.use(signedInAs(confirmed));
    theServerAnswers(answer);
    openAt('/email-confirmation#a-value');

    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
    expect(screen.queryByText('Your e-mail is already confirmed.')).not.toBeInTheDocument();
  },
);

it('checks the same link again after a failure of the server', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  let answers = 0;
  theServerAnswers(() => {
    answers += 1;
    return answers === 1
      ? HttpResponse.json(problem(500, 'common.internal-error'), { status: 500 })
      : new HttpResponse(null, { status: 204 });
  });
  const { user } = openAt('/email-confirmation#a-value');

  await user.click(await screen.findByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toEqual([{ value: 'a-value' }, { value: 'a-value' }]);
});

it('keeps the result of a used link when "who am I" fails after it and when the page opens anew without the link', async () => {
  silenceTheErrorLog();
  let failing = true;
  server.use(
    http.get(ME_PATH, () =>
      failing
        ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
        : HttpResponse.json(null, { status: 401 }),
    ),
  );
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  const first = openAt('/email-confirmation#a-value-from-the-letter', requests);

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  await waitFor(() => expect(requests.getQueryState(['me'])?.status).toBe('error'));
  first.router.dispose();
  cleanup();
  failing = false;
  server.use(nobodySignedIn);

  openAt('/email-confirmation', requests);

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(screen.queryByText('Open the link from the letter again.')).not.toBeInTheDocument();
  expect(sent).toEqual([{ value: 'a-value-from-the-letter' }]);
});

it('does not show the result of a used link in another entry of the history after the user has changed', async () => {
  server.use(signedInAs({ ...learner, emailConfirmed: true }));
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  openAt('/email-confirmation#a-value-from-the-letter', requests);
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  cleanup();

  forgetTheUser(requests, { tellThatTheSessionEnded: false });
  server.use(nobodySignedIn);
  openAt('/email-confirmation', requests, { anotherEntry: true });

  expect(await screen.findByText(/Open the link from the letter again/)).toBeVisible();
});

it('confirms a second link opened on the same page once, without the reason of the first one', async () => {
  server.use(nobodySignedIn);
  let answer = linkRefused('auth.link-used');
  theServerAnswers(() => answer());
  openAt('/email-confirmation#first');
  await screen.findByRole('link', { name: 'Sign in' });
  answer = () => new HttpResponse(null, { status: 204 });

  act(() => openAnotherLetter('/email-confirmation#second'));

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toEqual([{ value: 'first' }, { value: 'second' }]);
});

it('does not show the result of a link confirmed by a guest after someone has signed in on the same tab', async () => {
  server.use(nobodySignedIn);
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  openAt('/email-confirmation#a-link-of-anna', requests);
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  cleanup();

  aNewUserHasSignedIn();
  server.use(signedInAs(learner));
  openAt('/email-confirmation', requests, { anotherEntry: true });

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
  expect(screen.queryByText('Your e-mail is confirmed.')).not.toBeInTheDocument();
});

it('shows the refusal of the last link, not the result of the first, when the page opens anew without the link', async () => {
  server.use(nobodySignedIn);
  let answer: () => Response = () => new HttpResponse(null, { status: 204 });
  theServerAnswers(() => answer());
  const requests = newRequests();
  openAt('/email-confirmation#first', requests);
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  cleanup();
  answer = linkRefused('auth.link-expired');
  openAt('/email-confirmation#second', requests);
  await screen.findByRole('link', { name: 'Sign in' });
  cleanup();

  openAt('/email-confirmation', requests);

  expect(await screen.findByText('The link has expired.')).toBeVisible();
  expect(screen.queryByText('Your e-mail is confirmed.')).not.toBeInTheDocument();
});

it('shows the result again in the same session when the page opens anew without the link', async () => {
  server.use(signedInAs(confirmed));
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  const requests = newRequests();
  openAt('/email-confirmation#a-value', requests);
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  cleanup();

  openAt('/email-confirmation', requests);

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toEqual([{ value: 'a-value' }]);
});

it('says that the address of the letter is confirmed when the link belongs to another account', async () => {
  server.use(signedInAs(learner));
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));

  openAt('/email-confirmation#a-link-of-anna');

  expect(await screen.findByText('The e-mail address from the letter is confirmed.')).toBeVisible();
  expect(screen.queryByText('Your e-mail is confirmed.')).not.toBeInTheDocument();
});

it('tells on the page drawn anew without the link that the link is being checked', async () => {
  server.use(nobodySignedIn);
  const held = anAnswerHeldBack();
  theServerAnswers(async () => {
    await held.held();
    return new HttpResponse(null, { status: 204 });
  });
  const requests = newRequests();
  openAt('/email-confirmation#a-value', requests);
  await waitFor(() => expect(held.asked()).toBe(1));

  cleanup();
  openAt('/email-confirmation', requests);

  expect(await screen.findByText('Checking the link…')).toBeVisible();
  held.letItGo();
  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
});

it('tells the refusal of the link itself, not the state of the own address, after the user has changed', async () => {
  window.history.replaceState({ key: 'the-page-of-the-link' }, '');
  server.use(signedInAs(confirmed));
  const held = anAnswerHeldBack();
  theServerAnswers(async () => {
    await held.held();
    return linkRefused('auth.link-expired')();
  });
  const requests = newRequests();
  openAt('/email-confirmation#a-value', requests);
  await waitFor(() => expect(held.asked()).toBe(1));
  cleanup();

  aNewUserHasSignedIn();
  held.letItGo();
  openAt('/email-confirmation', requests);

  expect(await screen.findByText('The link has expired.')).toBeVisible();
  expect(screen.queryByText('Your e-mail is already confirmed.')).not.toBeInTheDocument();
});

it('tells a pause of the server while it lasts, then offers to check the same link again', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  let answer: () => Response = () =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': '1' },
    });
  theServerAnswers(() => answer());
  const { user } = openAt('/email-confirmation#a-value');
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts.');
  expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  answer = () => new HttpResponse(null, { status: 204 });

  await user.click(await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 }));

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toHaveLength(2);
});

it('checks the same letter once when it is opened again while its first check waits for the network', async () => {
  server.use(nobodySignedIn);
  theServerAnswers(() => new HttpResponse(null, { status: 204 }));
  onlineManager.setOnline(false);
  const { router } = openAt('/email-confirmation#a-value');
  expect(await screen.findByText('Checking the link…')).toBeVisible();
  await act(() => router.navigate('/sign-in'));
  act(() => openAnotherLetter('/email-confirmation#a-value'));
  expect(await screen.findByText('Checking the link…')).toBeVisible();

  act(() => onlineManager.setOnline(true));

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  await waitFor(() => expect(sent).toHaveLength(1));
});

it('checks the same letter once when it is opened again before the answer, and both entries show the result', async () => {
  server.use(nobodySignedIn);
  const answer = anAnswerHeldBack();
  theServerAnswers(async () => {
    await answer.held();
    return new HttpResponse(null, { status: 204 });
  });
  const { router } = openAt('/email-confirmation#a-value');
  await waitFor(() => expect(sent).toHaveLength(1));
  await act(() => router.navigate('/sign-in'));
  act(() => openAnotherLetter('/email-confirmation#a-value'));
  expect(await screen.findByText('Checking the link…')).toBeVisible();

  answer.letItGo();

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toHaveLength(1);
});

it('does not check the letter again when its answer comes between the drawing of the page and the check', async () => {
  server.use(nobodySignedIn);
  theServerAnswers(linkRefused('auth.link-used'));
  openAt('/email-confirmation#a-value', undefined, { Page: () => <p>Another page</p> });
  await screen.findByText('Another page');
  const { usr } = window.history.state as { usr: { letterLink: string } };
  const check = ofTheLink('email-confirmation', usr.letterLink);
  askOnce(check, 'a-value');
  const number = numberOf(check);
  cleanup();

  openAt('/email-confirmation', undefined, {
    Page: () => {
      useLayoutEffect(() => endTheLink(check, number), []);
      return <EmailConfirmationPage />;
    },
  });

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(sent).toEqual([]);
});

it('does not call a used link confirmed by the address of the user who has signed in since', async () => {
  silenceTheErrorLog();
  server.use(signedInAs(learner));
  theServerAnswers(linkRefused('auth.link-used'));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  openAt('/email-confirmation#a-value', requests);
  expect(
    await screen.findByText('The link has already been used or replaced by a newer one.'),
  ).toBeVisible();
  cleanup();

  startAnotherSession();
  requests.setQueryData(['me'], confirmed);
  openAt('/email-confirmation', requests);

  expect(
    await screen.findByText('The link has already been used or replaced by a newer one.'),
  ).toBeVisible();
});

describe('a link opened during the pause of another one', () => {
  const pause = (seconds: number) => () =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': String(seconds) },
    });

  afterEach(() => {
    vi.useRealTimers();
  });

  async function openTwoLinks(next: () => Response) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    silenceTheErrorLog();
    server.use(nobodySignedIn);
    const answers = [pause(300), next];
    theServerAnswers(() => (answers.shift() ?? next)());
    const { router } = openAt('/email-confirmation#one');
    const first = await screen.findByRole('alert');
    expect(first).toHaveTextContent('Too many attempts. Try again in 5 minutes.');
    act(() => openAnotherLetter('/email-confirmation#two'));
    return { router, first };
  }

  it('says that it will be checked, and is checked once the pause is over, without the first one', async () => {
    const { first } = await openTwoLinks(() => new HttpResponse(null, { status: 204 }));

    // A line of its own, so that a screen reader says it.
    const held = screen.getByRole('alert');
    expect(held).not.toBe(first);
    expect(held).not.toHaveAttribute('aria-live');
    expect(held).toHaveTextContent(
      'This link will then be checked by itself. Keep this page open.',
    );
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(240_000));
    expect(sent).toEqual([{ value: 'one' }]);
    await act(() => vi.advanceTimersByTimeAsync(61_000));

    expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }, { value: 'two' }]);
  });

  it('waits also when it was opened before the pause and has not gone yet', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    silenceTheErrorLog();
    server.use(nobodySignedIn);
    const first = anAnswerHeldBack();
    theServerAnswers(async () => {
      if (sent.length > 1) {
        return new HttpResponse(null, { status: 204 });
      }
      await first.held();
      return pause(300)();
    });
    openAt('/email-confirmation#one');
    await waitFor(() => expect(first.asked()).toBe(1));
    onlineManager.setOnline(false);
    act(() => openAnotherLetter('/email-confirmation#two'));
    expect(await screen.findByText('Checking the link…')).toBeVisible();
    first.letItGo();
    await waitFor(() => expect(pausedSince('email-confirmation:one')).not.toBeNull());

    act(() => onlineManager.setOnline(true));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This link will then be checked by itself. Keep this page open.',
    );
    expect(sent).toEqual([{ value: 'one' }]);
    await act(() => vi.advanceTimersByTimeAsync(301_000));
    expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }, { value: 'two' }]);
  });

  it('gives way to the next link opened, which is told anew', async () => {
    await openTwoLinks(() => new HttpResponse(null, { status: 204 }));
    const second = screen.getByRole('alert');

    act(() => openAnotherLetter('/email-confirmation#three'));

    expect(screen.getByRole('alert')).not.toBe(second);
    await act(() => vi.advanceTimersByTimeAsync(301_000));
    expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }, { value: 'three' }]);
  });

  it('waits for the user after a pause of its own', async () => {
    await openTwoLinks(pause(60));

    await act(() => vi.advanceTimersByTimeAsync(301_000));
    await waitFor(() => expect(sent).toHaveLength(2));
    await act(() => vi.advanceTimersByTimeAsync(61_000));

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }, { value: 'two' }]);
  });

  it('is not sent from another page, and is asked for again on the page opened later', async () => {
    const { router } = await openTwoLinks(() => new HttpResponse(null, { status: 204 }));

    await act(() => router.navigate('/sign-in'));
    await act(() => vi.advanceTimersByTimeAsync(301_000));
    await act(() => router.navigate(-1));

    expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
    expect(sent).toEqual([{ value: 'one' }]);
  });
});

it('tells a guest of a refusal without a reason and offers to check the same link again', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  let answer = () => new HttpResponse(null, { status: 401 });
  theServerAnswers(() => answer());
  const { user } = openAt('/email-confirmation#a-value');
  expect(await screen.findByRole('alert')).toHaveTextContent('It did not work.');
  answer = () => new HttpResponse(null, { status: 204 });

  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
});

it('keeps the refusal without a reason on the page opened anew, with the request to open the link again', async () => {
  silenceTheErrorLog();
  server.use(nobodySignedIn);
  theServerAnswers(() => new HttpResponse(null, { status: 401 }));
  const { router } = openAt('/email-confirmation#a-value');
  expect(await screen.findByRole('alert')).toHaveTextContent('It did not work.');
  await act(() => router.navigate('/sign-in'));

  await act(() => router.navigate(-1));

  expect(await screen.findByText('Open the link from the letter again.')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('It did not work.');
});
