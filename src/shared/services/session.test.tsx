import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, problem, server, signedInAs, teacher } from '../testing/server';
import { useSignIn, useSignOut } from './session';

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
