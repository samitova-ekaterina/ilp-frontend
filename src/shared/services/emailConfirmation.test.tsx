import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { silenceTheErrorLog } from '../testing/log';
import { newRequests, withRequests } from '../testing/render';
import { learner, ME_PATH, problem, server } from '../testing/server';
import { useConfirmEmail, useSendConfirmationLetter } from './emailConfirmation';
import { useToasts } from './toasts';

const CONFIRMATIONS_PATH = '/api/v1/email-confirmations';
const LETTERS_PATH = '/api/v1/email-confirmation-letters';

it('sends the value of the link as JSON and asks "who am I" anew after the confirmation', async () => {
  let sent: { type: string | null; body: unknown } | null = null;
  let asked = 0;
  server.use(
    http.post(CONFIRMATIONS_PATH, async ({ request }) => {
      sent = { type: request.headers.get('Content-Type'), body: await request.json() };
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json({ ...learner, emailConfirmed: true });
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useConfirmEmail(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync('a-value'));

  expect(sent).toEqual({ type: 'application/json', body: { value: 'a-value' } });
  expect(asked).toBe(1);
  expect(requests.getQueryData(['me'])).toEqual({ ...learner, emailConfirmed: true });
});

it('marks the confirmation as shown by its page, so the common handler does not tell its refusal', async () => {
  silenceTheErrorLog();
  server.use(
    http.post(CONFIRMATIONS_PATH, () =>
      HttpResponse.json(problem(409, 'auth.link-used'), { status: 409 }),
    ),
  );
  const requests = newRequests();
  const { result } = renderHook(() => useConfirmEmail(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync('a-value').catch(() => undefined));

  expect(requests.getMutationCache().getAll()[0]?.meta).toEqual({ refusalShownByForm: true });
});

it('says after a new letter that it was sent', async () => {
  server.use(http.post(LETTERS_PATH, () => new HttpResponse(null, { status: 204 })));
  const { result } = renderHook(() => useSendConfirmationLetter(), {
    wrapper: ({ children }) => withRequests(children),
  });

  await act(() => result.current.mutateAsync());

  await waitFor(() =>
    expect(useToasts.getState().toasts).toMatchObject([{ kind: 'done', text: 'Letter sent.' }]),
  );
});

it('asks "who am I" anew when the address was confirmed in the meantime, so the line goes', async () => {
  silenceTheErrorLog();
  let asked = 0;
  server.use(
    http.post(LETTERS_PATH, () =>
      HttpResponse.json(problem(409, 'user.email-already-confirmed'), { status: 409 }),
    ),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json({ ...learner, emailConfirmed: true });
    }),
  );
  const requests = newRequests();
  const { result } = renderHook(() => useSendConfirmationLetter(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  requests.setQueryData(['me'], learner);
  requests.setQueryData(['lessons'], ['a lesson']);

  await act(() => result.current.mutateAsync().catch(() => undefined));

  await waitFor(() =>
    expect(requests.getQueryData(['me'])).toEqual({ ...learner, emailConfirmed: true }),
  );
  expect(asked).toBe(1);
  expect(requests.getQueryState(['lessons'])?.isInvalidated).toBe(false);
});

it('leaves "who am I" as it is after another refusal of a new letter', async () => {
  silenceTheErrorLog();
  server.use(
    http.post(LETTERS_PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), { status: 429 }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useSendConfirmationLetter(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync().catch(() => undefined));

  expect(requests.getQueryState(['me'])?.isInvalidated).toBe(false);
  expect(useToasts.getState().toasts).toEqual([]);
});

it('keeps the result of a used link under its own name for as long as the user stays', async () => {
  server.use(
    http.post(CONFIRMATIONS_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, () => HttpResponse.json({ ...learner, emailConfirmed: true })),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useConfirmEmail(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync('a-value'));

  const kept = requests.getQueryCache().find({ queryKey: ['email-confirmation', 'done'] });
  expect(kept?.state.data).toBe(true);
  expect(kept?.gcTime).toBe(Infinity);
});
