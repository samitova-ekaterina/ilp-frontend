import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import { forgetTheActions } from '../../../shared/services/actions';
import { useSendConfirmationLetter } from '../../../shared/services/emailConfirmation';
import { noteAnActionDone } from '../../../shared/services/laterChoices';
import {
  askWhetherStillSignedIn,
  askWhoAmIAnew,
  hasMissedAChange,
  ME_KEY,
  noteAChangeNotReadYet,
  takeTheChangeOfAnotherTab,
} from '../../../shared/services/me';
import * as otherTabs from '../../../shared/services/otherTabs';
import { PROFILE_CHANGED } from '../../../shared/services/otherTabs';
import { startAnotherSession } from '../../../shared/services/request';
import { useGiveStatisticsConsent } from '../../../shared/services/statisticsConsent';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { anotherTab, aTurnForTheMessages } from '../../../shared/testing/otherTab';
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
    refusals: [] as Response[],
    token: Promise.resolve(),
    // The choice about the statistics is saved only after this, and "who am I" asked while `fails` is refused.
    saving: Promise.resolve(),
    fails: false,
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
      const { saved, fails } = state;
      if (state.holds) {
        await new Promise<void>((letItGo) => state.held.push(letItGo));
      }
      if (fails) {
        return new HttpResponse(null, { status: 503 });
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
      await state.saving;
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

function requestsWith(user: MeResponse) {
  const requests = newRequests();
  requests.setQueryData(ME_KEY, user);
  return requests;
}

function thePage(channel: boolean) {
  vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(channel);
  const state = theServer();
  const requests = requestsWith(unanswered);
  const { result } = renderHook(
    () => ({
      letter: useSendConfirmationLetter(),
      name: useChangeProfile('name'),
      timeZone: useChangeProfile('time-zone'),
      language: useChangeProfile('language'),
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

// "Yes" to the statistics pressed, and not saved until it is accepted; the answers "who am I" are held from now on.
async function yesOnItsWay({ state, press }: ReturnType<typeof thePage>) {
  let accepted = () => {};
  state.saving = new Promise((resolve) => {
    accepted = resolve;
  });
  const yes = press(({ consent }) => consent.mutateAsync(true));
  state.holds = true;
  await act(() => new Promise((sent) => setTimeout(sent, 20)));
  return { yes, accepted: () => accepted() };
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
    // What was read before is not used: the user is read once more.
    state.holds = false;
    await letGo(0, name);

    expect(state.sent).toEqual([]);
    expect(shown()).toMatchObject({ displayName: 'Latest', timeZone: 'Europe/Riga' });
  });

  it('does not put its answer over an own change accepted after it was asked', async () => {
    const page = thePage(true);
    const { state, requests, shown, press, waitForHeld, letGo } = page;
    const { yes, accepted } = await yesOnItsWay(page);
    noteAChangeNotReadYet();
    const timeZone = press((actions) => actions.timeZone.mutateAsync({ timeZone: 'Europe/Riga' }));
    await waitForHeld(1);
    accepted();
    // The answer after the own change is still on its way.
    await waitForHeld(2);
    state.holds = false;
    const seen = new Set<boolean | undefined>();
    const stop = requests
      .getQueryCache()
      .subscribe(() => seen.add(shown()?.statisticsConsentQuestionPending));

    await letGo(0, timeZone);
    await letGo(1, yes);
    stop();

    expect([...seen]).toEqual([false]);
    expect(state.sent).toEqual(['yes', '{"timeZone":"Europe/Riga"}']);
    expect(shown()).toMatchObject({ statisticsConsent: true, timeZone: 'Europe/Riga' });
  });

  it('keeps the change back and tells the failure when the user cannot be read', async () => {
    const { state, shown } = thePage(false);
    server.use(http.get(ME_PATH, () => new HttpResponse(null, { status: 503 })));
    const { result } = renderHook(() => useChangeProfile('name'), {
      wrapper: ({ children }) => withRequests(children, requestsWith(unanswered)),
    });

    const failure = await act(() =>
      result.current.mutateAsync({ displayName: 'Draft' }).catch((error: unknown) => error),
    );

    expect(failure).toMatchObject({ status: 503 });
    expect(state.sent).toEqual([]);
    expect(shown()).toEqual(unanswered);
  });

  it('is shown also when it finds nothing against the action', async () => {
    const { state, shown, press } = thePage(false);
    state.saved = { ...unanswered, displayName: 'Elsewhere' };
    // Refused, so the user is not read anew after the action.
    state.refusals.push(new HttpResponse(null, { status: 429 }));

    await act(() => press((actions) => actions.timeZone.mutateAsync({ timeZone: 'Europe/Riga' })));

    expect(state.sent).toEqual(['{"timeZone":"Europe/Riga"}']);
    expect(shown()).toMatchObject({ displayName: 'Elsewhere', timeZone: unanswered.timeZone });
  });

  it('keeps the change back when it finds another user', async () => {
    const { state, shown, press } = thePage(false);
    state.saved = { ...unanswered, email: 'bob@example.com' };

    await act(() => press((actions) => actions.name.mutateAsync({ displayName: 'Draft' })));

    expect(state.sent).toEqual([]);
    expect(shown()).toEqual(unanswered);
  });

  it('asks nothing more once another user has signed in', async () => {
    const { state, press, waitForHeld, letGo } = thePage(false);
    state.holds = true;
    const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
    await waitForHeld(1);
    startAnotherSession();

    await letGo(0, name);

    expect(state.held).toHaveLength(1);
    expect(state.sent).toEqual([]);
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

  it.each([
    ['is still on its way', false],
    ['has failed', true],
  ])('does not go over an own change whose answer %s', async (_, fails) => {
    const page = thePage(true);
    const { state, shown, requests, waitForHeld, letGo } = page;
    const { yes, accepted } = await yesOnItsWay(page);
    const question = takeTheChangeOfAnotherTab(requests);
    await waitForHeld(1);
    state.fails = fails;
    accepted();
    await waitForHeld(2);
    if (fails) {
      await letGo(1, yes);
    }

    await letGo(0, question);

    expect(shown()).toMatchObject({
      statisticsConsent: true,
      statisticsConsentQuestionPending: false,
    });
    expect(requests.getQueryState(ME_KEY)?.status).toBe(fails ? 'error' : 'success');
    await letGo(1, yes);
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
  let another: AbortSignal | undefined;
  void requests
    .fetchQuery({
      queryKey: ['another'],
      queryFn: ({ signal }) => {
        another = signal;
        return new Promise(() => {});
      },
    })
    .catch(() => {});
  state.saved = { ...unanswered, displayName: 'C' };
  const name = press((actions) => actions.name.mutateAsync({ displayName: 'Draft' }));
  await waitForHeld(2);

  await letGo(1, name);
  await letGo(0, question);

  await expect(question).resolves.toMatchObject({ displayName: 'C' });
  expect(shown()).toMatchObject({ displayName: 'C' });
  expect(another?.aborted).toBe(false);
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

// The network is away while an action waits, and what another tab saves meanwhile is read here in the order of the test.
describe('a change made there and back while an action waits', () => {
  async function pressedWithoutTheNetwork(
    page: ReturnType<typeof thePage>,
    start: Parameters<ReturnType<typeof thePage>['press']>[0],
    meanwhile: () => Promise<void>,
  ) {
    onlineManager.setOnline(false);
    const end = page.press(start);
    await act(meanwhile);
    act(() => onlineManager.setOnline(true));
    await act(() => end);
    return page.state.sent;
  }
  const on = { statisticsConsent: true, statisticsConsentQuestionPending: false };
  const off = { statisticsConsent: false, statisticsConsentQuestionPending: false };

  it.each([
    [
      '"yes" to the statistics',
      ({ consent }) => consent.mutateAsync(true),
      { statisticsConsent: true },
      { statisticsConsent: false },
    ],
    [
      'a name',
      ({ name }) => name.mutateAsync({ displayName: 'Draft' }),
      { displayName: 'Kate' },
      { displayName: 'Anna' },
    ],
    [
      'a time zone',
      ({ timeZone }) => timeZone.mutateAsync({ timeZone: 'Europe/London' }),
      { timeZone: 'Europe/Berlin' },
      { timeZone: unanswered.timeZone },
    ],
    [
      'a language',
      ({ language }) => language.mutateAsync({ interfaceLanguage: 'en' }),
      { interfaceLanguage: 'lt' },
      { interfaceLanguage: unanswered.interfaceLanguage },
    ],
  ] satisfies [
    string,
    Parameters<ReturnType<typeof thePage>['press']>[0],
    Partial<MeResponse>,
    Partial<MeResponse>,
  ][])('holds %s back: both readings count', async (_, start, there, back) => {
    const page = thePage(false);

    const sent = await pressedWithoutTheNetwork(page, start, async () => {
      await page.changedElsewhere(there);
      await page.changedElsewhere(back);
    });

    expect(sent).toEqual([]);
    expect(page.shown()).toMatchObject(back);
  });

  it.each([
    ['"yes" to the statistics', ({ consent }) => consent.mutateAsync(true), on, off],
    [
      'a name',
      ({ name }) => name.mutateAsync({ displayName: 'Draft' }),
      { displayName: 'Kate' },
      { displayName: 'Anna' },
    ],
  ] satisfies [
    string,
    Parameters<ReturnType<typeof thePage>['press']>[0],
    Partial<MeResponse>,
    Partial<MeResponse>,
  ][])(
    'holds %s back also when the first answer is overtaken by the second question',
    async (_, start, there, back) => {
      const page = thePage(false);
      page.state.saved = { ...unanswered, ...back };
      page.requests.setQueryData(ME_KEY, page.state.saved);

      const sent = await pressedWithoutTheNetwork(page, start, async () => {
        page.state.holds = true;
        const first = page.changedElsewhere(there);
        await page.waitForHeld(1);
        const second = page.changedElsewhere(back);
        await page.waitForHeld(2);
        page.state.holds = false;
        page.state.held.forEach((letItGo) => letItGo());
        await Promise.all([first, second]);
      });

      expect(sent).toEqual([]);
    },
  );

  // The earlier press explains no more than itself: what is saved after it is a later word of the user.
  it.each([
    ['"yes", then "no" without an answer', [on, off]],
    ['"yes", then "no", both read at once', [off]],
    ['"no"', [off]],
    ['"yes"', [on]],
  ])('"yes" pressed after %s of another tab is not sent', async (_, changes) => {
    const page = thePage(true);
    vi.spyOn(Date, 'now').mockReturnValue(1000);

    const sent = await pressedWithoutTheNetwork(
      page,
      ({ consent }) => consent.mutateAsync(true),
      async () => {
        noteAnActionDone('statistics-consent', 1);
        for (const change of changes) {
          await page.changedElsewhere(change);
        }
      },
    );

    expect(sent).toEqual([]);
    expect(page.shown()).toMatchObject(changes[changes.length - 1]);
  });

  it('"no" goes whatever was read: a consent taken back is not lost', async () => {
    const page = thePage(false);

    const sent = await pressedWithoutTheNetwork(
      page,
      ({ consent }) => consent.mutateAsync(false),
      async () => {
        await page.changedElsewhere(on);
        await page.changedElsewhere(off);
      },
    );

    expect(sent).toEqual(['no']);
  });
});

describe('a change left without an answer', () => {
  const lost = () => HttpResponse.error();
  const refused = () => new HttpResponse(null, { status: 400 });

  it.each([
    ['a name', ({ name }) => name.mutateAsync({ displayName: 'Kate' }), lost, [PROFILE_CHANGED]],
    [
      '"yes" to the statistics',
      ({ consent }) => consent.mutateAsync(true),
      lost,
      [PROFILE_CHANGED],
    ],
    // The earliest moment: it holds back "yes" there and never "no".
    [
      '"no" to the statistics',
      ({ consent }) => consent.mutateAsync(false),
      lost,
      [PROFILE_CHANGED, { done: 'statistics-consent', pressedAt: 0 }],
    ],
    ['a name refused', ({ name }) => name.mutateAsync({ displayName: 'Kate' }), refused, []],
    ['a role', ({ teaching }) => teaching.mutateAsync(), lost, []],
  ] satisfies [
    string,
    Parameters<ReturnType<typeof thePage>['press']>[0],
    () => Response,
    unknown[],
  ][])('(%s) is told to the other tabs or not', async (_, start, answer, told) => {
    silenceTheErrorLog();
    const page = thePage(true);
    const tab = anotherTab();
    page.state.refusals = [answer()];

    await act(() => page.press(start));
    await aTurnForTheMessages();

    expect(tab.heard).toEqual(told);
    tab.close();
  });

  it('is still the own one after an answer to a question asked before it was lost', async () => {
    silenceTheErrorLog();
    const page = thePage(true);
    const first = await yesOnItsWay(page);
    const quiet = page.changedElsewhere({});
    await page.waitForHeld(1);
    page.state.refusals = [lost()];
    first.accepted();
    await act(() => first.yes);
    page.state.saved = {
      ...unanswered,
      statisticsConsent: true,
      statisticsConsentQuestionPending: false,
    };
    page.state.holds = false;
    await page.letGo(0, quiet);
    // From now on the tab asks what is saved before each sending.
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);

    await act(() => page.press(({ consent }) => consent.mutateAsync(true)));

    expect(page.state.sent).toEqual(['yes', 'yes']);
  });

  it('is of another tab once this one has read what was saved after it', async () => {
    silenceTheErrorLog();
    const page = thePage(false);
    page.state.refusals = [lost()];
    await act(() => page.press(({ name }) => name.mutateAsync({ displayName: 'Nina' })));
    await act(() => page.changedElsewhere({ displayName: 'Nina' }));
    await act(() => page.changedElsewhere({ displayName: 'Kate' }));
    page.state.saved = { ...unanswered, displayName: 'Nina' };

    await act(() => page.press(({ name }) => name.mutateAsync({ displayName: 'Draft' })));

    expect(page.state.sent).toEqual(['{"displayName":"Nina"}']);
  });
});

it.each([
  [
    'a name',
    ({ name }, value) => name.mutateAsync({ displayName: value }),
    'displayName',
    'First',
    'Draft',
  ],
  [
    'a time zone',
    ({ timeZone }, value) => timeZone.mutateAsync({ timeZone: value }),
    'timeZone',
    'Europe/Paris',
    'Europe/London',
  ],
  [
    'a language',
    ({ language }, value) => language.mutateAsync({ interfaceLanguage: value }),
    'interfaceLanguage',
    'en',
    'lt',
  ],
] satisfies [
  string,
  (
    actions: Parameters<Parameters<ReturnType<typeof thePage>['press']>[0]>[0],
    value: string,
  ) => Promise<unknown>,
  keyof MeResponse,
  string,
  string,
][])(
  '%s refused with its token is not taken for a saved one, though no new token comes',
  async (_, change, field, refused, next) => {
    silenceTheErrorLog();
    const page = thePage(false);
    page.state.refusals = [HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 })];
    server.use(
      http.get('/api/v1/languages', () => new HttpResponse(null, { status: 503 }), { once: true }),
    );
    await act(() => page.press((actions) => change(actions, refused)));
    page.state.saved = { ...unanswered, [field]: refused };

    await act(() => page.press((actions) => change(actions, next)));

    expect(page.state.sent).toEqual([JSON.stringify({ [field]: refused })]);
    expect(page.shown()).toMatchObject({ [field]: refused });
  },
);
