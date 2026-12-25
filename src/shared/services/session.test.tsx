import { silenceTheErrorLog } from '../testing/log';
import { QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, problem, server, signedInAs, teacher } from '../testing/server';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { aTurnForTheMessages, anotherTab } from '../testing/otherTab';
import { AnswerOfAnEarlierSession, request, startAnotherSession } from './request';
import { rememberTheAcceptedAction, useAcceptedAction } from './acceptedAction';
import { useChangesOfTheUser } from './me';
import { useCurrentRole } from './currentRole';
import { useToasts } from './toasts';
import { askOnce, isOnItsWay, useOnItsWay } from './actions';
import { arrivedAfterTheSignOut, useSignIn, useSignOut, useSigningOut } from './session';

const CURRENT_SESSION_PATH = '/api/v1/sessions/current';

it('keeps the user signed in when the server refuses the sign-out', async () => {
  server.use(
    signedInAs(teacher),
    http.delete(CURRENT_SESSION_PATH, () =>
      HttpResponse.json(problem(500, 'common.internal-error'), { status: 500 }),
    ),
  );
  const { result } = renderHook(() => useSignOut(), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children)}</MemoryRouter>,
  });

  await act(async () => {
    await result.current.mutateAsync().catch(() => undefined);
  });

  await waitFor(() => expect(result.current.isError).toBe(true));
});

it.each([
  [401, true],
  [403, false],
])('takes the answer %i to a sign-out for its end: %s', async (status, signedOut) => {
  silenceTheErrorLog();
  server.use(
    http.delete(CURRENT_SESSION_PATH, () =>
      HttpResponse.json(problem(status, 'auth.unauthenticated'), { status }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  const { result } = renderHook(() => useSignOut(), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children, requests)}</MemoryRouter>,
  });

  await act(() => result.current.mutateAsync().catch(() => undefined));

  expect(requests.getQueryData(['me'])).toEqual(signedOut ? null : teacher);
  act(() => arrivedAfterTheSignOut());
});

it('asks "who am I" anew after the sign-in, also when no page is waiting for it', async () => {
  let asked = 0;
  server.use(
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(teacher);
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() =>
    result.current.mutateAsync({ email: 'anna@example.com', password: 'a password' }),
  );

  expect(asked).toBe(1);
  await waitFor(() => expect(requests.getQueryData(['me'])).toEqual(teacher));
});

it('is on no way to the sign-in page when the application has just opened', async () => {
  vi.resetModules();
  const opened = await import('./session');

  const { result } = renderHook(() => opened.useSigningOut());

  expect(result.current).toBe(false);
});

it('is on the way to the sign-in page after the sign-out until the frame says it has arrived, with no message', async () => {
  server.use(
    signedInAs(teacher),
    http.delete(CURRENT_SESSION_PATH, () => new HttpResponse(null, { status: 204 })),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  const { result } = renderHook(() => ({ signOut: useSignOut(), leaving: useSigningOut() }), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children, requests)}</MemoryRouter>,
  });
  expect(result.current.leaving).toBe(false);

  await act(() => result.current.signOut.mutateAsync());

  expect(result.current.leaving).toBe(true);
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(useToasts.getState().toasts).toEqual([]);
  act(() => arrivedAfterTheSignOut());
  expect(result.current.leaving).toBe(false);
});

it('sends the e-mail and the password of a sign-in as JSON', async () => {
  let sent: { type: string | null; body: unknown } | null = null;
  server.use(
    http.post('/api/v1/sessions', async ({ request }) => {
      sent = { type: request.headers.get('Content-Type'), body: await request.json() };
      return new HttpResponse(null, { status: 201 });
    }),
    signedInAs(teacher),
  );
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children),
  });

  await act(() =>
    result.current.mutateAsync({ email: 'anna@example.com', password: 'a password' }),
  );

  expect(sent).toEqual({
    type: 'application/json',
    body: { email: 'anna@example.com', password: 'a password' },
  });
});

function signInHook(requests = newRequests()) {
  return renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
}

const FORM = { email: 'anna@example.com', password: 'a password' };

it('tells the other tabs of the browser after the sign-in', async () => {
  const tab = anotherTab();
  server.use(
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    signedInAs(teacher),
  );
  const { result } = signInHook();

  await act(() => result.current.mutateAsync(FORM));

  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it('tells the other tabs nothing when the sign-in is refused', async () => {
  const tab = anotherTab();
  server.use(
    http.post('/api/v1/sessions', () =>
      HttpResponse.json(problem(401, 'auth.invalid-credentials'), { status: 401 }),
    ),
  );
  const { result } = signInHook();

  await act(() => result.current.mutateAsync(FORM).catch(() => undefined));
  await aTurnForTheMessages();

  expect(tab.heard).toEqual([]);
  tab.close();
});

it('does not use an answer asked before the sign-in for the user who has signed in', async () => {
  let letItGo = () => {};
  const untilTheSignIn = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.get('/api/v1/things', async () => {
      asked = true;
      await untilTheSignIn;
      return HttpResponse.json(['a thing of the guest']);
    }),
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    signedInAs(teacher),
  );
  const earlier = request('/api/v1/things').catch((error: unknown) => error);
  await waitFor(() => expect(asked).toBe(true));
  const { result } = signInHook();

  await act(() => result.current.mutateAsync(FORM));
  letItGo();

  await expect(earlier).resolves.toBeInstanceOf(AnswerOfAnEarlierSession);
});

it('tells the other tabs of the browser after the sign-out', async () => {
  const tab = anotherTab();
  server.use(http.delete(CURRENT_SESSION_PATH, () => new HttpResponse(null, { status: 204 })));
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  const { result } = renderHook(() => useSignOut(), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children, requests)}</MemoryRouter>,
  });

  await act(() => result.current.mutateAsync());

  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it('tells the other tabs nothing when the sign-out is refused', async () => {
  const tab = anotherTab();
  server.use(
    http.delete(CURRENT_SESSION_PATH, () =>
      HttpResponse.json(problem(500, 'common.internal-error'), { status: 500 }),
    ),
  );
  const { result } = renderHook(() => useSignOut(), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children)}</MemoryRouter>,
  });

  await act(() => result.current.mutateAsync().catch(() => undefined));
  await aTurnForTheMessages();

  expect(tab.heard).toEqual([]);
  tab.close();
});

// The server holds the answer until the test lets it go, so another tab can sign in or out in the meantime.
function heldBack(method: 'post' | 'delete', path: string, status: number) {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http[method](path, async () => {
      asked = true;
      await untilLetGo;
      return new HttpResponse(null, { status });
    }),
  );
  return { letItGo, asked: () => asked };
}

it('takes the late answer to a sign-in after another tab has signed in, asks "who am I" anew and tells the other tabs', async () => {
  const tab = anotherTab();
  const held = heldBack('post', '/api/v1/sessions', 201);
  const anna = { ...teacher, email: 'anna@example.com' };
  server.use(signedInAs(anna));
  const requests = newRequests();
  requests.setQueryData(['me'], { ...teacher, email: 'bob@example.com' });
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const signedIn = result.current.mutateAsync(FORM);
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await expect(signedIn).resolves.toEqual(anna);
  expect(requests.getQueryData(['me'])).toEqual(anna);
  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it('takes the late answer to a sign-out after another tab has signed in, and tells the other tabs', async () => {
  const tab = anotherTab();
  const held = heldBack('delete', CURRENT_SESSION_PATH, 204);
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  const { result } = renderHook(() => useSignOut(), {
    wrapper: ({ children }) => <MemoryRouter>{withRequests(children, requests)}</MemoryRouter>,
  });
  const signedOut = result.current.mutateAsync();
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await signedOut;
  await waitFor(() => expect(requests.getQueryData(['me'])).toBeNull());
  await waitFor(() => expect(tab.heard).toEqual(['user-changed']));
  tab.close();
});

it.each([
  [
    'nobody, so the browser has not kept the session',
    () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    'sign-in',
  ],
  [
    'no answer, so the page asks again after Try again',
    () => HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    'sign-in',
  ],
  ['the user', () => HttpResponse.json(teacher), null],
] as const)(
  'remembers the accepted sign-in when "who am I" names %s',
  async (_, whoAmI, remembered) => {
    server.use(
      http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
      http.get(ME_PATH, () => whoAmI()),
    );
    const requests = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    requests.setQueryData(['me'], null);
    const { result } = renderHook(() => ({ signIn: useSignIn(), accepted: useAcceptedAction() }), {
      wrapper: ({ children }) => withRequests(children, requests),
    });

    await act(() => result.current.signIn.mutateAsync(FORM));

    expect(result.current.accepted).toBe(remembered);
  },
);

it('forgets an earlier accepted sign-in when the next one starts', async () => {
  server.use(
    http.post('/api/v1/sessions', () =>
      HttpResponse.json(problem(401, 'auth.invalid-credentials'), { status: 401 }),
    ),
  );
  rememberTheAcceptedAction('sign-in');
  const { result } = renderHook(() => ({ signIn: useSignIn(), accepted: useAcceptedAction() }), {
    wrapper: ({ children }) => withRequests(children),
  });

  await act(() => result.current.signIn.mutateAsync(FORM).catch(() => undefined));

  expect(result.current.accepted).toBeNull();
});

it('forgets what was received for the user shown meanwhile when a late sign-in ends, and opens the page anew', async () => {
  const held = heldBack('post', '/api/v1/sessions', 201);
  const anna = { ...teacher, email: 'anna@example.com' };
  server.use(signedInAs(anna));
  const requests = newRequests();
  requests.setQueryData(['me'], { ...teacher, email: 'bob@example.com' });
  requests.setQueryData(['learning-links'], ['a link of Bob']);
  const { result } = renderHook(() => ({ signIn: useSignIn(), changes: useChangesOfTheUser() }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const before = result.current.changes;
  const signedIn = result.current.signIn.mutateAsync(FORM);
  await waitFor(() => expect(held.asked()).toBe(true));

  held.letItGo();

  await expect(signedIn).resolves.toEqual(anna);
  expect(requests.getQueryData(['learning-links'])).toBeUndefined();
  expect(result.current.changes).toBeGreaterThan(before);
});

it('keeps what a guest has received when the sign-in of the guest ends', async () => {
  server.use(http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })));
  server.use(signedInAs(teacher));
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  requests.setQueryData(['countries'], ['a country']);
  const { result } = renderHook(() => ({ signIn: useSignIn(), changes: useChangesOfTheUser() }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const before = result.current.changes;

  await act(() => result.current.signIn.mutateAsync(FORM));

  expect(requests.getQueryData(['countries'])).toEqual(['a country']);
  expect(result.current.changes).toBe(before);
});

it('tells nothing of an ended session when a late sign-in finds that the browser has not kept it', async () => {
  const held = heldBack('post', '/api/v1/sessions', 201);
  server.use(
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], { ...teacher, email: 'bob@example.com' });
  const { result } = renderHook(() => ({ signIn: useSignIn(), accepted: useAcceptedAction() }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const signedIn = result.current.signIn.mutateAsync(FORM);
  await waitFor(() => expect(held.asked()).toBe(true));

  held.letItGo();

  await expect(signedIn).resolves.toBeNull();
  expect(useToasts.getState().toasts).toEqual([]);
  expect(result.current.accepted).toBe('sign-in');
});

it('lets the sign-out be asked again after the server refused it', async () => {
  server.use(
    signedInAs(teacher),
    http.delete(CURRENT_SESSION_PATH, () =>
      HttpResponse.json(problem(500, 'common.internal-error'), { status: 500 }),
    ),
  );
  const { result } = renderHook(
    () => ({ signOut: useSignOut(), onItsWay: useOnItsWay('sign-out') }),
    { wrapper: ({ children }) => <MemoryRouter>{withRequests(children)}</MemoryRouter> },
  );

  act(() => {
    askOnce('sign-out');
    result.current.signOut.mutate();
  });
  await waitFor(() => expect(result.current.signOut.isError).toBe(true));

  expect(result.current.onItsWay).toBe(false);
});

it.each([
  ['a guest', null],
  ['a user shown meanwhile', { ...teacher, email: 'bob@example.com' }],
])('keeps the sign-in on its way until "who am I" has answered, for %s', async (_, shown) => {
  const me = anAnswerHeldBack();
  server.use(
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, async () => {
      await me.held();
      return HttpResponse.json(teacher);
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], shown);
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  act(() => {
    askOnce('sign-in');
    result.current.mutate(FORM);
  });
  await waitFor(() => expect(me.asked()).toBe(1));

  expect(isOnItsWay('sign-in')).toBe(true);
  me.letItGo();
  await waitFor(() => expect(isOnItsWay('sign-in')).toBe(false));
});

it('takes away what a guest was refused once the guest has signed in', async () => {
  server.use(
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    signedInAs(teacher),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], null);
  useToasts.getState().show('errors.server', undefined, null, { action: 'registration' });
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync(FORM));

  expect(useToasts.getState().toasts).toEqual([]);
});

it('starts from the section the device keeps at the sign-in, not from the one another tab opens after it', async () => {
  const who = anAnswerHeldBack();
  server.use(
    http.post('/api/v1/sessions', () => new HttpResponse(null, { status: 201 })),
    http.get(ME_PATH, async () => {
      await who.held();
      return HttpResponse.json(teacher);
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  useCurrentRole.setState({ role: null, section: null });
  localStorage.setItem('ilp.role', 'learner');
  localStorage.setItem('ilp.section', '/profile');
  const { result } = renderHook(() => useSignIn(), {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });
  act(() => result.current.mutate({ email: 'a@example.com', password: 'a password' }));
  await waitFor(() => expect(who.asked()).toBe(1));

  localStorage.setItem('ilp.role', 'teacher');
  localStorage.setItem('ilp.section', '/lessons');
  who.letItGo();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(useCurrentRole.getState()).toMatchObject({ role: 'learner', section: '/profile' });
});
