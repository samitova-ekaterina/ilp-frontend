import { onlineManager, useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it, vi } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, server, teacher } from '../testing/server';
import { ME_KEY } from './me';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { ActionTakenBack, askOnce } from './oneAtATime';
import { owned, useNotSentAfterLeaving } from './owner';
import { AnswerOfAnEarlierSession, request, startAnotherSession } from './request';
import { rememberThePause, useShownRefusal } from './shownRefusal';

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
        ...owned(async (name: string, asked) => {
          await request<void>(PATH, { method: 'PATCH', body: JSON.stringify({ name }) }, asked);
          after();
          return name;
        }, settings),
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
          { resultKeptAfterAChange: true },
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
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

const WAITING_KEY = ['waiting-action'];

function aPageWithAnAction(requests = newRequests()) {
  return renderHook(
    () => {
      useNotSentAfterLeaving(WAITING_KEY, 'sign-in');
      return useMutation({
        mutationKey: WAITING_KEY,
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked), {
          action: 'sign-in',
        }),
      });
    },
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
}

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
        mutationKey: ['another-action'],
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked)),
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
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

it('leaves a waiting action whose name only begins as the name of the left page', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const longer = renderHook(
    () =>
      useMutation({
        mutationKey: [...WAITING_KEY, 'and more'],
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked)),
      }),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
  const page = aPageWithAnAction(requests);
  onlineManager.setOnline(false);
  act(() => longer.result.current.mutate());
  await waitFor(() => expect(longer.result.current.isPaused).toBe(true));

  page.unmount();
  onlineManager.setOnline(true);

  await waitFor(() => expect(longer.result.current.isSuccess).toBe(true));
  expect(changes.count).toBe(1);
});

it('does not send a waiting action of a page that has become another page', async () => {
  const changes = theServerCountsTheChanges();
  const requests = newRequests();
  const { result, rerender } = renderHook(
    ({ key }) => {
      useNotSentAfterLeaving(key, 'sign-in');
      return useMutation({
        mutationKey: key,
        ...owned((_: void, asked) => request<void>(PATH, { method: 'PATCH' }, asked)),
      });
    },
    {
      initialProps: { key: WAITING_KEY },
      wrapper: ({ children }) => withRequests(children, requests),
    },
  );
  onlineManager.setOnline(false);
  act(() => result.current.mutate());
  await waitFor(() => expect(result.current.isPaused).toBe(true));

  rerender({ key: ['another-page'] });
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
        ...owned(async (_: void, asked) => {
          try {
            await request<void>(PATH, { method: 'PATCH' }, asked);
          } catch (error) {
            meanwhile();
            throw error;
          }
        }, settings),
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
        modules.owner.owned((_: void, asked) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, asked),
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  const error = await act(() => result.current.mutateAsync().catch((failure: unknown) => failure));

  expect(error).toBeInstanceOf(modules.request.AnswerOfAnEarlierSession);
  expect(whoAmI).toBe(2);
  expect(tries).toBe(1);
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
