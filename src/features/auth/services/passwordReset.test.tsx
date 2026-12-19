import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { useToasts } from '../../../shared/services/toasts';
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
    () => useResetPassword(),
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
  const { result } = renderHook(() => useResetPassword(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  const reset = result.current.mutateAsync({ value: 'v', password: 'a new long password' });
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await expect(reset).resolves.toEqual(teacher);
});
