import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useShownRefusal } from './shownRefusal';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('shows nothing and waits for nothing at first', () => {
  const { result } = renderHook(() => useShownRefusal());

  expect(result.current.refusal).toBeNull();
  expect(result.current.waiting).toBe(false);
});

it('keeps a refusal without a pause until it is cleared', () => {
  const { result } = renderHook(() => useShownRefusal());

  act(() => result.current.show({ code: 'auth.invalid-credentials', waitSeconds: null }));
  act(() => vi.advanceTimersByTime(60_000));

  expect(result.current.refusal).toEqual({ code: 'auth.invalid-credentials', waitSeconds: null });
  expect(result.current.waiting).toBe(false);
  act(() => result.current.clear());
  expect(result.current.refusal).toBeNull();
});

it('counts a pause down every second and takes the refusal away at its end', () => {
  const { result } = renderHook(() => useShownRefusal());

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
  const { result } = renderHook(() => useShownRefusal());

  act(() => result.current.show({ code: null, waitSeconds: 1 }));
  act(() => vi.advanceTimersByTime(999));

  expect(result.current.refusal?.waitSeconds).toBe(1);
});

it('stops counting when the page is closed', () => {
  const { result, unmount } = renderHook(() => useShownRefusal());
  act(() => result.current.show({ code: null, waitSeconds: 5 }));

  unmount();

  expect(vi.getTimerCount()).toBe(0);
});
