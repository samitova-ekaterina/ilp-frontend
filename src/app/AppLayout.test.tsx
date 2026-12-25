import { onlineManager } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createBrowserRouter, createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it, vi } from 'vitest';
import { PageHeading } from '../shared/components/PageHeading';
import type { MeResponse } from '../shared/models/api';
import EmailConfirmationPage from '../features/auth/pages/EmailConfirmationPage';
import { LETTER_PAGES } from '../features/auth/paths';
import { takeTheLinksOfTheLetters } from '../shared/services/linkValue';
import { askWhoAmIAnew, useMe } from '../shared/services/me';
import { useChangeProfile } from '../features/profile/services/profile';
import { ChangedElsewhere } from '../shared/services/refusals';
import { currentSession } from '../shared/services/request';
import { useLearningLinks } from '../shared/services/learningLinks';
import { useSignOut } from '../shared/services/session';
import { rememberThePause, useShownRefusal } from '../shared/services/shownRefusal';
import { useToasts } from '../shared/services/toasts';
import { anAnswerHeldBack } from '../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../shared/testing/log';
import { anotherTab, aTurnForTheMessages } from '../shared/testing/otherTab';
import { newRequests, withRequests } from '../shared/testing/render';
import {
  LEARNING_LINKS_PATH,
  ME_PATH,
  nobodySignedIn,
  problem,
  server,
  learner,
  signedInAs,
  teacher,
} from '../shared/testing/server';
import { AppLayout } from './AppLayout';

it('tells that the page is loading while a user is taken from the sign-in page to the home page', async () => {
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  let showTheHomePage = () => {};
  const codeOfTheHomePage = new Promise<void>((resolve) => {
    showTheHomePage = resolve;
  });
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          { path: 'sign-in', handle: { guest: true }, Component: () => <h1>Sign in</h1> },
          {
            path: 'lessons',
            lazy: async () => {
              await codeOfTheHomePage;
              return { Component: () => <h1>Lessons</h1> };
            },
          },
        ],
      },
    ],
    { initialEntries: ['/sign-in'] },
  );

  render(withRequests(<RouterProvider router={router} />, requests));

  expect(within(screen.getByRole('main')).getByRole('status')).toHaveTextContent('Loading…');
  expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
  showTheHomePage();
  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
});

function SignOutButton() {
  const signOut = useSignOut();
  return (
    <button type="button" onClick={() => signOut.mutate()}>
      Sign out
    </button>
  );
}

function openTheLessonsOf(requests = newRequests()) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          { path: 'sign-in', handle: { guest: true }, Component: () => <h1>Sign in</h1> },
          {
            path: 'lessons',
            Component: () => (
              <>
                <h1>Lessons</h1>
                <SignOutButton />
              </>
            ),
          },
        ],
      },
    ],
    { initialEntries: ['/lessons?week=2'] },
  );
  render(withRequests(<RouterProvider router={router} />, requests));
  return router;
}

it('signs out and opens the sign-in page itself, with no address to return to and no message', async () => {
  let ended = 0;
  server.use(
    signedInAs(teacher),
    http.delete('/api/v1/sessions/current', () => {
      ended += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  const requests = newRequests();
  const router = openTheLessonsOf(requests);
  await screen.findByRole('heading', { level: 1, name: 'Lessons' });
  requests.setQueryData(['lessons'], ['a lesson of the teacher']);
  requests.setQueryData(['languages'], [{ code: 'en', name: 'English' }]);

  await user.click(screen.getByRole('button', { name: 'Sign out' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(ended).toBe(1);
  expect(`${router.state.location.pathname}${router.state.location.search}`).toBe('/sign-in');
  // The step Back does not bring the page of the user who left.
  expect(router.state.historyAction).toBe('REPLACE');
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(requests.getQueryData(['lessons'])).toBeUndefined();
  expect(requests.getQueryData(['languages'])).toEqual([{ code: 'en', name: 'English' }]);
  expect(useToasts.getState().toasts).toEqual([]);
});

it('says why "who am I" failed only in place of the page and asks again with Try again, without reloading the page', async () => {
  silenceTheErrorLog();
  let answers = 0;
  server.use(
    http.get(ME_PATH, () => {
      answers += 1;
      return answers === 1
        ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
        : HttpResponse.json(teacher);
    }),
  );
  const user = userEvent.setup();
  openTheLessonsOf();
  const heading = await screen.findByRole('heading', {
    level: 1,
    name: 'This page failed to open',
  });
  expect(heading.closest('[role="alert"]')).toHaveTextContent(
    'It did not work. Try again in a minute.',
  );
  expect(useToasts.getState().toasts).toEqual([]);

  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(await screen.findByRole('heading', { level: 1, name: 'Lessons' })).toBeVisible();
  expect(answers).toBe(2);
  expect(screen.queryByText('It did not work. Try again in a minute.')).not.toBeInTheDocument();
});

it('shows the menu of a guest and the choice of the language on a page of a guest', async () => {
  server.use(
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    ),
  );
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [{ path: 'sign-in', handle: { guest: true }, Component: () => <h1>Sign in</h1> }],
      },
    ],
    { initialEntries: ['/sign-in'] },
  );

  render(withRequests(<RouterProvider router={router} />));

  expect(await screen.findByRole('navigation', { name: 'Account' })).toBeInTheDocument();
  expect(await screen.findByRole('button', { name: 'Русский' })).toBeVisible();
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
});

function openAPageForEveryone(address = '/password-reset') {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          {
            path: 'password-reset',
            handle: { forEveryone: true, ownSignIn: true },
            Component: () => <h1>New password</h1>,
          },
          {
            path: 'email-confirmation',
            handle: { forEveryone: true, ownSignIn: true },
            Component: () => <PageHeading>E-mail confirmation</PageHeading>,
          },
          {
            path: 'forgot-password',
            handle: { forEveryone: true },
            Component: () => <PageHeading>Forgot password</PageHeading>,
          },
          { path: 'lessons', Component: () => <PageHeading>Lessons</PageHeading> },
        ],
      },
    ],
    { initialEntries: [address] },
  );
  render(withRequests(<RouterProvider router={router} />));
  return router;
}

it('shows a page for everyone to a guest as a page of a guest', async () => {
  server.use(nobodySignedIn);
  const router = openAPageForEveryone();

  expect(await screen.findByRole('heading', { level: 1, name: 'New password' })).toBeVisible();
  const menu = screen.getByRole('navigation', { name: 'Account' });
  // Only the two items of the menu: the page offers the sign-in itself where it is needed.
  expect(within(menu).getAllByRole('link')).toHaveLength(2);
  expect(screen.queryByRole('navigation', { name: 'Sections' })).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/password-reset');
});

it('offers a guest the button to the sign-in on a page for everyone that does not offer it itself', async () => {
  server.use(nobodySignedIn);
  openAPageForEveryone('/forgot-password');

  expect(await screen.findByRole('heading', { level: 1, name: 'Forgot password' })).toBeVisible();
  const menu = screen.getByRole('navigation', { name: 'Account' });
  expect(within(menu).getAllByRole('link', { name: 'Sign in' })).toHaveLength(2);
});

it('shows a page for everyone to a signed-in user with the menu of the sections', async () => {
  server.use(signedInAs(teacher));
  const router = openAPageForEveryone();

  expect(await screen.findByRole('heading', { level: 1, name: 'New password' })).toBeVisible();
  expect(screen.getByRole('navigation', { name: 'Sections' })).toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Account' })).not.toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/password-reset');
});

it('asks a user whose address is not confirmed to confirm it, under the heading of the page', async () => {
  server.use(
    signedInAs({ ...teacher, emailConfirmed: false }),
    http.post('/api/v1/email-confirmation-letters', () => new HttpResponse(null, { status: 204 })),
  );
  const user = userEvent.setup();
  openAPageForEveryone('/lessons');
  const heading = await screen.findByRole('heading', { level: 1, name: 'Lessons' });

  const line = screen.getByText('Confirm your e-mail');

  expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Send again' }));
  expect(await screen.findByText('Letter sent.')).toBeVisible();
});

it.each([
  ['a user whose address is confirmed', teacher, '/lessons', 'Lessons'],
  [
    'the page of the confirmation itself',
    { ...teacher, emailConfirmed: false },
    '/email-confirmation',
    'E-mail confirmation',
  ],
  [
    'the page of the confirmation written with a slash at the end',
    { ...teacher, emailConfirmed: false },
    '/email-confirmation/',
    'E-mail confirmation',
  ],
])('asks nothing about the address of %s', async (_who, signedIn, address, name) => {
  server.use(signedInAs(signedIn));
  openAPageForEveryone(address);

  expect(await screen.findByRole('heading', { level: 1, name })).toBeVisible();
  expect(screen.queryByText('Confirm your e-mail')).not.toBeInTheDocument();
});

it('asks a user who has turned 18 about the statistics on any page of the frame', async () => {
  server.use(signedInAs({ ...teacher, statisticsConsentQuestionPending: true }));
  openAPageForEveryone('/lessons');

  const dialog = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });

  expect(dialog).toHaveAttribute('open');
});

it('asks the next user about the statistics anew, with the switch off', async () => {
  const tab = anotherTab();
  server.use(signedInAs({ ...teacher, statisticsConsentQuestionPending: true }));
  const user = userEvent.setup();
  const requests = newRequests();
  openTheNameFormOf(requests);
  const question = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  await user.click(within(question).getByRole('switch', { name: 'Statistics' }));
  expect(within(question).getByRole('switch', { name: 'Statistics' })).toBeChecked();
  server.use(
    signedInAs({
      ...teacher,
      email: 'bob@example.com',
      statisticsConsentQuestionPending: true,
    }),
  );

  tab.signsInOrOut();

  await waitFor(() =>
    expect(requests.getQueryData<MeResponse>(['me'])?.email).toBe('bob@example.com'),
  );
  const anew = await screen.findByRole('dialog', { name: 'Count how you use ILP?' });
  expect(within(anew).getByRole('switch', { name: 'Statistics' })).not.toBeChecked();
  tab.close();
});

it('has no question about the statistics for a user the server does not ask', async () => {
  server.use(signedInAs(teacher));
  openAPageForEveryone('/lessons');

  await screen.findByRole('heading', { level: 1, name: 'Lessons' });

  expect(screen.queryByRole('dialog', { hidden: true })).not.toBeInTheDocument();
});

// A form of the name: it starts with the name of the user who is signed in and keeps what is typed into it.
function NameForm() {
  const me = useMe();
  return (
    <>
      <h1>Name</h1>
      <input aria-label="Name" defaultValue={me.data?.displayName ?? undefined} />
    </>
  );
}

function openTheNameFormOf(requests = newRequests()) {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          { path: 'sign-in', handle: { guest: true }, Component: () => <h1>Sign in</h1> },
          { path: 'profile/name', Component: NameForm },
        ],
      },
    ],
    { initialEntries: ['/profile/name'] },
  );
  render(withRequests(<RouterProvider router={router} />, requests));
  return router;
}

it('opens the page anew for the user who has signed in in another tab, without what was typed for the earlier one', async () => {
  const tab = anotherTab();
  server.use(signedInAs(teacher));
  const user = userEvent.setup();
  const requests = newRequests();
  openTheNameFormOf(requests);
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await user.clear(field);
  await user.type(field, 'A name typed for the teacher');
  requests.setQueryData(['groups'], ['a group of the teacher']);
  server.use(signedInAs({ ...learner, displayName: 'Bob Learner' }));

  tab.signsInOrOut();

  expect(await screen.findByDisplayValue('Bob Learner')).toBeVisible();
  expect(screen.queryByDisplayValue('A name typed for the teacher')).not.toBeInTheDocument();
  expect(requests.getQueryData(['groups'])).toBeUndefined();
  expect(useToasts.getState().toasts).toEqual([]);
  tab.close();
});

it('shows the address corrected in another tab and keeps the form open here as it was', async () => {
  const tab = anotherTab();
  server.use(signedInAs({ ...teacher, emailConfirmed: false }));
  const user = userEvent.setup();
  const requests = newRequests();
  openTheNameFormOf(requests);
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await user.clear(field);
  await user.type(field, 'A name typed meanwhile');
  requests.setQueryData(['groups'], ['a group of the teacher']);
  server.use(signedInAs({ ...teacher, emailConfirmed: false, email: 'teacher.new@example.com' }));

  tab.correctsTheAddress({ address: 'teacher.new@example.com', state: 'accepted' });

  await waitFor(() =>
    expect(requests.getQueryData<MeResponse>(['me'])?.email).toBe('teacher.new@example.com'),
  );
  expect(screen.getByDisplayValue('A name typed meanwhile')).toBeVisible();
  expect(requests.getQueryData(['groups'])).toEqual(['a group of the teacher']);
  tab.close();
});

it.each([
  ['sent', true],
  ['failed', false],
] as const)('knows the user by the address %s in another tab: %s', async (state, same) => {
  const tab = anotherTab();
  let questions = 0;
  server.use(
    http.get(ME_PATH, () => {
      questions += 1;
      return HttpResponse.json({ ...teacher, emailConfirmed: false });
    }),
  );
  const requests = newRequests();
  openTheNameFormOf(requests);
  await screen.findByRole('textbox', { name: 'Name' });
  const session = currentSession();
  const address = 'teacher.new@example.com';
  tab.correctsTheAddress({ address, state: 'sent' });
  tab.correctsTheAddress({ address, state });
  await aTurnForTheMessages();
  // Only an accepted correction changes what is shown: nothing is asked anew before it.
  const askedByThen = questions;
  server.use(signedInAs({ ...teacher, emailConfirmed: false, email: address }));

  await act(() => askWhoAmIAnew(requests));

  expect(askedByThen).toBe(1);
  expect(currentSession() === session).toBe(same);
  tab.close();
});

it('opens the sign-in page with the address to return to when the user has signed out in another tab', async () => {
  const tab = anotherTab();
  server.use(signedInAs(teacher));
  const requests = newRequests();
  const router = openTheNameFormOf(requests);
  await screen.findByRole('textbox', { name: 'Name' });
  server.use(nobodySignedIn);

  tab.signsInOrOut();

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(`${router.state.location.pathname}${router.state.location.search}`).toBe(
    '/sign-in?from=%2Fprofile%2Fname',
  );
  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.unauthenticated' } },
  ]);
  tab.close();
});

it('stops hearing the other tabs when the frame is gone', async () => {
  const tab = anotherTab();
  let asked = 0;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(teacher);
    }),
  );
  const { unmount } = render(
    withRequests(
      <RouterProvider
        router={createMemoryRouter([{ path: '/', Component: AppLayout }], {
          initialEntries: ['/'],
        })}
      />,
    ),
  );
  await vi.waitFor(() => expect(asked).toBe(1));
  unmount();

  tab.signsInOrOut();
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(asked).toBe(1);
  tab.close();
});

it('shows the result of a used link again after Try again, when "who am I" failed after the confirmation', async () => {
  silenceTheErrorLog();
  // As the review found: after the confirmation "who am I" fails until the server is back.
  let asked = 0;
  let serverBack = false;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return asked > 1 && !serverBack
        ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
        : HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
    http.post('/api/v1/email-confirmations', () => new HttpResponse(null, { status: 204 })),
  );
  // The result of a link is kept for the entry of the history of the browser it was opened in.
  window.history.replaceState(null, '', '/email-confirmation#a-value-from-the-letter');
  takeTheLinksOfTheLetters(LETTER_PAGES);
  const router = createBrowserRouter([
    {
      path: '/',
      Component: AppLayout,
      children: [
        {
          path: 'email-confirmation',
          handle: { forEveryone: true },
          Component: EmailConfirmationPage,
        },
      ],
    },
  ]);
  render(withRequests(<RouterProvider router={router} />));
  const user = userEvent.setup();

  const tryAgain = await screen.findByRole('button', { name: 'Try again' });
  serverBack = true;
  await user.click(tryAgain);

  expect(await screen.findByText('Your e-mail is confirmed.')).toBeVisible();
  expect(screen.queryByText('Open the link from the letter again.')).not.toBeInTheDocument();
  expect(screen.getAllByRole('alert').length).toBeLessThanOrEqual(1);
  router.dispose();
});

it('sends one letter for two presses of Send again and opens the button at the answer', async () => {
  const answer = anAnswerHeldBack();
  let sent = 0;
  server.use(
    signedInAs({ ...teacher, emailConfirmed: false }),
    http.post('/api/v1/email-confirmation-letters', async () => {
      sent += 1;
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  openAPageForEveryone('/lessons');
  const button = await screen.findByRole('button', { name: 'Send again' });

  await user.click(button);
  await waitFor(() => expect(sent).toBe(1));
  await user.click(button);
  expect(button).toBeDisabled();
  answer.letItGo();

  expect(await screen.findByText('Letter sent.')).toBeVisible();
  await waitFor(() => expect(button).toBeEnabled());
  expect(sent).toBe(1);
});

it('leads to the sign-in page after a sign-out also when Back is pressed while that page is loading', async () => {
  let showTheSignIn = () => {};
  const codeOfTheSignIn = new Promise<void>((resolve) => {
    showTheSignIn = resolve;
  });
  server.use(
    signedInAs(teacher),
    http.delete('/api/v1/sessions/current', () => new HttpResponse(null, { status: 204 })),
  );
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: AppLayout,
        children: [
          {
            path: 'sign-in',
            handle: { guest: true },
            lazy: async () => {
              await codeOfTheSignIn;
              return { Component: () => <h1>Sign in</h1> };
            },
          },
          { path: 'lessons', Component: () => <h1>Lessons</h1> },
          { path: 'profile', Component: SignOutButton },
        ],
      },
    ],
    { initialEntries: ['/lessons', '/profile'], initialIndex: 1 },
  );
  render(withRequests(<RouterProvider router={router} />));
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Sign out' }));
  await waitFor(() => expect(router.state.navigation.location?.pathname).toBe('/sign-in'));

  await act(() => router.navigate(-1));
  await waitFor(() => expect(router.state.location.pathname).toBe('/lessons'));
  showTheSignIn();

  expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeVisible();
  expect(`${router.state.location.pathname}${router.state.location.search}`).toBe('/sign-in');
});

it('takes the pause of the sign-in away after a new password in another tab, not after another change', async () => {
  const tab = anotherTab();
  rememberThePause('sign-in', { code: 'auth.too-many-attempts', waitSeconds: 60 });
  const { result } = renderHook(() => useShownRefusal('sign-in'));
  server.use(signedInAs(teacher));
  const requests = newRequests();
  openTheNameFormOf(requests);
  await screen.findByRole('textbox', { name: 'Name' });
  server.use(signedInAs({ ...teacher, displayName: 'Nina' }));

  tab.changesTheProfile();
  await waitFor(() => expect(requests.getQueryData<MeResponse>(['me'])?.displayName).toBe('Nina'));
  expect(result.current.waiting).toBe(true);

  tab.setsANewPassword();
  await waitFor(() => expect(result.current.waiting).toBe(false));
  tab.close();
});

it('reads the groups anew after a group was left in another tab, and not after another change', async () => {
  const tab = anotherTab();
  let asked = 0;
  let askedWho = 0;
  server.use(
    http.get(ME_PATH, () => {
      askedWho += 1;
      return HttpResponse.json(learner);
    }),
    http.get(LEARNING_LINKS_PATH, () => {
      asked += 1;
      return HttpResponse.json([]);
    }),
  );
  const requests = newRequests();
  openTheNameFormOf(requests);
  await screen.findByRole('textbox', { name: 'Name' });
  const links = renderHook(() => useLearningLinks(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  await waitFor(() => expect(links.result.current.data).toEqual([]));

  tab.changesTheProfile();
  await act(aTurnForTheMessages);
  expect(asked).toBe(1);
  expect(askedWho).toBe(2);

  tab.leavesAGroup();
  await waitFor(() => expect(asked).toBe(2));
  await act(aTurnForTheMessages);
  expect(askedWho).toBe(2);
  tab.close();
});

it('takes the pause of a new letter away once the address is corrected in another tab, not while it is sent', async () => {
  const tab = anotherTab();
  const address = 'teacher.new@example.com';
  rememberThePause('confirmation-letter', { code: 'auth.too-many-attempts', waitSeconds: 60 });
  const { result } = renderHook(() => useShownRefusal('confirmation-letter'));
  server.use(signedInAs({ ...teacher, emailConfirmed: false }));
  openTheNameFormOf(newRequests());
  await screen.findByRole('textbox', { name: 'Name' });

  tab.correctsTheAddress({ address, state: 'sent' });
  await act(aTurnForTheMessages);
  expect(result.current.waiting).toBe(true);

  tab.correctsTheAddress({ address, state: 'accepted' });
  await waitFor(() => expect(result.current.waiting).toBe(false));
  tab.close();
});

it('shows the own data changed in another tab and keeps the form open here as it was', async () => {
  const tab = anotherTab();
  server.use(signedInAs({ ...teacher, emailConfirmed: false }));
  const user = userEvent.setup();
  const requests = newRequests();
  openTheNameFormOf(requests);
  const field = await screen.findByRole('textbox', { name: 'Name' });
  await user.clear(field);
  await user.type(field, 'A name typed meanwhile');
  server.use(signedInAs(teacher));

  tab.changesTheProfile();

  await waitFor(() => expect(requests.getQueryData<MeResponse>(['me'])?.emailConfirmed).toBe(true));
  expect(screen.getByDisplayValue('A name typed meanwhile')).toBeVisible();
  tab.close();
});

it.each([
  ['with an address not confirmed asks', false, 1],
  ['with a confirmed address does not ask', true, 0],
] as const)('a return to the tab %s who the user is now', async (_, emailConfirmed, times) => {
  let asked = 0;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json({ ...teacher, emailConfirmed });
    }),
  );
  const visibility = vi.spyOn(document, 'visibilityState', 'get');
  openTheNameFormOf(newRequests());
  await screen.findByRole('textbox', { name: 'Name' });
  const before = asked;

  visibility.mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
  await aTurnForTheMessages();
  const whileAway = asked;
  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  await act(() => aTurnForTheMessages());

  expect(whileAway).toBe(before);
  await waitFor(() => expect(asked).toBe(before + times));
  visibility.mockRestore();
});

it('hears which action another tab has done: the same one still waiting here is not sent over it', async () => {
  const tab = anotherTab();
  server.use(signedInAs(teacher));
  const requests = newRequests();
  openTheNameFormOf(requests);
  await screen.findByRole('textbox', { name: 'Name' });
  const { result } = renderHook(() => useChangeProfile('name'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  act(() => {
    onlineManager.setOnline(false);
    result.current.mutate({ displayName: 'A name' });
  });
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  tab.saves('name');
  await aTurnForTheMessages();
  act(() => onlineManager.setOnline(true));

  await waitFor(() => expect(result.current.error).toBeInstanceOf(ChangedElsewhere));
  tab.close();
});
