import { onlineManager, useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it, vi } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { ME_PATH, server, teacher } from '../testing/server';
import { ME_KEY } from './me';
import { owned, useNotSentAfterLeaving } from './owner';
import { AnswerOfAnEarlierSession, request, startAnotherSession } from './request';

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
        ...owned(async (name: string, owner) => {
          await request<void>(PATH, { method: 'PATCH', body: JSON.stringify({ name }) }, { owner });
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
          async (_: void, owner) => {
            await request<void>(PATH, { method: 'PATCH' }, { owner, keptAfterAChange: true });
            return 'kept';
          },
          { resultKeptAfterAChange: true },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, requests) },
  );

  await expect(act(() => result.current.mutateAsync())).resolves.toBe('kept');
});

// A browser with neither the channel nor the storage: the tab cannot hear of a change of the user.
async function aTabThatHearsNothing() {
  vi.stubGlobal('BroadcastChannel', undefined);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('The storage is refused.');
  });
  return {
    owner: await import('./owner'),
    otherTabs: await import('./otherTabs'),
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
        modules.owner.owned((_: void, owner) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, { owner }),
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
        modules.owner.owned((_: void, owner) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, { owner }),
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

it('asks nothing before an action of a guest, also in a tab that cannot hear the other tabs', async () => {
  const modules = await aTabThatHearsNothing();
  const changes = theServerCountsTheChanges();
  const me = theServerKnows(teacher);
  const requests = newRequests();
  requests.setQueryData(ME_KEY, null);
  const { result } = renderHook(
    () =>
      useMutation(
        modules.owner.owned((_: void, owner) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, { owner }),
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
      useNotSentAfterLeaving(WAITING_KEY);
      return useMutation({
        mutationKey: WAITING_KEY,
        ...owned((_: void, owner) => request<void>(PATH, { method: 'PATCH' }, { owner })),
      });
    },
    { wrapper: ({ children }) => withRequests(children, requests) },
  );
}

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
        ...owned((_: void, owner) => request<void>(PATH, { method: 'PATCH' }, { owner })),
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
        modules.owner.owned((_: void, owner) =>
          modules.request.request<void>(PATH, { method: 'PATCH' }, { owner }),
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
        ...owned((_: void, owner) => request<void>(PATH, { method: 'PATCH' }, { owner })),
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
      useNotSentAfterLeaving(key);
      return useMutation({
        mutationKey: key,
        ...owned((_: void, owner) => request<void>(PATH, { method: 'PATCH' }, { owner })),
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
