import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { expect, it } from 'vitest';
import { useSignOut } from '../shared/services/session';
import { useToasts } from '../shared/services/toasts';
import { silenceTheErrorLog } from '../shared/testing/log';
import { newRequests, withRequests } from '../shared/testing/render';
import { ME_PATH, problem, server, signedInAs, teacher } from '../shared/testing/server';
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
