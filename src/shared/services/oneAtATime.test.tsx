import { useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { server } from '../testing/server';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import { answered, askOnce, forgetWhatIsOnItsWay, useOnItsWay } from './oneAtATime';
import { owned } from './owner';
import { request, startAnotherSession } from './request';

const PATH = '/api/v1/things';

it('lets an action be asked for once until its answer comes', () => {
  const { result } = renderHook(() => useOnItsWay('confirmation-letter'));

  expect(askOnce('confirmation-letter')).toBe(true);
  expect(askOnce('confirmation-letter')).toBe(false);
  expect(askOnce('leaving-a-group')).toBe(true);
  expect(result.current).toBe(false);
});

it('frees the action when its answer comes, and shows that it is on its way meanwhile', async () => {
  const answer = anAnswerHeldBack();
  server.use(
    http.post(PATH, async () => {
      await answer.held();
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const { result } = renderHook(
    () => ({
      send: useMutation({
        ...owned((_: void, asked) => request<void>(PATH, { method: 'POST' }, asked)),
        onSettled: (_data, _error, _variables, _result, context) =>
          answered('confirmation-letter', context),
      }),
      onItsWay: useOnItsWay('confirmation-letter'),
    }),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );

  act(() => {
    if (askOnce('confirmation-letter')) {
      result.current.send.mutate();
    }
  });
  expect(result.current.onItsWay).toBe(true);
  answer.letItGo();

  await waitFor(() => expect(result.current.onItsWay).toBe(false));
  expect(askOnce('confirmation-letter')).toBe(true);
});

it('does not hold the next user with an action of the user before', () => {
  askOnce('confirmation-letter');

  startAnotherSession();
  const { result } = renderHook(() => useOnItsWay('confirmation-letter'));

  expect(result.current).toBe(false);
  expect(askOnce('confirmation-letter')).toBe(true);
});

it('forgets every action on its way', () => {
  askOnce('leaving-a-group');

  forgetWhatIsOnItsWay();

  expect(askOnce('leaving-a-group')).toBe(true);
});

it('does not free the action of the user there is now when an action of the user before is answered', async () => {
  const answer = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http.post(PATH, async () => {
      sent += 1;
      if (sent === 1) {
        await answer.held();
      }
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const { result } = renderHook(
    () =>
      useMutation({
        ...owned(
          (_: void, asked) =>
            request<void>(PATH, { method: 'POST' }, { ...asked, keptAfterAChange: true }),
          { resultKeptAfterAChange: true },
        ),
        onSettled: (_data, _error, _variables, _result, context) =>
          answered('confirmation-letter', context),
      }),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );
  act(() => {
    askOnce('confirmation-letter');
    result.current.mutate();
  });
  await waitFor(() => expect(sent).toBe(1));
  startAnotherSession();
  expect(askOnce('confirmation-letter')).toBe(true);

  answer.letItGo();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(askOnce('confirmation-letter')).toBe(false);
});
