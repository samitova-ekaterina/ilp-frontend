import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startAnotherSession } from './request';
import { ofTheLink } from './actions';
import {
  forgetThePauseOf,
  forgetThePauses,
  formOf,
  isAPause,
  isFormOpen,
  letTheOpenFormsTell,
  pausedSince,
  rememberThePause,
  useShownRefusal,
} from './shownRefusal';
import { useToasts } from './toasts';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('shows nothing and waits for nothing at first', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));

  expect(result.current.refusal).toBeNull();
  expect(result.current.waiting).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('does not bring back a refusal shown before a pause when the pause ends', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));
  act(() => result.current.show({ code: 'auth.invalid-credentials', waitSeconds: null }));

  act(() => result.current.show({ code: 'auth.too-many-attempts', waitSeconds: 2 }));
  act(() => vi.advanceTimersByTime(2000));

  expect(result.current.refusal).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a refusal without a pause until it is cleared', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));

  act(() => result.current.show({ code: 'auth.invalid-credentials', waitSeconds: null }));
  act(() => vi.advanceTimersByTime(60_000));

  expect(result.current.refusal).toEqual({ code: 'auth.invalid-credentials', waitSeconds: null });
  expect(result.current.waiting).toBe(false);
  act(() => result.current.clear());
  expect(result.current.refusal).toBeNull();
});

it('counts a pause down every second and takes the refusal away at its end', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));

  act(() => result.current.show({ code: 'auth.too-many-attempts', waitSeconds: 3 }));

  expect(result.current.refusal).toEqual({ code: 'auth.too-many-attempts', waitSeconds: 3 });
  expect(result.current.waiting).toBe(true);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.refusal?.waitSeconds).toBe(2);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.refusal?.waitSeconds).toBe(1);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.refusal).toBeNull();
  expect(result.current.waiting).toBe(false);
});

it('never counts below one second while the pause is shown', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));

  act(() => result.current.show({ code: null, waitSeconds: 1 }));
  act(() => vi.advanceTimersByTime(999));

  expect(result.current.refusal?.waitSeconds).toBe(1);
});

it('stops counting when the page is closed', () => {
  const { result, unmount } = renderHook(() => useShownRefusal('sign-in'));
  act(() => result.current.show({ code: null, waitSeconds: 5 }));

  unmount();

  expect(vi.getTimerCount()).toBe(0);
});

it('keeps a pause for the form of the same action opened again, until its end', () => {
  const first = renderHook(() => useShownRefusal('sign-in'));
  act(() => first.result.current.show({ code: 'auth.too-many-attempts', waitSeconds: 120 }));
  first.unmount();

  const again = renderHook(() => useShownRefusal('sign-in'));

  expect(again.result.current.waiting).toBe(true);
  expect(again.result.current.refusal).toEqual({
    code: 'auth.too-many-attempts',
    waitSeconds: 120,
  });
  act(() => vi.advanceTimersByTime(120_000));
  expect(again.result.current.waiting).toBe(false);
});

it('counts a pause on for the form opened again, and not anew', () => {
  const first = renderHook(() => useShownRefusal('sign-in'));
  act(() => first.result.current.show({ code: 'auth.too-many-attempts', waitSeconds: 4 }));
  first.unmount();
  vi.advanceTimersByTime(2000);

  const again = renderHook(() => useShownRefusal('sign-in'));

  expect(again.result.current.refusal?.waitSeconds).toBe(2);
  act(() => vi.advanceTimersByTime(1000));
  expect(again.result.current.waiting).toBe(true);
  act(() => vi.advanceTimersByTime(1000));
  expect(again.result.current.waiting).toBe(false);
});

it('holds no other action and no other user with a pause', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));
  act(() => result.current.show({ code: 'auth.too-many-attempts', waitSeconds: 60 }));

  expect(renderHook(() => useShownRefusal('registration')).result.current.waiting).toBe(false);
  startAnotherSession();
  expect(renderHook(() => useShownRefusal('sign-in')).result.current.waiting).toBe(false);
});

it('keeps a pause when a refusal without a pause comes for the same action', () => {
  rememberThePause('sign-in', { code: 'auth.too-many-attempts', waitSeconds: 60 });

  rememberThePause('sign-in', { code: 'auth.invalid-credentials', waitSeconds: null });

  expect(renderHook(() => useShownRefusal('sign-in')).result.current.waiting).toBe(true);
});

it('forgets every pause', () => {
  const { result } = renderHook(() => useShownRefusal('sign-in'));
  act(() => result.current.show({ code: null, waitSeconds: 60 }));

  act(() => forgetThePauses());

  expect(result.current.waiting).toBe(false);
});

it('ends a pause once when two forms of the same action count it', () => {
  const first = renderHook(() => useShownRefusal('sign-in'));
  const second = renderHook(() => useShownRefusal('sign-in'));
  act(() => first.result.current.show({ code: null, waitSeconds: 1 }));

  act(() => vi.advanceTimersByTime(1000));

  expect(first.result.current.waiting).toBe(false);
  expect(second.result.current.waiting).toBe(false);
});

it('holds every link of the same kind for a pause of one of them, and no other kind', () => {
  const { result } = renderHook(() => ({
    second: useShownRefusal(ofTheLink('password-reset', 'second')),
    confirmation: useShownRefusal(ofTheLink('email-confirmation', 'second')),
    password: useShownRefusal('password'),
  }));

  act(() =>
    rememberThePause(ofTheLink('password-reset', 'first'), {
      code: 'auth.too-many-attempts',
      waitSeconds: 5,
    }),
  );

  expect(result.current.second.waiting).toBe(true);
  expect(result.current.confirmation.waiting).toBe(false);
  expect(result.current.password.waiting).toBe(false);
});

it.each([
  [null, false],
  [{ code: 'auth.link-used', waitSeconds: null }, false],
  [{ code: 'auth.too-many-attempts', waitSeconds: 5 }, true],
])('tells a pause from other refusals: %j', (refusal, pause) => {
  expect(isAPause(refusal)).toBe(pause);
});

it('knows no form of an action that has none on the screen', () => {
  expect(formOf('time-zone')).toBeNull();
  expect(isFormOpen('time-zone', Symbol('none'))).toBe(false);
});

it('stands for the action it shows now, and not for the one before', () => {
  const { rerender } = renderHook(({ action }) => useShownRefusal(action), {
    initialProps: { action: 'sign-in' as 'sign-in' | 'name' },
  });

  rerender({ action: 'name' });

  expect(formOf('name')).not.toBeNull();
  expect(formOf('sign-in')).toBeNull();
});

it('takes a pause lifted by the server away from the messages too', () => {
  const pause = { code: 'auth.too-many-attempts', waitSeconds: 60 };
  useToasts.getState().show('errors.unexpected', pause, null, { action: 'sign-in' });

  forgetThePauseOf('sign-in');

  expect(useToasts.getState().toasts).toEqual([]);
});

it('leaves a refusal to the form still open also when the router has named no address', () => {
  renderHook(() => useShownRefusal('sign-in'));
  const form = formOf('sign-in')!;
  useToasts
    .getState()
    .show('errors.unexpected', undefined, null, { action: 'sign-in', shownByTheForm: form });

  letTheOpenFormsTell();

  expect(useToasts.getState().toasts).toEqual([]);
});

it('tells since when an action is paused, and nothing from the very end of the pause', () => {
  vi.useFakeTimers({ now: 1_000_000 });
  rememberThePause('sign-in', { code: 'auth.too-many-attempts', waitSeconds: 60 });

  vi.setSystemTime(1_059_999);
  expect(pausedSince('sign-in')).toBe(1_000_000);
  vi.setSystemTime(1_060_000);
  expect(pausedSince('sign-in')).toBeNull();
  vi.useRealTimers();
});
