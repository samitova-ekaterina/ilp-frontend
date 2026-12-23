import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { silenceTheErrorLog } from '../testing/log';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { newRequests, withRequests } from '../testing/render';
import { sentForTheNextUser } from '../testing/waitingAction';
import { learner, ME_PATH, problem, server } from '../testing/server';
import { askWhoAmIAnew } from './me';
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
