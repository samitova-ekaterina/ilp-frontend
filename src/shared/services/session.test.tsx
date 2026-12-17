import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, problem, server, signedInAs, teacher } from '../testing/server';
import { useToasts } from './toasts';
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
