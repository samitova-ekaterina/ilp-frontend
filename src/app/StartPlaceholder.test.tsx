import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { StartPage, StartPlaceholder } from './StartPlaceholder';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

it('says that the page is loading while the wait is short', () => {
  render(<StartPlaceholder />);

  act(() => vi.advanceTimersByTime(9_999));

  expect(screen.getByRole('status')).toHaveTextContent(/^Loading\.\.\.$/);
});

it('says that the application is starting when the wait has lasted ten seconds', () => {
  render(<StartPlaceholder />);

  act(() => vi.advanceTimersByTime(10_000));

  expect(screen.getByRole('status')).toHaveTextContent(
    /^The app is starting\. This takes a few minutes\.$/,
  );
});

it('shows the same words before the frame of the page exists', () => {
  render(<StartPage />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading...');
});
