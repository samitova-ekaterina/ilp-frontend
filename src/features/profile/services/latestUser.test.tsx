import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { forgetTheActions } from '../../../shared/services/actions';
import { useSendConfirmationLetter } from '../../../shared/services/emailConfirmation';
import {
  askWhetherStillSignedIn,
  askWhoAmIAnew,
  hasMissedAChange,
  ME_KEY,
  noteAChangeNotReadYet,
  takeTheChangeOfAnotherTab,
} from '../../../shared/services/me';
import * as otherTabs from '../../../shared/services/otherTabs';
import { useGiveStatisticsConsent } from '../../../shared/services/statisticsConsent';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { learner, ME_PATH, problem, server } from '../../../shared/testing/server';
import { useChangeProfile, useStartRole } from './profile';

const unanswered: MeResponse = {
  ...learner,
  displayName: 'Anna',
  emailConfirmed: false,
  statisticsConsent: false,
  statisticsConsentQuestionPending: true,
};

type Saved = MeResponse | null;

// The server answers "who am I" with what was saved when it was asked, and the answers held come in the order of the test.
function theServer() {
  const state = {
    saved: unanswered as Saved,
    holds: false,
    held: [] as (() => void)[],
    sent: [] as string[],
    refusals: [] as HttpResponse<null>[],
    token: Promise.resolve(),
  };
  function save(what: string, change: Partial<MeResponse>) {
    state.sent.push(what);
    const refusal = state.refusals.shift();
    if (refusal !== undefined) {
      return refusal;
    }
    state.saved = state.saved && { ...state.saved, ...change };
    return new HttpResponse(null, { status: 204 });
  }
  server.use(
    http.get(ME_PATH, async () => {
      const { saved } = state;
      if (state.holds) {
        await new Promise<void>((letItGo) => state.held.push(letItGo));
      }
      return saved
        ? HttpResponse.json(saved)
        : HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 });
    }),
    http.get('/api/v1/languages', async () => {
      await state.token;
      document.cookie = 'XSRF-TOKEN=a-token; Path=/';
      return HttpResponse.json([]);
    }),
    http.patch(ME_PATH, async ({ request }) => {
      const change = (await request.json()) as Partial<MeResponse>;
      return save(JSON.stringify(change), change);
    }),
    http.put('/api/v1/users/me/statistics-consent', async ({ request }) => {
      const { given } = (await request.json()) as { given: boolean };
      return save(given ? 'yes' : 'no', {
        statisticsConsent: given,
        statisticsConsentQuestionPending: false,
      });
    }),
    http.put('/api/v1/users/me/teaching', () => save('teaching', {})),
    http.post('/api/v1/email-confirmation-letters', () => save('letter', {})),
  );
  return state;
}

function thePage(channel: boolean) {
  vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(channel);
  const state = theServer();
  const requests = newRequests();
  requests.setQueryData(ME_KEY, unanswered);
  const { result } = renderHook(
    () => ({
      letter: useSendConfirmationLetter(),
      name: useChangeProfile('name'),
      timeZone: useChangeProfile('time-zone'),
      consent: useGiveStatisticsConsent(),
      teaching: useStartRole('teaching'),
    }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  return {
    state,
    requests,
    shown: () => requests.getQueryData<Saved>(ME_KEY),
    // The press and its end: what an action not sent is refused with is of no interest here.
    press: (start: (actions: typeof result.current) => Promise<unknown>): Promise<unknown> => {
      let end = Promise.resolve<unknown>(undefined);
      act(() => {
        end = start(result.current).catch(() => undefined);
      });
      return end;
    },
    waitForHeld: (count: number) => waitFor(() => expect(state.held).toHaveLength(count)),
    // Another tab saves a change and tells of it.
    changedElsewhere: (change: Partial<MeResponse>): Promise<void> => {
      state.saved = state.saved && { ...state.saved, ...change };
      return takeTheChangeOfAnotherTab(requests);
    },
    letGo: async (place: number, end: Promise<unknown>) => {
      state.held[place]?.();
      await act(() => end);
    },
  };
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
});

afterEach(() => {
  vi.restoreAllMocks();
  forgetTheActions();
});

describe('a letter out of date is dropped without a question of its own', () => {
  // Send again waits for the token when another tab has the address confirmed.
  async function aLetterWaiting() {
    const page = thePage(true);
    document.cookie = 'XSRF-TOKEN=; Path=/; Max-Age=0';
    let theTokenComes = () => {};
    page.state.token = new Promise((resolve) => {
      theTokenComes = resolve;
    });
    const letter = page.press(({ letter }) => letter.mutateAsync());
    await act(() => page.changedElsewhere({ emailConfirmed: true }));
    expect(page.shown()).toMatchObject({ emailConfirmed: true });
    page.state.holds = true;
    return {
      ...page,
      drop: async () => {
        theTokenComes();
        await act(() => letter);
      },
    };
  }

  it('and the answer about an own change saved meanwhile is still shown', async () => {
    const { state, shown, press, waitForHeld, letGo, drop } = await aLetterWaiting();
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    const change = press(({ timeZone }) => timeZone.mutateAsync({ timeZone: 'Europe/Riga' }));
    await waitForHeld(1);

    await drop();
    await letGo(0, change);

    expect(state.sent).toEqual(['{"timeZone":"Europe/Riga"}']);
    expect(shown()).toMatchObject({ timeZone: 'Europe/Riga' });
  });

  it('and the end of the session found meanwhile is still seen', async () => {
    const { state, requests, shown, waitForHeld, letGo, drop } = await aLetterWaiting();
    state.saved = null;
    const checked = askWhetherStillSignedIn(requests);
    await waitForHeld(1);

    await drop();
    await letGo(0, checked);

    await expect(checked).resolves.toBeNull();
    expect(shown()).toBeNull();
  });
});

describe('the check right before the sending', () => {
  it('trusts its own answer more than an earlier one shown by another check', async () => {
    const { state, press, waitForHeld, letGo } = thePage(false);
    state.holds = true;
    state.saved = { ...unanswered, displayName: 'Later' };
    const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
    await waitForHeld(1);
    // "No", saved in another tab.
    state.saved = { ...state.saved, statisticsConsentQuestionPending: false };
    const yes = press(({ consent }) => consent.mutateAsync(true));
    await waitForHeld(2);

    await letGo(0, name);
    state.holds = false;
    await letGo(1, yes);

    expect(state.sent).toEqual([]);
  });

  it('does not put its answer over a later one shown by another check', async () => {
    const { state, shown, press, waitForHeld, letGo } = thePage(false);
    state.holds = true;
    state.saved = { ...unanswered, displayName: 'Later' };
    const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
    await waitForHeld(1);
    state.saved = { ...state.saved, displayName: 'Latest', timeZone: 'Europe/Riga' };
    const timeZone = press((actions) => actions.timeZone.mutateAsync({ timeZone: 'UTC' }));
    await waitForHeld(2);

    await letGo(1, timeZone);
    await letGo(0, name);

    expect(state.sent).toEqual([]);
    expect(shown()).toMatchObject({ displayName: 'Latest', timeZone: 'Europe/Riga' });
  });

  it('goes by the later answer when its own names nobody', async () => {
    const { state, shown, press, waitForHeld, letGo, requests } = thePage(false);
    state.holds = true;
    state.saved = null;
    const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
    await waitForHeld(1);
    state.holds = false;
    state.saved = unanswered;
    await act(() => takeTheChangeOfAnotherTab(requests));

    await letGo(0, name);

    expect(state.sent).toEqual(['{"displayName":"Draft"}']);
    expect(shown()).toMatchObject({ displayName: 'Draft' });
  });

  // The check is asked between two changes told by another tab, and a third one comes before it is answered.
  async function threeChanges(
    start: Start,
    [first, second, third]: [Partial<MeResponse>, Partial<MeResponse>, Partial<MeResponse>],
  ) {
    const page = thePage(true);
    const { state, press, waitForHeld, letGo, changedElsewhere } = page;
    state.holds = true;
    const afterTheFirst = changedElsewhere(first);
    await waitForHeld(1);
    const action = press(start);
    await waitForHeld(2);
    const afterTheSecond = changedElsewhere(second);
    await waitForHeld(3);
    await letGo(2, afterTheSecond);
    const afterTheThird = changedElsewhere(third);
    await waitForHeld(4);
    state.holds = false;
    await letGo(1, action);
    await letGo(3, afterTheThird);
    await letGo(0, afterTheFirst);
    return page;
  }

  it('waits for the last of several changes, and a role got there is not asked for again', async () => {
    const { state } = await threeChanges(
      ({ teaching }) => teaching.mutateAsync(),
      [{ displayName: 'B' }, { timeZone: 'Europe/Riga' }, { roles: ['learner', 'teacher'] }],
    );

    expect(state.sent).toEqual([]);
  });

  it('leaves the last of several changes on the screen', async () => {
    const { state, shown } = await threeChanges(
      ({ name }) => name.mutateAsync({ displayName: 'Draft' }),
      [{ displayName: 'B' }, { displayName: 'C' }, { displayName: 'D' }],
    );

    expect(state.sent).toEqual([]);
    expect(shown()).toMatchObject({ displayName: 'D' });
  });
});

type Start = Parameters<ReturnType<typeof thePage>['press']>[0];
type Actions = Parameters<Start>[0];

const movesToRiga: Start = ({ timeZone }) => timeZone.mutateAsync({ timeZone: 'Europe/Riga' });

describe('a question asked beside the screen after a change told by another tab', () => {
  // The question gets the first of the two states, the check asked after it the second one.
  async function aQuestionAndACheck(first: Saved, second: Saved, start: Start) {
    const page = thePage(true);
    const { state, press, waitForHeld, changedElsewhere, requests } = page;
    state.holds = true;
    state.saved = first;
    const question = first === null ? takeTheChangeOfAnotherTab(requests) : changedElsewhere({});
    await waitForHeld(1);
    state.saved = second;
    const action = press(start);
    await waitForHeld(2);
    return { ...page, question, action };
  }
  it('is answered by a later check that has found nothing against its action', async () => {
    const { state, shown, letGo, question, action } = await aQuestionAndACheck(
      null,
      unanswered,
      movesToRiga,
    );
    state.refusals.push(new HttpResponse(null, { status: 429 }));

    await letGo(1, action);
    await letGo(0, question);

    expect(state.sent).toHaveLength(1);
    expect(shown()).toMatchObject({ displayName: 'Anna' });
  });

  it.each([
    ['nothing against its action', movesToRiga],
    ['a later choice', ({ name }: Actions) => name.mutateAsync({ displayName: 'Draft' })],
  ])('does not go over a later check that has found %s', async (_, start) => {
    const { state, shown, letGo, question, action } = await aQuestionAndACheck(
      { ...unanswered, displayName: 'B' },
      { ...unanswered, displayName: 'C' },
      start,
    );
    state.refusals.push(new HttpResponse(null, { status: 429 }));

    await letGo(1, action);
    await letGo(0, question);

    expect(shown()).toMatchObject({ displayName: 'C' });
  });

  it('is shown also when a check has been asked after it', async () => {
    const { state, shown, letGo, question, action } = await aQuestionAndACheck(
      { ...unanswered, displayName: 'B' },
      { ...unanswered, displayName: 'C' },
      movesToRiga,
    );

    await letGo(0, question);
    expect(shown()).toMatchObject({ displayName: 'B' });

    state.holds = false;
    await letGo(1, action);
    expect(shown()).toMatchObject({ displayName: 'C', timeZone: 'Europe/Riga' });
  });
});

it('withdraws a question of the store still on its way when a later check is shown', async () => {
  const { state, requests, shown, press, waitForHeld, letGo } = thePage(false);
  state.holds = true;
  state.saved = { ...unanswered, displayName: 'B' };
  const question = askWhoAmIAnew(requests);
  await waitForHeld(1);
  state.saved = { ...unanswered, displayName: 'C' };
  const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
  await waitForHeld(2);

  await letGo(1, name);
  await letGo(0, question);

  await expect(question).resolves.toMatchObject({ displayName: 'C' });
  expect(shown()).toMatchObject({ displayName: 'C' });
});

it('reads the user once more for a change told while the check was on its way and not asked about', async () => {
  const { state, press, waitForHeld, letGo } = thePage(false);
  state.holds = true;
  const teaching = press((actions) => actions.teaching.mutateAsync());
  await waitForHeld(1);
  noteAChangeNotReadYet();
  state.saved = { ...unanswered, roles: ['learner', 'teacher'] };
  state.holds = false;

  await letGo(0, teaching);

  expect(state.sent).toEqual([]);
});

it('does not take a "no" found saved for the own one that failed: "yes" goes only over what is shown', async () => {
  const { state, shown, press } = thePage(false);
  state.refusals.push(new HttpResponse(null, { status: 503 }));
  await act(() => press(({ consent }) => consent.mutateAsync(false)));
  state.saved = { ...unanswered, statisticsConsentQuestionPending: false };

  await act(() => press(({ consent }) => consent.mutateAsync(true)));
  expect(state.sent).toEqual(['no']);
  expect(shown()).toMatchObject({ statisticsConsentQuestionPending: false });

  await act(() => press(({ consent }) => consent.mutateAsync(true)));
  expect(state.sent).toEqual(['no', 'yes']);
});

it('takes a change for read only with an answer asked after it was told', async () => {
  const { state, requests, waitForHeld, letGo } = thePage(true);
  state.holds = true;
  const askedBefore = askWhoAmIAnew(requests);
  await waitForHeld(1);
  noteAChangeNotReadYet();

  await letGo(0, askedBefore);
  expect(hasMissedAChange()).toBe(true);

  state.holds = false;
  await act(() => askWhoAmIAnew(requests));
  expect(hasMissedAChange()).toBe(false);
});
