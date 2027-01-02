import { useMutation } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { newRequests, withRequests } from '../testing/render';
import { server } from '../testing/server';
import { anAnswerHeldBack } from '../testing/heldAnswer';
import {
  ActionTakenBack,
  answered,
  askOnce,
  backToWaiting,
  carryIntoTheNewSession,
  endTheLink,
  failTheLink,
  forgetTheActions,
  goingOut,
  holdBack,
  isActionTakenBack,
  isAnyOnItsWay,
  isAskedFor,
  isOnItsWay,
  isTakenBack,
  linkOnItsWay,
  numberOf,
  ofTheLink,
  sayThatTheUserIsStillSignedIn,
  takeBack,
  useAnyOnItsWay,
  useChoiceOnItsWay,
  useOnItsWay,
  useResultOfTheLink,
  useSentAlready,
} from './actions';
import { owned } from './owner';
import { AnswerOfAnEarlierSession, request, startAnotherSession } from './request';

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

it('tells of several actions whether any of them is on its way', () => {
  const { result } = renderHook(() => useAnyOnItsWay(['name', 'email']));
  expect(isAnyOnItsWay(['name', 'email'])).toBe(false);

  act(() => void askOnce('password'));
  expect(result.current).toBe(false);
  act(() => void askOnce('email'));

  expect(result.current).toBe(true);
  expect(isAnyOnItsWay(['name', 'email'])).toBe(true);
  expect(isAnyOnItsWay(['name'])).toBe(false);
  act(() => answered('email', numberOf('email')));
  expect(result.current).toBe(false);
});

it('gives the request the number of the press, and a new number once the action was taken back', () => {
  askOnce('sign-out');
  const pressed = numberOf('sign-out');

  expect(numberOf('sign-out')).toBe(pressed);
  expect(isTakenBack('sign-out', pressed)).toBe(false);
  takeBack('sign-out');
  expect(isTakenBack('sign-out', pressed)).toBe(true);
  expect(numberOf('sign-out')).not.toBe(pressed);
});

it('names the link of the same letter until its answer comes, for a link of the same kind only', () => {
  const first = ofTheLink('email-confirmation', 'first');
  const second = ofTheLink('email-confirmation', 'second');
  askOnce(first, 'a-value');
  askOnce(second, 'another-value');

  expect(linkOnItsWay('email-confirmation', 'a-value')).toBe('first');
  expect(linkOnItsWay('email-confirmation', 'another-value')).toBe('second');
  expect(linkOnItsWay('email-confirmation', 'an-unknown-value')).toBeNull();
  expect(linkOnItsWay('password-reset', 'a-value')).toBeNull();
  goingOut(first, numberOf(first));
  expect(linkOnItsWay('email-confirmation', 'a-value')).toBe('first');

  endTheLink(first, numberOf(first));
  failTheLink(second, numberOf(second), new Error('no answer'));

  // The value is not kept any longer than the action is on its way.
  expect(linkOnItsWay('email-confirmation', 'a-value')).toBeNull();
  expect(linkOnItsWay('email-confirmation', 'another-value')).toBeNull();
});

it('keeps the record of a new asking when the one taken back before it ends late', () => {
  const link = ofTheLink('password-reset', 'the-link');
  askOnce(link);
  const taken = numberOf(link);
  takeBack(link);
  askOnce(link);
  const { result } = renderHook(() => useResultOfTheLink('password-reset', 'the-link'));

  act(() => failTheLink(link, taken, new Error('no token')));
  expect(result.current?.step).toBe('waiting');
  act(() => endTheLink(link, taken, true));
  expect(result.current).toMatchObject({ step: 'waiting', signedIn: null });

  act(() => endTheLink(link, numberOf(link), null));
  act(() => failTheLink(link, taken, new Error('no token')));
  expect(result.current).toMatchObject({ step: 'done', signedIn: null });
  act(() => sayThatTheUserIsStillSignedIn());
  expect(result.current).toMatchObject({ step: 'done', signedIn: true });
});

it('says that the user is still signed in also when the new password of a link was taken back', () => {
  const link = ofTheLink('password-reset', 'given-up');
  askOnce(link);
  takeBack(link);

  expect(sayThatTheUserIsStillSignedIn).not.toThrow();
});

it('names no link whose action waits since the user before, only one sent already', () => {
  const waiting = ofTheLink('email-confirmation', 'waiting');
  const sent = ofTheLink('email-confirmation', 'sent');
  // What is left of an action taken back names nothing.
  const taken = ofTheLink('email-confirmation', 'taken');
  askOnce(taken, 'a-value');
  takeBack(taken);
  askOnce(waiting, 'a-value');
  askOnce(sent, 'another-value');
  goingOut(sent, numberOf(sent));

  startAnotherSession();

  expect(linkOnItsWay('email-confirmation', 'a-value')).toBeNull();
  expect(linkOnItsWay('email-confirmation', 'another-value')).toBe('sent');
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

  forgetTheActions();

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

describe('an action by a link of a letter', () => {
  const FIRST = ofTheLink('password-reset', 'first');
  const SECOND = ofTheLink('password-reset', 'second');

  function theResults() {
    return renderHook(() => ({
      first: useResultOfTheLink('password-reset', 'first'),
      second: useResultOfTheLink('password-reset', 'second'),
      confirmation: useResultOfTheLink('email-confirmation', 'first'),
      none: useResultOfTheLink('password-reset', null),
    }));
  }

  it('has a record of its own for each link, from the asking to the result', () => {
    const { result } = theResults();
    expect(result.current.first).toBeNull();

    act(() => {
      expect(askOnce(FIRST)).toBe(true);
      expect(askOnce(FIRST)).toBe(false);
    });
    expect(result.current.first).toEqual({
      step: 'waiting',
      failure: null,
      signedIn: null,
      sameSession: true,
    });
    act(() => goingOut(FIRST, numberOf(FIRST)));
    expect(result.current.first?.step).toBe('sent');
    act(() => {
      endTheLink(FIRST, numberOf(FIRST), true);
      askOnce(SECOND);
    });

    expect(result.current.first).toMatchObject({ step: 'done', signedIn: true });
    expect(result.current.second?.step).toBe('waiting');
    expect(result.current.confirmation).toBeNull();
    expect(result.current.none).toBeNull();
  });

  it('keeps its result when the request is over, and can be asked again after a refusal', () => {
    const { result } = theResults();
    const refusal = new Error('The link has expired.');
    act(() => {
      askOnce(FIRST);
      const number = numberOf(FIRST);
      failTheLink(FIRST, numberOf(FIRST), refusal);
      answered(FIRST, number);
    });
    expect(result.current.first).toMatchObject({ step: 'failed', failure: refusal });

    act(() => {
      expect(askOnce(FIRST)).toBe(true);
    });

    expect(result.current.first).toMatchObject({ step: 'waiting', failure: null });
  });

  it('keeps the refusal itself when it came after a change of the user', () => {
    const { result } = theResults();
    const refusal = new Error('The link has expired.');

    act(() => {
      askOnce(FIRST);
      failTheLink(FIRST, numberOf(FIRST), new AnswerOfAnEarlierSession(refusal));
    });

    expect(result.current.first?.failure).toBe(refusal);
  });

  it('is of the link, not of the user: another user does not ask it again, and it is taken back all the same', () => {
    const { result, rerender } = theResults();
    act(() => {
      askOnce(FIRST);
    });

    startAnotherSession();
    rerender();

    expect(result.current.first).toMatchObject({ step: 'waiting', sameSession: false });
    expect(askOnce(FIRST)).toBe(false);
    act(() => takeBack(FIRST));
    expect(result.current.first).toBeNull();
  });

  it('gets no result once it has been taken back, and is not taken back once it is over', () => {
    const { result } = theResults();

    act(() => {
      askOnce(FIRST);
      const taken = numberOf(FIRST);
      takeBack(FIRST);
      failTheLink(FIRST, taken, new ActionTakenBack());
      endTheLink(FIRST, taken);
    });
    expect(result.current.first).toBeNull();
    act(() => {
      askOnce(FIRST);
      endTheLink(FIRST, numberOf(FIRST));
      takeBack(FIRST);
    });

    expect(result.current.first).toMatchObject({ step: 'done', signedIn: null });
  });
});

it('stays on its way in the session it has opened itself, and in no other', () => {
  askOnce('sign-in');
  askOnce('name');
  startAnotherSession();

  carryIntoTheNewSession('sign-in');

  expect(isOnItsWay('sign-in')).toBe(true);
  expect(isOnItsWay('name')).toBe(false);
});

it.each([
  ['done with the check failed', 'done', null, false, true],
  ['done with nobody signed in', 'done', false, false, false],
  ['refused', 'refused', null, false, null],
  ['done for the user before', 'done', null, true, null],
] as const)(
  'says that the user is still signed in only on a link %s',
  (_, end, signedIn, userChanged, said) => {
    const key = ofTheLink('password-reset', `a-link-${_}`);
    askOnce(key);
    if (end === 'done') {
      endTheLink(key, numberOf(key), signedIn);
    } else {
      failTheLink(key, numberOf(key), new Error('refused'));
    }
    if (userChanged) {
      startAnotherSession();
    }

    sayThatTheUserIsStillSignedIn();

    const { result } = renderHook(() => useResultOfTheLink('password-reset', `a-link-${_}`));
    expect(result.current?.signedIn ?? null).toBe(said);
  },
);

it('is held back only as it was asked: the same action asked anew meanwhile goes on', () => {
  askOnce('sign-out');
  const earlier = numberOf('sign-out');
  takeBack('sign-out');
  askOnce('sign-out');

  holdBack('sign-out', earlier);
  expect(isOnItsWay('sign-out')).toBe(true);

  holdBack('sign-out', numberOf('sign-out'));
  expect(isOnItsWay('sign-out')).toBe(false);
});

it('waits again after a refused token, and only the one asked last', () => {
  askOnce('name');
  const earlier = numberOf('name');
  takeBack('name');
  askOnce('name');
  const number = numberOf('name');
  goingOut('name', number);

  backToWaiting('name', earlier);
  expect(takeBack('name')).toBe(false);
  expect(isOnItsWay('name')).toBe(true);

  askOnce('time-zone');
  goingOut('time-zone', numberOf('time-zone'));
  backToWaiting('time-zone', numberOf('time-zone'));
  expect(takeBack('time-zone')).toBe(true);
});

it('is over with a refused token when it was given up after it had gone', () => {
  askOnce('name');
  const number = numberOf('name');
  goingOut('name', number);
  takeBack('name');

  backToWaiting('name', number);

  expect(isOnItsWay('name')).toBe(false);
  expect(isTakenBack('name', number)).toBe(true);
  // An action never asked for has nothing to wait again.
  backToWaiting('time-zone', number);
  expect(isAskedFor('time-zone')).toBe(false);
});
