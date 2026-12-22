import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { silenceTheErrorLog } from '../testing/log';
import { newRequests, withRequests } from '../testing/render';
import { sentForTheNextUser } from '../testing/waitingAction';
import { learner, ME_PATH, problem, server } from '../testing/server';
import { useConfirmEmail, useLetterAgain, useSendConfirmationLetter } from './emailConfirmation';
import { useLastAttempt } from './letterAttempts';
import { startAnotherSession } from './request';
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

it('keeps the result of a used link only in the entry of the history it was opened in', async () => {
  server.use(
    http.post(CONFIRMATIONS_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, () => HttpResponse.json({ ...learner, emailConfirmed: true })),
  );
  window.history.replaceState({ key: 'the-page-of-the-link' }, '');
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(
    () => ({
      confirm: useConfirmEmail(),
      here: useLastAttempt('email-confirmation', 'the-page-of-the-link'),
      elsewhere: useLastAttempt('email-confirmation', 'another-page'),
    }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await act(() => result.current.confirm.mutateAsync('a-value'));

  expect(result.current.here).toEqual({
    state: 'done',
    failure: null,
    signedIn: null,
    sameSession: true,
  });
  expect(result.current.elsewhere).toBeNull();
  expect(
    requests.getQueryCache().find({ queryKey: ['email-confirmation', 'done'] }),
  ).toBeUndefined();
});

it('keeps only the result of the last link when an earlier link is answered later', async () => {
  const first = heldBack(CONFIRMATIONS_PATH);
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  window.history.replaceState({ key: 'the-place-of-the-links' }, '');
  const requests = newRequests();
  const { result } = renderHook(
    () => ({
      first: useConfirmEmail(),
      second: useConfirmEmail(),
      last: useLastAttempt('email-confirmation', 'the-place-of-the-links'),
    }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const firstSent = result.current.first.mutateAsync('first').catch(() => undefined);
  await waitFor(() => expect(first.asked()).toBe(true));
  server.use(
    http.post(CONFIRMATIONS_PATH, () =>
      HttpResponse.json(problem(409, 'auth.link-expired'), { status: 409 }),
    ),
  );
  await act(() => result.current.second.mutateAsync('second').catch(() => undefined));

  first.letItGo();
  await firstSent;

  expect(result.current.last?.state).toBe('failed');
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
  ['a confirmation', () => useConfirmEmail(), 'a-value', CONFIRMATIONS_PATH],
  ['a new letter', () => useSendConfirmationLetter(), undefined, LETTERS_PATH],
] as const)(
  'does not send %s for the next user when it waited for the network',
  async (_, useAction, variables, path) => {
    const sent = await sentForTheNextUser(useAction, variables, 'post', path);

    expect(sent).toBe(0);
  },
);

it('keeps the result of a confirmed link when the user has changed while it was on its way', async () => {
  const held = heldBack(CONFIRMATIONS_PATH);
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  window.history.replaceState({ key: 'the-page-of-the-link' }, '');
  const requests = newRequests();
  const { result } = renderHook(
    () => ({
      confirm: useConfirmEmail(),
      last: useLastAttempt('email-confirmation', 'the-page-of-the-link'),
    }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const confirmed = result.current.confirm.mutateAsync('a-value');
  await waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await expect(confirmed).resolves.toBeUndefined();
  expect(result.current.last).toEqual({
    state: 'done',
    failure: null,
    signedIn: null,
    sameSession: false,
  });
});

it('asks for one letter when Send again is pressed twice before the page redraws, and for the next one after it', async () => {
  let sent = 0;
  server.use(
    http.post('/api/v1/email-confirmation-letters', () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const { result } = renderHook(() => useLetterAgain(), {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });

  act(() => {
    result.current.ask();
    result.current.ask();
  });
  await waitFor(() => expect(sent).toBe(1));
  await waitFor(() => expect(result.current.onItsWay).toBe(false));
  act(() => result.current.ask());
  await waitFor(() => expect(sent).toBe(2));

  expect(result.current.onItsWay).toBe(false);
});
