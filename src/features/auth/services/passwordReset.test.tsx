import { act, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { server, teacher } from '../../../shared/testing/server';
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

it('sets the new password and forgets the user without a message: the server has ended the session', async () => {
  const sent = sending('/api/v1/password-resets');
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
