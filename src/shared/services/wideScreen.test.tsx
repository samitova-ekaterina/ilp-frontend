import { act, renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { screenListeners, setWideScreen } from '../testing/screenWidth';
import { useWideScreen } from './wideScreen';

it('asks the width at which the layout changes in the styles', () => {
  const asked = vi.spyOn(window, 'matchMedia');

  renderHook(() => useWideScreen());

  expect(asked).toHaveBeenCalledWith('(min-width: 768px)');
});

it('follows the window when it becomes wide and narrow again', () => {
  const { result } = renderHook(() => useWideScreen());
  expect(result.current).toBe(false);

  act(() => setWideScreen(true));
  expect(result.current).toBe(true);

  act(() => setWideScreen(false));
  expect(result.current).toBe(false);
});

it('stops following the window when the screen is gone', () => {
  const { unmount } = renderHook(() => useWideScreen());
  expect(screenListeners()).toBe(1);

  unmount();

  expect(screenListeners()).toBe(0);
});
