import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { silenceTheErrorLog } from '../testing/log';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { newRequests, withRequests } from '../testing/render';
import { afterWaiting, noteEveryActionDoneBut, sentForTheNextUser } from '../testing/waitingAction';
import { learner, ME_PATH, problem, server } from '../testing/server';
import { isActionTakenBack } from './actions';
import { askWhoAmIAnew } from './me';
import { noteAnActionDone } from './laterChoices';
import { useGiveStatisticsConsent } from './statisticsConsent';

const CONSENT_PATH = '/api/v1/users/me/statistics-consent';

it.each([true, false])('sends the choice %s as JSON and asks "who am I" anew', async (given) => {
  let sent: { type: string | null; body: unknown } | null = null;
  let asked = 0;
  server.use(
    http.put(CONSENT_PATH, async ({ request }) => {
      sent = { type: request.headers.get('Content-Type'), body: await request.json() };
      return new HttpResponse(null, { status: 204 });
    }),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json({ ...learner, statisticsConsent: given });
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], learner);
  const { result } = renderHook(() => useGiveStatisticsConsent(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync(given));

  expect(sent).toEqual({ type: 'application/json', body: { given } });
  expect(asked).toBe(1);
  expect(requests.getQueryData(['me'])).toEqual({ ...learner, statisticsConsent: given });
});

it('does not ask "who am I" when the server refuses the choice', async () => {
  silenceTheErrorLog();
  let asked = 0;
  server.use(
    http.put(CONSENT_PATH, () => new HttpResponse(null, { status: 500 })),
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(learner);
    }),
  );
  const { result } = renderHook(() => useGiveStatisticsConsent(), {
    wrapper: ({ children }) => withRequests(children),
  });

  await act(() => result.current.mutateAsync(true).catch(() => undefined));

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(asked).toBe(0);
});

it('keeps the choice done when "who am I" fails after it, and leaves the failure to the frame', async () => {
  silenceTheErrorLog();
  server.use(
    http.put(CONSENT_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, () =>
      HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 }),
    ),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], { ...learner, statisticsConsentQuestionPending: true });
  const { result } = renderHook(() => useGiveStatisticsConsent(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync(true));

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(requests.getQueryState(['me'])?.status).toBe('error');
  // The question after 18 is answered already: it is not asked for once more over the failure.
  expect(requests.getQueryData(['me'])).toEqual({
    ...learner,
    statisticsConsent: true,
    statisticsConsentQuestionPending: false,
  });
});

it('keeps the choice shown when an earlier "who am I" was on its way and the later one fails', async () => {
  silenceTheErrorLog();
  const pending = { ...learner, statisticsConsentQuestionPending: true };
  const held = anAnswerHeldBack();
  let questions = 0;
  server.use(
    http.put(CONSENT_PATH, () => new HttpResponse(null, { status: 204 })),
    http.get(ME_PATH, async () => {
      questions += 1;
      if (questions > 1) {
        return HttpResponse.json(problem(503, 'common.internal-error'), { status: 503 });
      }
      await held.held();
      return HttpResponse.json(pending);
    }),
  );
  const requests = newRequests();
  requests.setQueryData(['me'], pending);
  const earlier = askWhoAmIAnew(requests).catch(() => undefined);
  await waitFor(() => expect(held.asked()).toBe(1));
  const { result } = renderHook(() => useGiveStatisticsConsent(), {
    wrapper: ({ children }) => withRequests(children, requests),
  });

  await act(() => result.current.mutateAsync(true));
  held.letItGo();
  await earlier;

  expect(requests.getQueryData(['me'])).toMatchObject({
    statisticsConsent: true,
    statisticsConsentQuestionPending: false,
  });
});

it('does not send the choice for the next user when it waited for the network', async () => {
  const sent = await sentForTheNextUser(
    () => useGiveStatisticsConsent(),
    true,
    'put',
    CONSENT_PATH,
  );

  expect(sent).toBe(0);
});

it('is not sent over a choice made twice in another tab, back to the one shown at the press', async () => {
  const requests = newRequests();
  requests.setQueryData(['me'], learner);

  const { sent, error } = await afterWaiting(
    {
      useAction: useGiveStatisticsConsent,
      variables: true,
      method: 'put',
      path: CONSENT_PATH,
      requests,
    },
    () => {
      noteAnActionDone('statistics-consent');
      noteAnActionDone('statistics-consent');
    },
  );

  expect(sent).toBe(0);
  expect(isActionTakenBack(error)).toBe(true);
});

it.each([
  ['whatever else is done in another tab', {}, 1],
  ['not over another choice shown by then', { statisticsConsent: !learner.statisticsConsent }, 0],
  ['not once the question after 18 is answered', { statisticsConsentQuestionPending: true }, 0],
])('is sent %s', async (_, now, count) => {
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);

  const { sent } = await afterWaiting(
    {
      useAction: useGiveStatisticsConsent,
      variables: true,
      method: 'put',
      path: CONSENT_PATH,
      requests,
    },
    () => {
      noteEveryActionDoneBut('statistics-consent');
      requests.setQueryData(['me'], { ...learner, ...now });
    },
  );

  expect(sent).toBe(count);
});

// "Yes" of another tab is answered while "no" of this one waits for the network.
it.each([
  ['goes after', 'before', -1, learner, 1],
  [
    'goes after',
    'before, with the profile read here already',
    -1,
    { ...learner, statisticsConsent: true },
    1,
  ],
  ['is not sent over', 'after', 1000, learner, 0],
  ['is not sent over', 'at the same moment as', 0, learner, 0],
])('"no" %s a "yes" of another tab pressed %s it', async (_, __, later, now, count) => {
  vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);

  const { sent } = await afterWaiting(
    {
      useAction: useGiveStatisticsConsent,
      variables: false,
      method: 'put',
      path: CONSENT_PATH,
      requests,
    },
    () => {
      noteAnActionDone('statistics-consent', 1_000_000 + later);
      requests.setQueryData(['me'], now);
    },
  );

  expect(sent).toBe(count);
  vi.restoreAllMocks();
});

it('"no" is not sent once any "yes" of another tab was pressed after it', async () => {
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  const requests = newRequests();
  requests.setQueryData(['me'], learner);

  const { sent } = await afterWaiting(
    {
      useAction: useGiveStatisticsConsent,
      variables: false,
      method: 'put',
      path: CONSENT_PATH,
      requests,
    },
    () => {
      noteAnActionDone('statistics-consent', 1);
      noteAnActionDone('statistics-consent', Date.now() + 1000);
    },
  );

  expect(sent).toBe(0);
});

// The profile shows "yes" of another tab, and nothing tells when it was pressed.
it.each([
  ['"no" goes: a consent taken back is not lost', false, 1],
  ['"yes" does not go over a choice not heard of', true, 0],
])('%s', async (_, given, count) => {
  const shown = { ...learner, statisticsConsent: given };
  server.use(http.get(ME_PATH, () => HttpResponse.json(learner)));
  const requests = newRequests();
  requests.setQueryData(['me'], shown);

  const { sent } = await afterWaiting(
    {
      useAction: useGiveStatisticsConsent,
      variables: given,
      method: 'put',
      path: CONSENT_PATH,
      requests,
    },
    () => requests.setQueryData(['me'], { ...learner, statisticsConsent: !given }),
  );

  expect(sent).toBe(count);
});
