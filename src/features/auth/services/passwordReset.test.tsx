import { act, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { newRequests, withRequests } from '../../../shared/testing/render';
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
import { useResetPassword, useSendPasswordResetLetter } from './passwordReset';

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
  expect(requests.getMutationCache().getAll()[0]?.meta).toEqual({ refusalShownByForm: true });
});

it('sets the new password and forgets the user without a message when the server has ended the session', async () => {
  const sent = sending('/api/v1/password-resets');
  server.use(nobodySignedIn);
  const requests = newRequests();
  requests.setQueryData(['me'], teacher);
  requests.setQueryData(['lessons'], ['a lesson']);
  const { result } = renderHook(() => useResetPassword(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync({ value: 'a-value', password: 'a new password!!' }));

  expect(sent).toEqual([
    { type: 'application/json', body: { value: 'a-value', password: 'a new password!!' } },
  ]);
  expect(requests.getQueryData(['me'])).toBeNull();
  expect(requests.getQueryData(['lessons'])).toBeUndefined();
  expect(useToasts.getState().toasts).toEqual([]);
  expect(requests.getMutationCache().getAll()[0]?.meta).toEqual({ refusalShownByForm: true });
});

it('keeps a user signed in whom the server still knows: the link was of another account', async () => {
  sending('/api/v1/password-resets');
  server.use(signedInAs(learner));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  requests.setQueryData(['lessons'], ['a lesson']);
  const { result } = renderHook(() => useResetPassword(), {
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
  const { result } = renderHook(() => useResetPassword(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  const still = await act(() =>
    result.current.mutateAsync({ value: 'a-value', password: 'a new password!!' }),
  );

  expect(still).toBeUndefined();
  expect(requests.getQueryData(['me'])).toEqual(learner);
  expect(useToasts.getState().toasts).toEqual([]);
});
