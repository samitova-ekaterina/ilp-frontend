import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StartPage, StartPlaceholder, WORDS_CHANGE_AFTER } from './StartPlaceholder';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('says that the page is loading while the wait is short', () => {
  render(<StartPlaceholder />);

  act(() => vi.advanceTimersByTime(WORDS_CHANGE_AFTER - 1));

  expect(screen.getByRole('status')).toHaveTextContent(/^Loading\.\.\.$/);
});

it('says that the application is starting when the wait gets long', () => {
  render(<StartPlaceholder />);

  act(() => vi.advanceTimersByTime(WORDS_CHANGE_AFTER));

  expect(screen.getByRole('status')).toHaveTextContent(
    /^The app is starting\. This takes a few minutes\.$/,
  );
});

it('changes the words after ten seconds', () => {
  expect(WORDS_CHANGE_AFTER).toBe(10_000);
});

it('stops counting when the wait is over', () => {
  const { unmount } = render(<StartPlaceholder />);

  unmount();

  expect(vi.getTimerCount()).toBe(0);
});

it('shows the same words before the frame of the page exists', () => {
  render(<StartPage />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading...');
});
