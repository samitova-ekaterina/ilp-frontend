import * as otherTabs from './otherTabs';
import { onlineManager, useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, server, teacher, problem } from '../testing/server';
import type { MeResponse } from '../models/api';
import { askWhetherStillSignedIn, forgetTheUser, ME_KEY, takeTheChangeOfAnotherTab } from './me';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import {
  ActionTakenBack,
  askOnce,
  ofTheLink,
  useResultOfTheLink,
  isActionTakenBack,
  isOnItsWay,
  takeBack,
  useSentAlready,
} from './actions';
import {
  hasLeft,
  hearOfEveryLeaving,
  owned,
  useCancelNotSent,
  useNotSentAfterLeaving,
} from './owner';
import { isShownByTheForm } from './formRefusals';
import { noteAnActionDone } from './laterChoices';
import { ChangedElsewhere, RefusedToAGuest } from './refusals';
import { anotherTab, aTurnForTheMessages } from '../testing/otherTab';
import { AnswerOfAnEarlierSession, ApiError, request, startAnotherSession } from './request';
import { forgetThePauseOf, formOf, rememberThePause, useShownRefusal } from './shownRefusal';
import { openAddress, useChosenAddress } from './openAddress';
import { useToasts } from './toasts';

const PATH = '/api/v1/things';

afterEach(() => {
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

// What the server has received at the address of the test, and with which token of the browser.
function theServerCountsTheChanges(): { count: number } {
  const changes = { count: 0 };
  server.use(
    http.patch(PATH, () => {
      changes.count += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  return changes;
}

function anAction(settings?: { resultKeptAfterAChange?: boolean }, after = () => {}) {
  const requests = newRequests();
  const onSuccess = vi.fn();
  const view = renderHook(
    () =>
      useMutation({
        ...owned(
          async (name: string, asked) => {
            await request<void>(PATH, { method: 'PATCH', body: JSON.stringify({ name }) }, asked);
            after();
            return name;
          },
          { action: 'name', ...settings },
        ),
        onSuccess,
      }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  return { ...view, requests, onSuccess };
}

it('sends the action of the user who pressed the button', async () => {
  const changes = theServerCountsTheChanges();
  const { result, onSuccess } = anAction();

  await act(() => result.current.mutateAsync('Anna'));

  expect(changes.count).toBe(1);
  expect(onSuccess).toHaveBeenCalledOnce();
});

it('does not send an action that waited for the network while another user signed in', async () => {
  const changes = theServerCountsTheChanges();
  const { result } = anAction();
  onlineManager.setOnline(false);
  act(() => result.current.mutate('Anna revised'));
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  startAnotherSession();
  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.error).toBeInstanceOf(AnswerOfAnEarlierSession));
  expect(changes.count).toBe(0);
});

it('sends an action that waited for the network when the user is the same', async () => {
  const changes = theServerCountsTheChanges();
  const { result } = anAction();
  onlineManager.setOnline(false);
  act(() => result.current.mutate('Anna revised'));
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('does not show the success of an action when the user has changed before its end', async () => {
  const changes = theServerCountsTheChanges();
  const { result, onSuccess } = anAction(undefined, startAnotherSession);

  const error = await act(() =>
    result.current.mutateAsync('Anna').catch((failure: unknown) => failure),
  );

  expect(changes.count).toBe(1);
  expect(error).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(onSuccess).not.toHaveBeenCalled();
});

it('shows the result of an action that keeps it, when the user has changed before its end', async () => {
  theServerCountsTheChanges();
  const { result, onSuccess } = anAction({ resultKeptAfterAChange: true }, startAnotherSession);

  await act(() => result.current.mutateAsync('Anna'));

  expect(onSuccess).toHaveBeenCalledOnce();
});

it('keeps the result when the user changes after the request has been sent', async () => {
  server.use(
    http.patch(PATH, () => {
      startAnotherSession();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  const { result } = renderHook(
    () =>
      useMutation(
        owned(
          async (_: void, asked) => {
            await request<void>(PATH, { method: 'PATCH' }, { ...asked, keptAfterAChange: true });
            return 'kept';
          },
          { action: 'sign-in', resultKeptAfterAChange: true },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await expect(act(() => result.current.mutateAsync())).resolves.toBe('kept');
});

// A browser without the channel whose storage can be read but takes no value: the tab cannot hear of a change.
async function aTabThatHearsNothing() {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The storage is full.', 'QuotaExceededError');
  });
  return {
    owner: await import('./owner'),
    otherTabs: await import('./otherTabs'),
    me: await import('./me'),
    request: await import('./request'),
  };
}

function theServerKnows(user: typeof teacher | null) {
  let asked = 0;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return HttpResponse.json(user);
    }),
  );
  return { asked: () => asked };
}

it('asks who is signed in before a change when the tab cannot hear the other tabs, and sends the change of the same user', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  const me = theServerKnows(teacher);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await act(() => result.current.mutateAsync());

  expect(me.asked()).toBe(1);
  expect(changes.count).toBe(1);
});

it('does not send the change of the earlier user when the tab finds another user signed in', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  theServerKnows({ ...teacher, email: 'bob@example.com' });
  const onChange = vi.fn();
  const stop = modules.otherTabs.listenToTheOtherTabs(onChange);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  const error = await act(() => result.current.mutateAsync().catch((failure: unknown) => failure));

  expect(error).toBeInstanceOf(modules.request.AnswerOfAnEarlierSession);
  expect(changes.count).toBe(0);
  expect(onChange).toHaveBeenCalledOnce();
  stop();
});

it('sends the change of the user who has just corrected the own address in this tab', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  theServerKnows({ ...teacher, email: 'teacher.new@example.com' });
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  modules.me.noteTheCorrection({ address: 'teacher.new@example.com', state: 'accepted' });
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await act(() => result.current.mutateAsync());

  expect(changes.count).toBe(1);
});

it('asks nothing before an action of a guest, also in a tab that cannot hear the other tabs', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  const me = theServerKnows(teacher);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, null);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await act(() => result.current.mutateAsync());

  expect(me.asked()).toBe(0);
  expect(changes.count).toBe(1);
});

it('asks nothing before a change in a tab that hears the other tabs', async () => {
  const changes = theServerCountsTheChanges();
  const me = theServerKnows(teacher);
  const { result, requests } = anAction();
  requests.setQueryData(ME_KEY, teacher);

  await act(() => result.current.mutateAsync('Anna'));

  expect(me.asked()).toBe(0);
  expect(changes.count).toBe(1);
});

function aPageWithAnAction(requests = newRequests(), openTheForm = () => {}) {
  return renderHook(
    () => {
      useNotSentAfterLeaving('sign-in', openTheForm);
      return useMutation({
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'sign-in',
        }),
      });
    },
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
}

describe('a choice saved in another tab after the press here', () => {
  const saved = ({ statisticsConsent }: MeResponse) => String(statisticsConsent);

  function aWaitingChoice() {
    const changes = theServerCountsTheChanges();
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    const { result } = renderHook(
      () =>
        useMutation(
          owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'statistics-consent',
            saved,
          }),
        ),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );
    onlineManager.setOnline(false);
    act(() => {
      askOnce('statistics-consent', true);
      result.current.mutate();
    });
    return { changes, requests, result };
  }

  // A change read or missed in one test must not be known in the next one: the end of the session forgets it.
  afterEach(() => {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, teacher);
    forgetTheUser(requests, { tellThatTheSessionEnded: false });
  });

  const later: MeResponse = { ...teacher, statisticsConsent: !teacher.statisticsConsent };

  it('is not undone by the choice still waiting here', async () => {
    const { changes, requests, result } = aWaitingChoice();
    await waitFor(() => expect(result.current.isPaused).toBe(true));

    act(() => {
      requests.setQueryData(ME_KEY, later);
      onlineManager.setOnline(true);
    });

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(0);
  });

  it('lets the waiting choice go when only other data have changed', async () => {
    const { changes, requests, result } = aWaitingChoice();
    await waitFor(() => expect(result.current.isPaused).toBe(true));

    act(() => {
      requests.setQueryData(ME_KEY, { ...teacher, displayName: 'Another name' });
      onlineManager.setOnline(true);
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(changes.count).toBe(1);
  });

  it.each([
    ['is not undone', later, 0],
    ['lets the waiting choice go when it is the same', teacher, 1],
  ])('%s while the change of the other tab could not be read here', async (_, now, sent) => {
    const { changes, requests, result } = aWaitingChoice();
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    server.use(http.get(ME_PATH, () => HttpResponse.json({}, { status: 503 })));
    await act(() => takeTheChangeOfAnotherTab(requests));
    server.use(http.get(ME_PATH, () => HttpResponse.json(now)));

    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(changes.count).toBe(sent);
    expect(requests.getQueryData<MeResponse>(ME_KEY)?.statisticsConsent).toBe(
      now.statisticsConsent,
    );
  });

  function theProfileFails() {
    server.use(http.get(ME_PATH, () => HttpResponse.json({}, { status: 503 })));
  }

  it('is not undone when the profile could not be read here before the change either', async () => {
    const { changes, requests, result } = aWaitingChoice();
    // The choice waits for the token now, so the profile can be asked for meanwhile.
    document.cookie = 'XSRF-TOKEN=; Path=/; Max-Age=0';
    const token = anAnswerHeldBack();
    server.use(
      http.get('/api/v1/languages', async () => {
        await token.held();
        document.cookie = 'XSRF-TOKEN=a-token; Path=/';
        return HttpResponse.json([]);
      }),
    );
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(token.asked()).toBe(1));
    theProfileFails();
    requests.getQueryCache().find({ queryKey: ME_KEY })?.setState({ status: 'error' });
    await act(() => takeTheChangeOfAnotherTab(requests));
    server.use(http.get(ME_PATH, () => HttpResponse.json(later)));

    token.letItGo();

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(0);
  });

  it('is not undone when a question asked after the change of the other tab fails', async () => {
    const { changes, requests, result } = aWaitingChoice();
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    const early = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await early.held();
        return HttpResponse.json(later);
      }),
    );
    const reading = takeTheChangeOfAnotherTab(requests);
    await waitFor(() => expect(early.asked()).toBe(1));
    theProfileFails();
    await act(() => askWhetherStillSignedIn(requests));
    early.letItGo();
    await act(() => reading);
    server.use(http.get(ME_PATH, () => HttpResponse.json(later)));

    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(0);
  });

  it('is not undone while the change of the other tab is still being read', async () => {
    const { changes, requests, result } = aWaitingChoice();
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    const early = anAnswerHeldBack();
    let asked = 0;
    server.use(
      http.get(ME_PATH, async () => {
        asked += 1;
        if (asked === 1) {
          await early.held();
        }
        return HttpResponse.json(later);
      }),
    );
    const reading = takeTheChangeOfAnotherTab(requests);
    await waitFor(() => expect(asked).toBe(1));

    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(0);
    early.letItGo();
    await act(() => reading);
  });
});

describe('the same action done in another tab', () => {
  type Settings = {
    toldWhenOutdated?: boolean;
    outdatedBy?: ('name' | 'email' | 'time-zone')[];
  };

  function aName(settings: Settings = {}) {
    const requests = newRequests();
    const { result } = renderHook(
      () =>
        useMutation(
          owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'name',
            outdatedBy: ['name', 'email'],
            ...settings,
          }),
        ),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );
    const press = async () => {
      onlineManager.setOnline(false);
      act(() => result.current.mutate());
      await waitFor(() => expect(result.current.isPaused).toBe(true));
    };
    return { result, press, requests };
  }

  it.each([
    ['name', undefined, ActionTakenBack],
    ['email', undefined, ActionTakenBack],
    ['name', true, ChangedElsewhere],
  ])(
    'as "%s" since the press makes it out of date, told: %s',
    async (done, toldWhenOutdated, why) => {
      const changes = theServerCountsTheChanges();
      const { result, press } = aName({ toldWhenOutdated });
      await press();

      noteAnActionDone(done);
      act(() => onlineManager.setOnline(true));

      await waitFor(() => expect(result.current.error).toBeInstanceOf(why));
      expect(changes.count).toBe(0);
    },
  );

  it('before the press, or another action after it, does not hold it', async () => {
    const changes = theServerCountsTheChanges();
    const { result, press } = aName();
    noteAnActionDone('name');
    await press();

    noteAnActionDone('language');
    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(changes.count).toBe(1);
  });

  it('is told to the other tabs once the server has accepted it, not when it refuses', async () => {
    theServerCountsTheChanges();
    const tab = anotherTab();
    const { result } = aName();
    server.use(
      http.patch(PATH, () => HttpResponse.json(problem(409, 'common.conflict'), { status: 409 }), {
        once: true,
      }),
    );
    await act(() => result.current.mutateAsync().catch(() => undefined));
    await aTurnForTheMessages();
    expect(tab.heard).toEqual([]);

    await act(() => result.current.mutateAsync());

    await waitFor(() =>
      expect(tab.heard).toEqual([{ done: 'name', pressedAt: expect.any(Number) as number }]),
    );
    tab.close();
  });

  it('holds another one back also when it was pressed earlier', async () => {
    const changes = theServerCountsTheChanges();
    const { result, press } = aName({ outdatedBy: ['time-zone'] });
    await press();

    noteAnActionDone('time-zone', 1);
    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(changes.count).toBe(0);
  });

  it('is told with the moment of its press, not of the answer', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const answer = anAnswerHeldBack();
    server.use(
      http.patch(PATH, async () => {
        await answer.held();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const tab = anotherTab();
    const { result } = aName();
    act(() => result.current.mutate());
    await waitFor(() => expect(answer.asked()).toBe(1));

    clock.mockReturnValue(9000);
    answer.letItGo();

    await waitFor(() => expect(tab.heard).toEqual([{ done: 'name', pressedAt: 1000 }]));
    clock.mockRestore();
    tab.close();
  });

  it('counts in the same tab too: a letter waiting while the address is corrected here', async () => {
    const changes = theServerCountsTheChanges();
    const { result, press } = aName();
    await press();
    const { result: email } = renderHook(
      () =>
        useMutation({
          ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'email',
            outdatedBy: ['email'],
          }),
          networkMode: 'always' as const,
        }),
      { wrapper: ({ children }) => withRequests(children, newRequests()) },
    );

    await act(() => email.current.mutateAsync());
    act(() => onlineManager.setOnline(true));

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(1);
  });

  it('while the tab asks who is signed in, right before the sending, still makes it out of date', async () => {
    const changes = theServerCountsTheChanges();
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    const who = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await who.held();
        return HttpResponse.json(teacher);
      }),
    );
    const { result, requests } = aName();
    requests.setQueryData(ME_KEY, teacher);
    act(() => result.current.mutate());
    await waitFor(() => expect(who.asked()).toBe(1));

    noteAnActionDone('name');
    who.letItGo();

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
    expect(changes.count).toBe(0);
  });

  it('is taken back also while the tab asks who is signed in, right before the sending', async () => {
    const changes = theServerCountsTheChanges();
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    const who = anAnswerHeldBack();
    server.use(
      http.get(ME_PATH, async () => {
        await who.held();
        return HttpResponse.json(teacher);
      }),
    );
    const { result, requests } = aName();
    requests.setQueryData(ME_KEY, teacher);
    act(() => result.current.mutate());
    await waitFor(() => expect(who.asked()).toBe(1));

    act(() => expect(takeBack('name')).toBe(true));
    who.letItGo();

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(changes.count).toBe(0);
  });

  it('is not told when no tab holds such an action back', async () => {
    theServerCountsTheChanges();
    const tab = anotherTab();
    const { result } = renderHook(
      () =>
        useMutation(
          owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'password',
          }),
        ),
      { wrapper: ({ children }) => withRequests(children, newRequests()) },
    );

    await act(() => result.current.mutateAsync());
    await aTurnForTheMessages();

    expect(tab.heard).toEqual([]);
    tab.close();
  });
});

describe('an answer 401 that names no reason of its own', () => {
  async function refused(known: MeResponse | null | undefined, body: object | null) {
    const requests = newRequests();
    requests.setQueryData(ME_KEY, known);
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    server.use(
      http.patch(PATH, () =>
        body === null
          ? new HttpResponse(null, { status: 401 })
          : HttpResponse.json(body, { status: 401 }),
      ),
    );
    const link = ofTheLink('password-reset', 'a-refused-link');
    const { result } = renderHook(
      () => ({
        action: useMutation(
          owned(
            async (_: void, asked, _client, record) => {
              try {
                await request<void>(PATH, { method: 'PATCH' }, asked);
              } catch (error) {
                record.fail(error);
                throw error;
              }
            },
            { action: link },
          ),
        ),
        last: useResultOfTheLink('password-reset', 'a-refused-link'),
      }),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );
    act(() => result.current.action.mutate());
    await waitFor(() => expect(result.current.action.isError).toBe(true));
    return { told: result.current.action.error, kept: result.current.last?.failure };
  }
  const ENDED = problem(401, 'auth.unauthenticated');

  it.each([
    ['a guest, without a body', null, null],
    ['a guest, as the end of a session', null, ENDED],
    ['somebody not known yet', undefined, null],
  ])('is a refusal of the action for %s, also kept with its link', async (_, known, body) => {
    const { told, kept } = await refused(known, body);

    expect(told).toBeInstanceOf(RefusedToAGuest);
    expect(isShownByTheForm(told)).toBe(true);
    expect(kept).toBeInstanceOf(RefusedToAGuest);
  });

  it('is the end of the session for a signed-in user', async () => {
    const { told } = await refused(teacher, null);

    expect(told).not.toBeInstanceOf(RefusedToAGuest);
    expect(isShownByTheForm(told)).toBe(false);
  });

  it('keeps a reason of its own for a guest', async () => {
    const { told } = await refused(null, problem(401, 'auth.invalid-credentials'));

    expect(told).toMatchObject({ problem: { code: 'auth.invalid-credentials' } });
  });
});

describe('a pause that comes late', () => {
  function aSignIn(requests = newRequests()) {
    return renderHook(
      () => ({
        signIn: useMutation(
          owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'sign-in',
          }),
        ),
        shown: useShownRefusal('sign-in'),
      }),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );
  }

  function refusedWithAPause() {
    const held = anAnswerHeldBack();
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    server.use(
      http.patch(PATH, async () => {
        await held.held();
        return HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
          status: 429,
          headers: { 'Retry-After': '600' },
        });
      }),
    );
    return held;
  }

  it('does not bring back a pause lifted since the try was sent, and is told without its time', async () => {
    const held = refusedWithAPause();
    const { result } = aSignIn();
    act(() => result.current.signIn.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));

    act(() => forgetThePauseOf('sign-in'));
    held.letItGo();

    await waitFor(() => expect(result.current.signIn.isError).toBe(true));
    expect(result.current.shown.waiting).toBe(false);
    expect(useToasts.getState().toasts).toEqual([]);
    expect(result.current.signIn.error).toMatchObject({
      status: 429,
      problem: { code: 'auth.too-many-attempts' },
      retryAfterSeconds: null,
    });
  });

  it.each([
    ['of another action', () => forgetThePauseOf('password-reset-letter')],
    ['of nothing', () => {}],
  ])('holds the action after the lift %s', async (_, lift) => {
    const held = refusedWithAPause();
    const { result } = aSignIn();
    act(() => result.current.signIn.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));

    act(lift);
    held.letItGo();

    await waitFor(() => expect(result.current.shown.waiting).toBe(true));
  });

  it('is told nowhere when the action has no form open to tell it', async () => {
    const held = refusedWithAPause();
    const { result } = renderHook(
      () =>
        useMutation(
          owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
            action: 'confirmation-letter',
          }),
        ),
      { wrapper: ({ children }) => withRequests(children, newRequests()) },
    );
    act(() => result.current.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));

    act(() => forgetThePauseOf('confirmation-letter'));
    held.letItGo();

    await waitFor(() => expect(result.current.error).toBeInstanceOf(ActionTakenBack));
  });

  it.each([
    ['is told nowhere when its form was left', false],
    ['is told without its time when the form is open again', true],
  ])('%s', async (_, openAgain) => {
    const held = refusedWithAPause();
    const requests = newRequests();
    const { result, unmount } = aSignIn(requests);
    act(() => result.current.signIn.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));
    const [mutation] = requests.getMutationCache().getAll();
    unmount();
    if (openAgain) {
      aSignIn(requests);
    }

    act(() => forgetThePauseOf('sign-in'));
    held.letItGo();

    await waitFor(() => expect(mutation?.state.status).toBe('error'));
    expect(isActionTakenBack(mutation?.state.error)).toBe(!openAgain);
  });

  it('holds the action when the token itself was refused with a pause after an earlier lift', async () => {
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    server.use(
      http.get('/api/v1/languages', () =>
        HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
          status: 429,
          headers: { 'Retry-After': '600' },
        }),
      ),
    );
    const { result } = aSignIn();
    act(() => forgetThePauseOf('sign-in'));

    act(() => result.current.signIn.mutate());

    await waitFor(() => expect(result.current.shown.waiting).toBe(true));
  });

  it('gives a refusal without a pause as it came, also after the lift', async () => {
    const held = anAnswerHeldBack();
    const refused = new ApiError(400, null);
    const { result } = renderHook(
      () =>
        useMutation(
          owned(
            async () => {
              await held.held();
              throw refused;
            },
            { action: 'sign-in' },
          ),
        ),
      { wrapper: ({ children }) => withRequests(children, newRequests()) },
    );
    act(() => result.current.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));

    act(() => forgetThePauseOf('sign-in'));
    held.letItGo();

    await waitFor(() => expect(result.current.error).toBe(refused));
  });

  it('holds the action when the try pressed before the lift was sent only after it', async () => {
    const held = refusedWithAPause();
    const token = anAnswerHeldBack();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    server.use(
      http.get('/api/v1/languages', async () => {
        await token.held();
        document.cookie = 'XSRF-TOKEN=a-token; Path=/';
        return HttpResponse.json([]);
      }),
    );
    const { result } = aSignIn();
    act(() => result.current.signIn.mutate());
    await waitFor(() => expect(token.asked()).toBe(1));

    act(() => forgetThePauseOf('sign-in'));
    token.letItGo();
    await waitFor(() => expect(held.asked()).toBe(1));
    held.letItGo();

    await waitFor(() => expect(result.current.shown.waiting).toBe(true));
  });
});

describe('a try left without an answer', () => {
  // The server has saved the name, and the tab does not know it: the next press must not take it for a change of another tab.
  async function pressedAgainAfter(...answers: (() => Response)[]) {
    const sent: string[] = [];
    const requests = newRequests();
    requests.setQueryData(ME_KEY, { ...teacher, displayName: 'First' });
    vi.spyOn(otherTabs, 'canHearTheOtherTabs').mockReturnValue(false);
    let saved = 'First';
    server.use(
      http.get(ME_PATH, () => HttpResponse.json({ ...teacher, displayName: saved })),
      http.patch(PATH, async ({ request: received }) => {
        const name = await received.text();
        sent.push(name);
        const answer = answers.shift()?.() ?? new HttpResponse(null, { status: 204 });
        saved = answer.status === 429 ? saved : name;
        return answer;
      }),
    );
    const { result } = renderHook(
      () =>
        useMutation(
          owned((body: string, asked) => request<void>(PATH, { method: 'PATCH', body }, asked), {
            action: 'name',
            saved: ({ displayName }) => displayName,
            makes: (displayName) => ({ displayName }),
          }),
        ),
      { wrapper: ({ children }) => withRequests(children, requests) },
    );
    await act(() => result.current.mutateAsync('Second').catch(() => undefined));
    const again = (name: string) =>
      act(() => result.current.mutateAsync(name).catch((error: unknown) => error));
    const saveElsewhere = (name: string) => {
      saved = name;
    };
    return { sent, again, saveElsewhere, requests };
  }

  beforeEach(() => {
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  });

  it.each([
    ['lost', () => HttpResponse.error()],
    ['a failure of the server', () => new HttpResponse(null, { status: 500 })],
  ])('(%s): the next press goes', async (_, answer) => {
    const { sent, again } = await pressedAgainAfter(answer);

    await again('Third');

    expect(sent).toEqual(['Second', 'Third']);
  });

  it.each([
    ['lost', () => HttpResponse.error()],
    ['a failure of the server', () => new HttpResponse(null, { status: 503 })],
  ])('(%s): a later choice of another tab is still seen', async (_, answer) => {
    const { sent, again, saveElsewhere, requests } = await pressedAgainAfter(answer);
    saveElsewhere('Later');

    expect(await again('Third')).toBeInstanceOf(ActionTakenBack);

    expect(sent).toEqual(['Second']);
    expect(requests.getQueryData(ME_KEY)).toMatchObject({ displayName: 'Later' });
  });

  it('is one of several: the server may have saved any of them, and nothing else', async () => {
    const { sent, again, saveElsewhere } = await pressedAgainAfter(
      () => HttpResponse.error(),
      () => HttpResponse.error(),
    );
    await again('Third');
    saveElsewhere('Second');
    await again('Fourth');
    expect(sent).toEqual(['Second', 'Third', 'Fourth']);
  });

  it('is forgotten with the next answer: a change of another tab is seen again', async () => {
    const { sent, again } = await pressedAgainAfter(() => HttpResponse.error());
    await again('Third');

    // The data shown here are still the ones before both tries.
    expect(await again('Fourth')).toBeInstanceOf(ActionTakenBack);
    expect(sent).toEqual(['Second', 'Third']);
  });

  it('(refused): the next press is compared', async () => {
    const { sent, again } = await pressedAgainAfter(() =>
      HttpResponse.json(problem(400, 'common.validation'), { status: 400 }),
    );

    expect(await again('Third')).toBeInstanceOf(ActionTakenBack);
    expect(sent).toEqual(['Second']);
  });

  it('is not forgotten with a refusal after it: the server may still have saved the first try', async () => {
    const { sent, again } = await pressedAgainAfter(
      () => HttpResponse.error(),
      () => HttpResponse.json(problem(429, 'common.rate-limited'), { status: 429 }),
    );
    await again('Third');

    await again('Fourth');

    expect(sent).toEqual(['Second', 'Third', 'Fourth']);
  });

  it('is not one whose token never came: the next press is compared', async () => {
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    server.use(http.get('/api/v1/languages', () => new HttpResponse(null, { status: 503 })));
    const { sent, again, saveElsewhere } = await pressedAgainAfter();
    expect(sent).toEqual([]);
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    saveElsewhere('Later');

    expect(await again('Third')).toBeInstanceOf(ActionTakenBack);
    expect(sent).toEqual([]);
  });

  it('is of its own session: the next user is compared', async () => {
    const { sent, again } = await pressedAgainAfter(() => HttpResponse.error());
    startAnotherSession();

    expect(await again('Third')).toBeInstanceOf(ActionTakenBack);
    expect(sent).toEqual(['Second']);
  });
});

it('does not send an action that waits for the token once its page is left', async () => {
  const changes = theServerCountsTheChanges();
  const token = anAnswerHeldBack();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  server.use(
    http.get('/api/v1/languages', async () => {
      await token.held();
      document.cookie = 'XSRF-TOKEN=a-token; Path=/';
      return HttpResponse.json([]);
    }),
  );
  const requests = newRequests();
  const { result, unmount } = aPageWithAnAction(requests);
  act(() => result.current.mutate());
  await waitFor(() => expect(token.asked()).toBe(1));

  unmount();
  token.letItGo();

  await waitFor(() =>
    expect(requests.getMutationCache().getAll()[0]?.state.error).toBeInstanceOf(ActionTakenBack),
  );
  expect(changes.count).toBe(0);
  expect(askOnce('sign-in')).toBe(true);
});

it('does not send an action that waits for the network once its page is left', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const { result, unmount } = aPageWithAnAction(requests);
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  unmount();
  onlineManager.setOnline(true);
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(changes.count).toBe(0);
  expect(requests.getMutationCache().getAll()).toEqual([]);
});

it('keeps a waiting action while its page is drawn again', async () => {
  const changes = theServerCountsTheChanges();
  const { result, rerender } = aPageWithAnAction();
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  rerender();
  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

// The router of the application: the code of the other pages never comes, so the page left stays on the screen.
function aRouter() {
  const neverComes = () => new Promise<never>(() => {});
  const router = createMemoryRouter(
    [
      { path: '/sign-in', Component: () => null },
      { path: '/lessons', lazy: neverComes },
      { path: '/students', lazy: neverComes },
      { path: '/today', Component: () => null },
    ],
    { initialEntries: ['/sign-in'] },
  );
  const forget = hearOfEveryLeaving(router);
  return {
    router,
    forget,
    goes: (to: string) => act(() => void router.navigate(to)),
    close: () => {
      forget();
      router.dispose();
    },
  };
}

it('opens the form of an action taken back, and only then, each time another page is chosen', async () => {
  const token = anAnswerHeldBack();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  server.use(
    http.get('/api/v1/languages', async () => {
      await token.held();
      return HttpResponse.json([]);
    }),
  );
  const { goes, close } = aRouter();
  const openTheForm = vi.fn();
  const { result, unmount } = aPageWithAnAction(newRequests(), openTheForm);
  goes('/lessons');
  expect(openTheForm).not.toHaveBeenCalled();

  act(() => result.current.mutate());
  await waitFor(() => expect(token.asked()).toBe(1));
  goes('/students');
  expect(openTheForm).toHaveBeenCalledTimes(1);

  act(() => result.current.mutate());
  goes('/today');
  expect(openTheForm).toHaveBeenCalledTimes(2);

  act(() => result.current.mutate());
  unmount();
  expect(openTheForm).toHaveBeenCalledTimes(2);
  token.letItGo();
  close();
});

it('takes nothing back while the user stays on the same page or gives up the way to another one', async () => {
  const changes = theServerCountsTheChanges();
  const { router, goes, close } = aRouter();
  const { result } = aPageWithAnAction();
  goes('/lessons');
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  goes('/sign-in#content');
  goes('/sign-in?step=2');
  // A change of the router that chooses no page.
  await act(() => router.revalidate());
  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
  close();
});

it('takes back nothing asked while the next page is loading until another one is chosen or it opens', async () => {
  const changes = theServerCountsTheChanges();
  const { router, goes, close } = aRouter();
  const openTheForm = vi.fn();
  const { result } = aPageWithAnAction(newRequests(), openTheForm);
  goes('/lessons');
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  // The router tells of itself again, and the page chosen is the same.
  act(() => void router.revalidate());

  expect(openTheForm).not.toHaveBeenCalled();
  goes('/today');
  expect(openTheForm).toHaveBeenCalledTimes(1);
  onlineManager.setOnline(true);
  expect(changes.count).toBe(0);
  close();
});

it('takes back nothing on the way to a place of a page opened after another one', async () => {
  const changes = theServerCountsTheChanges();
  const { router, goes, close } = aRouter();
  goes('/today');
  await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
  const { result } = aPageWithAnAction();
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  goes('/today#content');
  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
  close();
});

it('opens the form also when its waiting action was of the session before', async () => {
  const { goes, close } = aRouter();
  const openTheForm = vi.fn();
  const { result } = aPageWithAnAction(newRequests(), openTheForm);
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));
  startAnotherSession();

  goes('/lessons');

  expect(openTheForm).toHaveBeenCalledTimes(1);
  close();
});

it('takes a waiting action back on the way to the next page, while the page left is still open', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const { goes, close } = aRouter();
  const { result } = aPageWithAnAction(requests);
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  goes('/lessons');
  close();
  onlineManager.setOnline(true);
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(changes.count).toBe(0);
  expect(requests.getMutationCache().getAll()).toEqual([]);
});

it('leaves alone what waits for the network and is no action of a user', async () => {
  const requests = newRequests();
  const { unmount } = aPageWithAnAction(requests);
  const other = renderHook(() => useMutation({ mutationFn: () => Promise.resolve('sent') }), {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  onlineManager.setOnline(false);
  act(() => other.result.current.mutate());
  await waitFor(() => expect(other.result.current.isPaused).toBe(true));

  unmount();
  onlineManager.setOnline(true);

  await waitFor(() => expect(other.result.current.data).toBe('sent'));
});

it('sends what was pressed before anything was known of the user', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const { result } = renderHook(
    () =>
      useMutation(
        owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'name',
          saved: ({ displayName }) => displayName,
        }),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  requests.setQueryData(ME_KEY, teacher);

  act(() => onlineManager.setOnline(true));

  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('passes on the refusal with its pause as the server gave it', async () => {
  theServerCountsTheChanges();
  server.use(
    http.patch(PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '120' },
      }),
    ),
  );
  const { result } = anAction();

  act(() => result.current.mutate('Anna'));

  await waitFor(() =>
    expect(result.current.error).toMatchObject({ status: 429, retryAfterSeconds: 120 }),
  );
});

it('takes no pause from a failure that is no answer of the server', async () => {
  theServerCountsTheChanges();
  const requests = newRequests();
  const { result } = renderHook(
    () => useMutation(owned(() => Promise.reject(new Error('no answer')), { action: 'sign-in' })),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  act(() => result.current.mutate());

  await waitFor(() => expect(result.current.error).toMatchObject({ message: 'no answer' }));
  const { result: shown } = renderHook(() => useShownRefusal('sign-in'));
  expect(shown.current).toMatchObject({ refusal: null, waiting: false });
});

it('takes back nothing of a page closed before', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  aPageWithAnAction(requests).unmount();
  const later = renderHook(
    () =>
      useMutation(
        owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'sign-in',
        }),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  onlineManager.setOnline(false);
  act(() => later.result.current.mutate());
  await waitFor(() => expect(later.result.current.isPaused).toBe(true));

  const { goes, close } = aRouter();
  goes('/lessons');
  close();
  onlineManager.setOnline(true);

  await waitFor(() => expect(later.result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('tells no failure and keeps no pause of the token for an action taken back meanwhile', async () => {
  const token = anAnswerHeldBack();
  document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  server.use(
    http.get('/api/v1/languages', async () => {
      await token.held();
      return HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '120' },
      });
    }),
  );
  const requests = newRequests();
  const { result, unmount } = aPageWithAnAction(requests);
  act(() => result.current.mutate());
  await waitFor(() => expect(token.asked()).toBe(1));

  unmount();
  token.letItGo();

  await waitFor(() =>
    expect(requests.getMutationCache().getAll()[0]?.state.error).toBeInstanceOf(ActionTakenBack),
  );
  const { result: shown } = renderHook(() => useShownRefusal('sign-in'));
  expect(shown.current.waiting).toBe(false);
});

it('tells the failure of an action sent already also when another user has asked for the same one since', async () => {
  const answer = anAnswerHeldBack();
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  server.use(
    http.patch(PATH, async () => {
      await answer.held();
      return HttpResponse.json(problem(409, 'a.refusal'), { status: 409 });
    }),
  );
  const { result } = renderHook(
    () =>
      useMutation(
        owned(
          (_: void, asked) =>
            request<void>(PATH, { method: 'PATCH' }, { ...asked, keptAfterAChange: true }),
          { action: 'sign-in', resultKeptAfterAChange: true },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );
  act(() => result.current.mutate());
  await waitFor(() => expect(answer.asked()).toBe(1));
  startAnotherSession();
  askOnce('sign-in');

  answer.letItGo();

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(isActionTakenBack(result.current.error)).toBe(false);
});

it('gives a failure that is not an answer of the server as it is', async () => {
  const failure = new Error('A mistake of the code.');
  const { result } = renderHook(
    () => useMutation(owned(() => Promise.reject(failure), { action: 'sign-in' })),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );

  await act(() => result.current.mutateAsync().catch(() => undefined));

  await waitFor(() => expect(result.current.error).toBe(failure));
});

it('names the action by what is sent when the action depends on it', async () => {
  theServerCountsTheChanges();
  const key = (link: string) => ofTheLink('password-reset', link);
  const { result } = renderHook(
    () => ({
      send: useMutation(
        owned((_: string, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: key,
        }),
      ),
      first: useResultOfTheLink('password-reset', 'first'),
      second: useResultOfTheLink('password-reset', 'second'),
    }),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );

  await act(() => result.current.send.mutateAsync('first'));

  expect(result.current.first?.step).toBe('sent');
  expect(result.current.second).toBeNull();
});

it('lets an action already on its way finish when its page is left', async () => {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let received = 0;
  server.use(
    http.patch(PATH, async () => {
      received += 1;
      await untilLetGo;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  const { result, unmount } = aPageWithAnAction(requests);
  act(() => result.current.mutate());
  await waitFor(() => expect(received).toBe(1));

  unmount();
  letItGo();

  await waitFor(() =>
    expect(requests.getMutationCache().getAll()[0]?.state.status).toBe('success'),
  );
});

it('leaves waiting actions of other pages alone when a page is left', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const other = renderHook(
    () =>
      useMutation({
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'name',
        }),
      }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const page = aPageWithAnAction(requests);
  onlineManager.setOnline(false);
  act(() => other.result.current.mutate());
  await waitFor(() => expect(other.result.current.isPaused).toBe(true));

  page.unmount();
  onlineManager.setOnline(true);

  await waitFor(() => expect(other.result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('asks nothing for a user who has changed while the action waited, in a tab that cannot hear the other tabs', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  const me = theServerKnows(teacher);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  modules.request.startAnotherSession();
  onlineManager.setOnline(true);

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(me.asked()).toBe(0);
  expect(changes.count).toBe(0);
});

it('leaves a waiting action of another page alone when a page is left', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const another = renderHook(
    () =>
      useMutation(
        owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'leaving-a-group',
        }),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const page = aPageWithAnAction(requests);
  onlineManager.setOnline(false);
  act(() => another.result.current.mutate());
  await waitFor(() => expect(another.result.current.isPaused).toBe(true));

  page.unmount();
  onlineManager.setOnline(true);

  await waitFor(() => expect(another.result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('does not send a waiting action of a page that has become another page', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const { result, rerender } = renderHook(
    ({ link }) => {
      const action = ofTheLink('password-reset', link);
      useNotSentAfterLeaving(action, () => {});
      return useMutation({
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), { action }),
      });
    },
    {
      initialProps: { link: 'first' },
      wrapper: ({ children }) => withRequests(children, requests),
    },
  );
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  rerender({ link: 'second' });
  onlineManager.setOnline(true);
  await new Promise((resolve) => setTimeout(resolve, 20));

  expect(changes.count).toBe(0);
});

// An action that the server refuses, and that waits for something more before it gives the refusal.
function aRefusedAction(settings: { resultKeptAfterAChange?: boolean }, meanwhile: () => void) {
  server.use(
    http.patch(PATH, () =>
      HttpResponse.json({ code: 'a.refusal', requestId: 'r' }, { status: 409 }),
    ),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  const onError = vi.fn();
  const view = renderHook(
    () =>
      useMutation({
        ...owned(
          async (_: void, asked) => {
            try {
              await request<void>(PATH, { method: 'PATCH' }, asked);
            } catch (error) {
              meanwhile();
              throw error;
            }
          },
          { action: 'name', ...settings },
        ),
        onError,
      }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  return { ...view, onError };
}

it('gives a refusal that comes after the user has changed as an answer of an earlier session', async () => {
  const { result, onError } = aRefusedAction({}, startAnotherSession);

  await act(() => result.current.mutateAsync().catch(() => undefined));

  expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(AnswerOfAnEarlierSession);
});

it('gives the refusal itself when the user is the same', async () => {
  const { result, onError } = aRefusedAction({}, () => {});

  await act(() => result.current.mutateAsync().catch(() => undefined));

  expect(onError.mock.calls[0]?.[0]).not.toBeInstanceOf(AnswerOfAnEarlierSession);
});

it('gives the refusal of an action whose result is kept, also after the user has changed', async () => {
  const { result, onError } = aRefusedAction({ resultKeptAfterAChange: true }, startAnotherSession);

  await act(() => result.current.mutateAsync().catch(() => undefined));

  expect(onError.mock.calls[0]?.[0]).not.toBeInstanceOf(AnswerOfAnEarlierSession);
});

it('asks who is signed in again before a second try after the token was refused, and sends nothing for another user', async () => {
  const modules = await aTabThatHearsNothing();
  let tries = 0;
  server.use(
    http.patch(PATH, () => {
      tries += 1;
      return HttpResponse.json({ code: 'auth.csrf', requestId: 'r' }, { status: 403 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=refused; Path=/';
  let whoAmI = 0;
  server.use(
    http.get(ME_PATH, () => {
      whoAmI += 1;
      return HttpResponse.json(whoAmI === 1 ? teacher : { ...teacher, email: 'bob@example.com' });
    }),
  );
  const requests = newRequests();
  requests.setQueryData(ME_KEY, teacher);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned(
          (_: void, asked) => modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
          { action: 'time-zone' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  const error = await act(() => result.current.mutateAsync().catch((failure: unknown) => failure));

  expect(error).toBeInstanceOf(modules.request.AnswerOfAnEarlierSession);
  expect(whoAmI).toBe(2);
  expect(tries).toBe(1);
});

// The server refuses the token of the first try, and the new token comes only when the test lets it.
describe('an action whose token the server has refused', () => {
  function theFirstTokenIsRefused() {
    const answer = anAnswerHeldBack();
    const token = anAnswerHeldBack();
    let tries = 0;
    server.use(
      http.patch(PATH, async () => {
        tries += 1;
        if (tries > 1) {
          return new HttpResponse(null, { status: 204 });
        }
        await answer.held();
        return HttpResponse.json(problem(403, 'auth.csrf'), { status: 403 });
      }),
      http.get('/api/v1/languages', async () => {
        await token.held();
        document.cookie = 'XSRF-TOKEN=a-new-token; Path=/';
        return HttpResponse.json([]);
      }),
    );
    document.cookie = 'XSRF-TOKEN=refused; Path=/';
    return { answer, token, tries: () => tries };
  }

  async function sentAndNotAnswered(refused: ReturnType<typeof theFirstTokenIsRefused>) {
    const requests = newRequests();
    const page = aPageWithAnAction(requests);
    act(() => page.result.current.mutate());
    await waitFor(() => expect(refused.answer.asked()).toBe(1));
    return {
      ...page,
      ends: () =>
        waitFor(() =>
          expect(requests.getMutationCache().getAll()[0]?.state.status).not.toBe('pending'),
        ),
      error: () => requests.getMutationCache().getAll()[0]?.state.error,
    };
  }

  it('waits again until it goes with the new one', async () => {
    const refused = theFirstTokenIsRefused();
    const { ends, error } = await sentAndNotAnswered(refused);
    const { result } = renderHook(() => useSentAlready('sign-in'));
    expect(result.current).toBe(true);

    act(refused.answer.letItGo);
    await waitFor(() => expect(refused.token.asked()).toBe(1));
    expect(result.current).toBe(false);
    expect(isOnItsWay('sign-in')).toBe(true);
    refused.token.letItGo();

    await ends();
    expect(error()).toBeNull();
    expect(refused.tries()).toBe(2);
  });

  it('is not sent again, and asks for no new token, when its page was left before the refusal', async () => {
    const refused = theFirstTokenIsRefused();
    const { unmount, ends, error } = await sentAndNotAnswered(refused);
    unmount();

    refused.answer.letItGo();

    // It ends although the new token would never come.
    await ends();
    expect(error()).toBeInstanceOf(ActionTakenBack);
    expect(isOnItsWay('sign-in')).toBe(false);
    expect(refused.token.asked()).toBe(0);
    expect(refused.tries()).toBe(1);
  });

  it('is not sent again when its page was left while the new token is asked for', async () => {
    const refused = theFirstTokenIsRefused();
    const { unmount, ends, error } = await sentAndNotAnswered(refused);
    act(refused.answer.letItGo);
    await waitFor(() => expect(refused.token.asked()).toBe(1));

    unmount();

    expect(isOnItsWay('sign-in')).toBe(false);
    refused.token.letItGo();
    await ends();
    expect(error()).toBeInstanceOf(ActionTakenBack);
    expect(refused.tries()).toBe(1);
  });
});

it('keeps the pause of the action when the action fails without an answer of the server', async () => {
  rememberThePause('sign-in', { code: 'auth.too-many-attempts', waitSeconds: 60 });
  server.use(http.patch(PATH, () => HttpResponse.error()));
  const requests = newRequests();
  const { result } = aPageWithAnAction(requests);

  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(renderHook(() => useShownRefusal('sign-in')).result.current.waiting).toBe(true);
});

// The form of the name on the screen, and what the messages know it by.
function theFormOpened(then: (opened: { unmount: () => void }) => void = () => {}): symbol {
  const opened = renderHook(() => useShownRefusal('name'));
  const form = formOf('name');
  then(opened);
  return form as symbol;
}

it('leaves a refusal to the form when the user has given up the way to another page', () => {
  const { goes, close } = aRouter();
  const form = theFormOpened();
  const { show } = useToasts.getState();
  goes('/lessons');
  show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });
  show('errors.server', undefined, null, { action: 'name' });
  show('errors.unexpected', undefined, null, { action: 'sign-in', text: () => 'Sign in: no.' });

  goes('/sign-in');

  // The failure of the server is not shown by the form.
  expect(useToasts.getState().toasts.map(({ message }) => message)).toEqual([
    'errors.server',
    'errors.unexpected',
  ]);
  close();
});

it('keeps the refusal of a form that was left for another page', async () => {
  const { router, goes, close } = aRouter();
  const form = theFormOpened();
  goes('/lessons');
  useToasts
    .getState()
    .show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });

  goes('/today');
  await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
  goes('/today#content');

  expect(useToasts.getState().toasts.map(({ action }) => action)).toEqual(['name']);
  close();
});

it('forgets the refusals of no form that has closed', () => {
  const { goes, close } = aRouter();
  const form = theFormOpened(({ unmount }) => unmount());
  goes('/lessons');
  useToasts
    .getState()
    .show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });

  goes('/sign-in');

  expect(useToasts.getState().toasts).toHaveLength(1);
  close();
});

it('knows a page left by its address, which the screen may follow later', async () => {
  expect(hasLeft('/anything')).toBe(false);
  const { router, goes, close } = aRouter();
  expect([hasLeft('/sign-in'), hasLeft('/today')]).toEqual([false, true]);

  goes('/today');
  await waitFor(() => expect(router.state.location.pathname).toBe('/today'));

  expect([hasLeft('/sign-in'), hasLeft('/today')]).toEqual([true, false]);
  expect([hasLeft('/today/'), hasLeft(null)]).toEqual([false, true]);
  goes('/lessons');
  expect(hasLeft('/today')).toBe(true);
  close();
});

it('leaves a refusal to the form come back to before the next page was drawn', async () => {
  const { router, goes, close } = aRouter();
  const form = theFormOpened();
  goes('/today');
  await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
  useToasts
    .getState()
    .show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });
  expect(useToasts.getState().toasts).toHaveLength(1);

  goes('/sign-in');

  await waitFor(() => expect(useToasts.getState().toasts).toEqual([]));
  close();
});

it('closes nothing by Cancel when the action has gone, and forgets one that waits', async () => {
  theServerCountsTheChanges();
  const forget = vi.fn();
  const { result } = renderHook(
    () => ({
      action: useMutation(
        owned((_: void, asked) => request<void>(PATH, { method: 'PATCH', body: '{}' }, asked), {
          action: 'name',
        }),
      ),
      cancel: useCancelNotSent('name', forget),
    }),
    { wrapper: ({ children }) => withRequests(children) },
  );
  act(() => result.current.cancel());
  expect(forget).not.toHaveBeenCalled();

  onlineManager.setOnline(false);
  act(() => result.current.action.mutate());
  await waitFor(() => expect(result.current.action.isPaused).toBe(true));
  act(() => result.current.cancel());

  expect(forget).toHaveBeenCalledOnce();
});

describe('another spelling of the address of the same page', () => {
  it('neither takes back what waits for the network nor counts as leaving', async () => {
    const changes = theServerCountsTheChanges();
    const { goes, close } = aRouter();
    const { result } = aPageWithAnAction();
    onlineManager.setOnline(false);
    act(() => result.current.mutate());
    await waitFor(() => expect(result.current.isPaused).toBe(true));

    goes('/Sign-In/');
    expect(hasLeft('/sign-in')).toBe(false);
    onlineManager.setOnline(true);

    await waitFor(() => expect(changes.count).toBe(1));
    close();
  });

  it('brings the user back to the form, which shows its refusal itself', async () => {
    const { router, goes, close } = aRouter();
    const form = theFormOpened();
    goes('/today');
    await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
    useToasts
      .getState()
      .show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });

    goes('/sign-in/');

    await waitFor(() => expect(useToasts.getState().toasts).toEqual([]));
    close();
  });
});

it('keeps the refusal while the user, not arrived yet, chooses one more page', () => {
  const { goes, close } = aRouter();
  const form = theFormOpened();
  goes('/lessons');
  useToasts
    .getState()
    .show('errors.unexpected', undefined, null, { action: 'name', shownByTheForm: form });

  goes('/students');

  expect(useToasts.getState().toasts).toHaveLength(1);
  close();
});

it('knows where the user goes before the page has come, and nothing once the router is not heard', async () => {
  const { router, goes, forget, close } = aRouter();
  const { result: chosen } = renderHook(() => useChosenAddress());
  expect([openAddress(), chosen.current]).toEqual(['/sign-in', '/sign-in']);

  act(() => {
    goes('/lessons');
  });

  expect([openAddress(), chosen.current]).toEqual(['/sign-in', '/lessons']);
  act(() => forget());
  expect([openAddress(), chosen.current]).toEqual([null, null]);
  expect(hasLeft('/sign-in')).toBe(false);
  goes('/today');
  await waitFor(() => expect(router.state.location.pathname).toBe('/today'));
  expect([openAddress(), chosen.current]).toEqual([null, null]);
  close();
});

it('does not compile for an action whose name is left out or is nothing', () => {
  const run = () => Promise.resolve();

  // @ts-expect-error The settings of an action name it.
  owned(run, {});
  // @ts-expect-error A name that is nothing is no name.
  const { mutationFn } = owned(run, { action: undefined });

  expect(mutationFn).toBeTypeOf('function');
});
