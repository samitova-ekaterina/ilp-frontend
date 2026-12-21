import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import {
  endTheAttempt,
  failTheAttempt,
  forgetTheAttempts,
  startAnAttempt,
  useLastAttempt,
} from './letterAttempts';
import { AnswerOfAnEarlierSession, startAnotherSession } from './request';

// The link of every test is opened in this entry of the history, unless the test opens it elsewhere.
beforeEach(() => {
  window.history.replaceState({ key: 'the-page' }, '');
});

function theLast(place = 'the-page') {
  return renderHook(() => ({
    confirmation: useLastAttempt('email-confirmation', place),
    reset: useLastAttempt('password-reset', place),
  }));
}

it('has no attempt before a link is used', () => {
  const { result } = theLast();

  expect(result.current.confirmation).toBeNull();
});

it('shows an attempt on its way, then its result, for its own action only', () => {
  const { result } = theLast();
  let attempt = 0;

  act(() => {
    attempt = startAnAttempt('password-reset');
  });
  expect(result.current.reset).toEqual({
    state: 'pending',
    failure: null,
    signedIn: null,
    sameSession: true,
  });
  act(() => endTheAttempt('password-reset', attempt, true));

  expect(result.current.reset).toEqual({
    state: 'done',
    failure: null,
    signedIn: true,
    sameSession: true,
  });
  expect(result.current.confirmation).toBeNull();
});

it('keeps the refusal of a failed attempt', () => {
  const { result } = theLast();
  const refusal = new Error('The link has expired.');

  act(() => {
    const attempt = startAnAttempt('email-confirmation');
    failTheAttempt('email-confirmation', attempt, refusal);
  });

  expect(result.current.confirmation).toEqual({
    state: 'failed',
    failure: refusal,
    signedIn: null,
    sameSession: true,
  });
});

it('keeps the refusal itself when it came after a change of the user', () => {
  const { result } = theLast();
  const refusal = new Error('The link has expired.');

  act(() => {
    const attempt = startAnAttempt('email-confirmation');
    failTheAttempt('email-confirmation', attempt, new AnswerOfAnEarlierSession(refusal));
  });

  expect(result.current.confirmation?.failure).toBe(refusal);
});

it('changes nothing when an earlier attempt ends after a later one has started', () => {
  const { result } = theLast();

  act(() => {
    const earlier = startAnAttempt('email-confirmation');
    startAnAttempt('email-confirmation');
    endTheAttempt('email-confirmation', earlier);
  });

  expect(result.current.confirmation?.state).toBe('pending');
});

it('shows an attempt only in the entry of the history it was made in, in any session', () => {
  act(() => {
    startAnAttempt('email-confirmation');
  });
  startAnotherSession();

  const samePlace = theLast('the-page');
  const otherPlace = theLast('another-page');

  expect(samePlace.result.current.confirmation).toEqual({
    state: 'pending',
    failure: null,
    signedIn: null,
    sameSession: false,
  });
  expect(otherPlace.result.current.confirmation).toBeNull();
});

it('takes no place where the history has no key', () => {
  window.history.replaceState({ key: 42 }, '');
  act(() => {
    startAnAttempt('email-confirmation');
  });
  startAnotherSession();

  expect(theLast('42').result.current.confirmation).toBeNull();
});

it('forgets every attempt', () => {
  const { result } = theLast();
  act(() => {
    startAnAttempt('email-confirmation');
    startAnAttempt('password-reset');
    forgetTheAttempts();
  });

  expect(result.current.confirmation).toBeNull();
  expect(result.current.reset).toBeNull();
});

it('changes nothing when an earlier attempt fails after a later one has started', () => {
  const { result } = theLast();

  act(() => {
    const earlier = startAnAttempt('password-reset');
    startAnAttempt('password-reset');
    failTheAttempt('password-reset', earlier, new Error('The link has expired.'));
  });

  expect(result.current.reset).toEqual({
    state: 'pending',
    failure: null,
    signedIn: null,
    sameSession: true,
  });
});

it('changes nothing when an attempt ends or fails after all attempts were forgotten', () => {
  const { result } = theLast();

  act(() => {
    const attempt = startAnAttempt('password-reset');
    forgetTheAttempts();
    failTheAttempt('password-reset', attempt, new Error('The link has expired.'));
    endTheAttempt('password-reset', attempt);
  });

  expect(result.current.reset).toBeNull();
});

it('shows nothing in another entry of the history of the same session', () => {
  act(() => {
    const attempt = startAnAttempt('password-reset');
    endTheAttempt('password-reset', attempt);
  });

  expect(theLast('the-entry-of-an-earlier-link').result.current.reset).toBeNull();
  expect(theLast().result.current.reset?.signedIn).toBeNull();
});
