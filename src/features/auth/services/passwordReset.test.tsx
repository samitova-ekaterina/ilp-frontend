import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { askWhetherStillSignedIn, showTheChange } from '../../../shared/services/me';
import { NEW_PASSWORD } from '../../../shared/services/otherTabs';
import { rememberThePause, useShownRefusal } from '../../../shared/services/shownRefusal';
import { shownMessages } from '../../../shared/testing/messages';
import { anotherTab } from '../../../shared/testing/otherTab';
import { hearOfEveryLeaving } from '../../../shared/services/owner';
import { useToasts } from '../../../shared/services/toasts';
import {
  askOnce,
  endTheLink,
  numberOf,
  ofTheLink,
  useResultOfTheLink,
} from '../../../shared/services/actions';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { sentForTheNextUser } from '../../../shared/testing/waitingAction';
import { startAnotherSession } from '../../../shared/services/request';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import {
  learner,
  ME_PATH,
  nobodySignedIn,
  problem,
  server,
  signedInAs,
  teacher,
} from '../../../shared/testing/server';
import {
  useResetPassword,
  useSendPasswordResetLetter,
  useSignInAfterTheCheck,
} from './passwordReset';

function sending(path: string) {
  const sent: { type: string | null; body: unknown }[] = [];
  server.use(
    http.post(path, async ({ request }) => {
      sent.push({ type: request.headers.get('Content-Type'), body: await request.json() });
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return sent;
}

it('asks for a letter with the address as JSON and marks the refusals as shown by its form', async () => {
  const sent = sending('/api/v1/password-reset-letters');
  const requests = newRequests();
  const { result } = renderHook(() => useSendPasswordResetLetter(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync({ email: 'anna@example.com' }));

  expect(sent).toEqual([{ type: 'application/json', body: { email: 'anna@example.com' } }]);
  expect(requests.getMutationCache().getAll()[0]?.meta).toEqual({
    refusalShownByForm: true,
    nameOfTheForm: 'auth:forgotPassword.title',
  });
});

it('sets the new password and forgets the user without a message when the server has ended the session', async () => {
  const sent = sending('/api/v1/password-resets');
  server.use(nobodySignedIn);
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  requests.setQueryData(['lessons'], ['a lesson']);
  const { result } = renderHook(() => useResetPassword('the-link'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync({ value: 'a-value', password: 'a new password!!' }));

  expect(sent).toEqual([
    { type: 'application/json', body: { value: 'a-value', password: 'a new password!!' } },
  ]);
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(requests.getQueryData(['lessons'])).toBeUndefined();
  expect(useToasts.getState().toasts).toEqual([]);
  expect(requests.getMutationCache().getAll()[0]?.meta).toEqual({
    refusalShownByForm: true,
    nameOfTheForm: 'auth:resetPassword.title',
    refusalKeptByThePage: true,
  });
});

it('keeps a user signed in whom the server still knows: the link was of another account', async () => {
  sending('/api/v1/password-resets');
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  requests.setQueryData(['lessons'], ['a lesson']);
  const { result } = renderHook(() => useResetPassword('the-link'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  const still = await act(() =>
    result.current.mutateAsync({ value: 'a-value', password: 'a new password!!' }),
  );

  expect(still).toEqual(learner);
  expect(requests.getQueryData(['me'])).toEqual(learner);
  expect(requests.getQueryData(['lessons'])).toEqual(['a lesson']);
});

it('keeps the password changed and the user as known when the question after it fails', async () => {
  silenceTheErrorLog();
  sending('/api/v1/password-resets');
  server.use(
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useResetPassword('the-link'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  const still = await act(() =>
    result.current.mutateAsync({ value: 'a-value', password: 'a new password!!' }),
  );

  expect(still).toBeUndefined();
  expect(requests.getQueryData(['me'])).toEqual(learner);
  expect(useToasts.getState().toasts).toEqual([]);
});

// The server holds its answer until the test lets it go, so the user can change in the meantime.
function heldBack(path: string) {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.post(path, async () => {
      asked = true;
      await untilLetGo;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { letItGo, asked: () => asked };
}

it.each([
  [
    'a letter',
    () => useSendPasswordResetLetter(),
    { email: 'anna@example.com' },
    '/api/v1/password-reset-letters',
  ],
  [
    'a new password',
    () => useResetPassword('the-link'),
    { value: 'v', password: 'a new long password' },
    '/api/v1/password-resets',
  ],
] as const)(
  'does not send %s for the next user when it waited for the network',
  async (_, useAction, variables, path) => {
    const sent = await sentForTheNextUser(useAction, variables, 'post', path);

    expect(sent).toBe(0);
  },
);

it('keeps the result of a new password when the user has changed while it was on its way', async () => {
  const held = heldBack('/api/v1/password-resets');
  server.use(signedInAs(teacher));
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  const { result } = renderHook(() => useResetPassword('the-link'), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const reset = result.current.mutateAsync({ value: 'v', password: 'a new long password' });
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await expect(reset).resolves.toEqual(teacher);
});

it.each([
  ['a user still signed in', signedInAs(learner), true],
  ['nobody signed in', nobodySignedIn, false],
  [
    'no answer',
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
    null,
  ],
] as const)(
  'keeps with the result of the link whether %s was the answer after the new password',
  async (_answer, handler, signedIn) => {
    silenceTheErrorLog();
    sending('/api/v1/password-resets');
    server.use(handler);
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const { result } = renderHook(
      () => ({
        reset: useResetPassword('the-link'),
        last: useResultOfTheLink('password-reset', 'the-link'),
      }),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );

    await act(() =>
      result.current.reset.mutateAsync({ value: 'a-value', password: 'a new password!!' }),
    );

    expect(result.current.last?.signedIn).toBe(signedIn);
  },
);

afterEach(() => window.history.replaceState(null, '', '/'));

describe('the way to the sign-in when the check after the new password has failed', () => {
  function theWay(requests = newRequests()) {
    requests.setQueryData(['me'], learner);
    window.history.replaceState({ usr: { letterLink: 'the-link' } }, '', '/password-reset');
    askOnce(ofTheLink('password-reset', 'the-link'));
    endTheLink(
      ofTheLink('password-reset', 'the-link'),
      numberOf(ofTheLink('password-reset', 'the-link')),
    );
    const router = createMemoryRouter(
      [
        {
          path: '/',
          Component: () => {
            const { checking, signIn } = useSignInAfterTheCheck('the-link');
            const result = useResultOfTheLink('password-reset', 'the-link');
            return (
              <>
                <button disabled={checking} onClick={() => void signIn()}>
                  Sign in
                </button>
                <output>{String(result?.signedIn)}</output>
              </>
            );
          },
        },
        { path: '/sign-in', Component: () => <h1>Sign in</h1> },
        { path: '/slow', lazy: () => new Promise<never>(() => {}) },
      ],
      { initialEntries: ['/'] },
    );
    render(withRequests(<RouterProvider router={router} />, requests));
    return { router, requests, user: userEvent.setup() };
  }

  it('is open once the check has named nobody, and the user shown is forgotten without a message', async () => {
    let asked = 0;
    server.use(
      http.get(ME_PATH, () => {
        asked += 1;
        return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    const { user, requests } = theWay();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(asked).toBe(1);
    expect(requests.getQueryData(['me'])).toBeNull();
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('is closed while the check is on its way, and stays on the page of a user still signed in', async () => {
    const held = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await held.held();
        return HttpResponse.json(learner);
      }),
    );
    const { user, router } = theWay();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    held.letItGo();

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('true'));
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(router.state.location.pathname).toBe('/');
  });

  it.each([
    ['another page', '/profile/name', null],
    ['another link', '/password-reset', { usr: { letterLink: 'the-next-link' } }],
  ])(
    'is not taken by a user who has gone on to %s, who is told that the session has ended',
    async (_, path, state) => {
      const held = anAnswerHeldBack();
      server.use(
        http.get(ME_PATH, async () => {
          await held.held();
          return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
        }),
      );
      const { user, router } = theWay();
      await user.click(screen.getByRole('button', { name: 'Sign in' }));
      window.history.replaceState(state, '', path);

      held.letItGo();

      await waitFor(() =>
        expect(useToasts.getState().toasts).toMatchObject([
          { refusal: { code: 'auth.unauthenticated' } },
        ]),
      );
      expect(router.state.location.pathname).toBe('/');
    },
  );

  it('is not taken by a user on the way to another page whose code is still loading', async () => {
    const held = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await held.held();
        return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    const { user, router } = theWay();
    const forget = hearOfEveryLeaving(router);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    act(() => void router.navigate('/slow'));

    held.letItGo();

    await waitFor(() =>
      expect(useToasts.getState().toasts).toMatchObject([
        { refusal: { code: 'auth.unauthenticated' } },
      ]),
    );
    expect(router.state.navigation.location?.pathname).toBe('/slow');
    act(() => void router.navigate('/'));
    forget();
  });

  it('is taken by a user who has given up the way to another page', async () => {
    const held = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await held.held();
        return HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    const { user, router } = theWay();
    const forget = hearOfEveryLeaving(router);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    act(() => void router.navigate('/slow'));
    act(() => void router.navigate('/'));

    held.letItGo();

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(useToasts.getState().toasts).toEqual([]);
    forget();
  });

  it('leaves the end of the session to be told when a later answer has named the user before the check failed', async () => {
    silenceTheErrorLog();
    const held = anAnswerHeldBack();
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked > 1) {
          return HttpResponse.json(learner);
        }
        await held.held();
        return HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const check = askWhetherStillSignedIn(requests);
    await waitFor(() => expect(held.asked()).toBe(1));
    await showTheChange(requests);
    held.letItGo();
    expect(await check).toEqual(learner);

    server.use(nobodySignedIn);
    await showTheChange(requests);

    expect(useToasts.getState().toasts).toMatchObject([
      { refusal: { code: 'auth.unauthenticated' } },
    ]);
  });

  it('leaves the later end of the session of the user it has named to be told', async () => {
    silenceTheErrorLog();
    let answer = () => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 });
    server.use(http.get(ME_PATH, () => answer()));
    sending('/api/v1/password-resets');
    const { user, requests } = theWay();
    await askWhetherStillSignedIn(requests);
    answer = () => HttpResponse.json(learner) as never;
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('true'));

    answer = () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    await act(() => showTheChange(requests));

    expect(useToasts.getState().toasts).toMatchObject([
      { refusal: { code: 'auth.unauthenticated' } },
    ]);
  });

  it('leaves the end of the session of the next user to be told after a failed check of the user before', async () => {
    silenceTheErrorLog();
    const held = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await held.held();
        return HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 });
      }),
    );
    const requests = newRequests();
    requests.setQueryData(['me'], learner);
    const check = askWhetherStillSignedIn(requests);
    await waitFor(() => expect(held.asked()).toBe(1));
    startAnotherSession();
    held.letItGo();
    expect(await check).toBeUndefined();

    server.use(nobodySignedIn);
    await showTheChange(requests);

    expect(useToasts.getState().toasts).toMatchObject([
      { refusal: { code: 'auth.unauthenticated' } },
    ]);
  });

  it('is open without a message about the end of the session when only the second try has named nobody', async () => {
    silenceTheErrorLog();
    let asked = 0;
    server.use(
      http.get(ME_PATH, () => {
        asked += 1;
        return asked === 1
          ? HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 })
          : HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
      }),
    );
    const { user } = theWay();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeVisible();
    expect(asked).toBe(2);
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('is not open after a second failure, which the frame shows', async () => {
    silenceTheErrorLog();
    server.use(
      http.get(ME_PATH, () =>
        HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
      ),
    );
    const { user, router, requests } = theWay();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(requests.getQueryState(['me'])?.status).toBe('error'));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByRole('status')).toHaveTextContent('null');
  });
});

it.each([
  ['the form was left', true],
  ['the form is open and says it itself', false],
])('tells that the letter is on its way when %s: %s', async (_, left) => {
  await i18n.loadNamespaces('auth');
  const held = anAnswerHeldBack();
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  server.use(
    http.post('/api/v1/password-reset-letters', async () => {
      await held.held();
      return new HttpResponse(null, { status: 202 });
    }),
  );
  const requests = newRequests();
  const { result, unmount } = renderHook(
    () => {
      useShownRefusal('password-reset-letter');
      return useSendPasswordResetLetter();
    },
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  act(() => result.current.mutate({ email: 'anna@example.com' }));
  await waitFor(() => expect(held.asked()).toBe(1));
  const [mutation] = requests.getMutationCache().getAll();
  if (left) {
    unmount();
  }

  held.letItGo();
  await waitFor(() => expect(mutation.state.status).toBe('success'));

  expect(shownMessages()).toEqual(left ? [i18n.t('auth:forgotPassword.sent')] : []);
});

it('lifts the pause of the sign-in after a new password, here and in the other tabs', async () => {
  const tab = anotherTab();
  sending('/api/v1/password-resets');
  server.use(nobodySignedIn);
  rememberThePause('sign-in', { code: 'auth.too-many-attempts', waitSeconds: 60 });
  const { result } = renderHook(
    () => ({ reset: useResetPassword('a-link-lifting'), signIn: useShownRefusal('sign-in') }),
    { wrapper: ({ children }) => withRequests(children) },
  );
  expect(result.current.signIn.waiting).toBe(true);

  await act(() =>
    result.current.reset.mutateAsync({ value: 'a-value', password: 'a new password!!' }),
  );

  expect(result.current.signIn.waiting).toBe(false);
  await waitFor(() => expect(tab.heard).toContain(NEW_PASSWORD));
  tab.close();
});
