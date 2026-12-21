import { useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { server } from '../testing/server';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import {
  ActionTakenBack,
  askOnce,
  forgetWhatIsOnItsWay,
  goingOut,
  isActionTakenBack,
  numberOf,
  takeBack,
  useChoiceOnItsWay,
  useOnItsWay,
  useSentAlready,
} from './oneAtATime';
import { owned } from './owner';
import { request, startAnotherSession } from './request';

const PATH = '/api/v1/things';

function aSender(held: () => Promise<void>) {
  let sent = 0;
  server.use(
    http.post(PATH, async () => {
      sent += 1;
      if (sent === 1) {
        await held();
      }
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  return () => sent;
}

function useTheSending() {
  return {
    send: useMutation(
      owned((_: void, asked) => request<void>(PATH, { method: 'POST' }, asked), {
        action: 'name',
      }),
    ),
    onItsWay: useOnItsWay('name'),
    sentAlready: useSentAlready('name'),
  };
}

it('lets an action be asked for once until its answer comes', () => {
  const { result } = renderHook(() => useOnItsWay('confirmation-letter'));

  act(() => {
    expect(askOnce('confirmation-letter')).toBe(true);
    expect(askOnce('confirmation-letter')).toBe(false);
    expect(askOnce('leaving-a-group')).toBe(true);
  });

  expect(result.current).toBe(true);
});

it('frees the action when its answer comes, and shows that it is on its way and sent meanwhile', async () => {
  const answer = anAnswerHeldBack();
  const sent = aSender(answer.held);
  const { result } = renderHook(useTheSending, {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });

  act(() => {
    if (askOnce('name')) {
      result.current.send.mutate();
    }
  });
  expect(result.current.onItsWay).toBe(true);
  await waitFor(() => expect(sent()).toBe(1));
  expect(result.current.sentAlready).toBe(true);
  answer.letItGo();

  await waitFor(() => expect(result.current.onItsWay).toBe(false));
  expect(result.current.sentAlready).toBe(false);
  expect(askOnce('name')).toBe(true);
});

it('holds the action also when it was sent without a press', async () => {
  const answer = anAnswerHeldBack();
  aSender(answer.held);
  const { result } = renderHook(useTheSending, {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });

  act(() => result.current.send.mutate());

  await waitFor(() => expect(result.current.onItsWay).toBe(true));
  expect(askOnce('name')).toBe(false);
  answer.letItGo();
  await waitFor(() => expect(result.current.onItsWay).toBe(false));
});

it('sends nothing for an action taken back before it went, and tells nothing of it', async () => {
  const token = anAnswerHeldBack();
  let sent = 0;
  server.use(
    http.get('/api/v1/languages', async () => {
      await token.held();
      document.cookie = 'XSRF-TOKEN=a-token; Path=/';
      return HttpResponse.json([]);
    }),
    http.post(PATH, () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const { result } = renderHook(useTheSending, {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });
  act(() => {
    askOnce('name');
    result.current.send.mutate();
  });

  act(() => takeBack('name'));
  expect(result.current.onItsWay).toBe(false);
  token.letItGo();

  await waitFor(() => expect(result.current.send.isError).toBe(true));
  expect(isActionTakenBack(result.current.send.error)).toBe(true);
  expect(sent).toBe(0);
  expect(askOnce('name')).toBe(true);
});

it('keeps an action sent already when it is taken back: its answer is still waited for', async () => {
  const answer = anAnswerHeldBack();
  const sent = aSender(answer.held);
  const { result } = renderHook(useTheSending, {
    wrapper: ({ children }) => withRequests(children, newRequests()),
  });
  act(() => {
    askOnce('name');
    result.current.send.mutate();
  });
  await waitFor(() => expect(sent()).toBe(1));

  act(() => takeBack('name'));

  expect(result.current.onItsWay).toBe(true);
  answer.letItGo();
  await waitFor(() => expect(result.current.send.isSuccess).toBe(true));
});

it('lets only the action of its own number go out', () => {
  askOnce('name');
  const number = numberOf('name');

  expect(() => goingOut('name', Symbol('name'))).toThrow(ActionTakenBack);
  expect(() => goingOut('time-zone', number)).toThrow(ActionTakenBack);
  goingOut('name', number);
  goingOut('name', number);
  expect(isActionTakenBack(new Error('another'))).toBe(false);
});

it('gives each action its own number, also when another action was asked for after it', () => {
  askOnce('name');
  askOnce('email');

  const name = numberOf('name');

  expect(name).not.toBe(numberOf('email'));
  expect(() => goingOut('name', name)).not.toThrow();
});

it('names the action taken back in the log', () => {
  const error = new ActionTakenBack();

  expect(error.name).toBe('ActionTakenBack');
  expect(error.message).toBe('The action was taken back before it was sent.');
});

it('shows the choice on its way until it is answered', () => {
  const { result } = renderHook(() => useChoiceOnItsWay('statistics-consent'));
  expect(result.current).toBeNull();

  act(() => {
    askOnce('statistics-consent', true);
  });

  expect(result.current).toEqual({ value: true });
});

it('does not hold the next user with an action of the user before', () => {
  askOnce('confirmation-letter', 'of the user before');

  startAnotherSession();
  const { result } = renderHook(() => ({
    onItsWay: useOnItsWay('confirmation-letter'),
    choice: useChoiceOnItsWay('confirmation-letter'),
    sent: useSentAlready('confirmation-letter'),
  }));

  expect(result.current).toEqual({ onItsWay: false, choice: null, sent: false });
  takeBack('confirmation-letter');
  expect(askOnce('confirmation-letter')).toBe(true);
});

it('forgets every action on its way', () => {
  askOnce('leaving-a-group');

  forgetWhatIsOnItsWay();

  expect(askOnce('leaving-a-group')).toBe(true);
});

it('does not free the action of the user there is now when an action of the user before is answered', async () => {
  const answer = anAnswerHeldBack();
  const sent = aSender(answer.held);
  const { result } = renderHook(
    () =>
      useMutation(
        owned(
          (_: void, asked) =>
            request<void>(PATH, { method: 'POST' }, { ...asked, keptAfterAChange: true }),
          { resultKeptAfterAChange: true, action: 'name' },
        ),
      ),
    { wrapper: ({ children }) => withRequests(children, newRequests()) },
  );
  act(() => {
    askOnce('name');
    result.current.mutate();
  });
  await waitFor(() => expect(sent()).toBe(1));
  startAnotherSession();
  expect(askOnce('name')).toBe(true);

  answer.letItGo();
  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(askOnce('name')).toBe(false);
});
