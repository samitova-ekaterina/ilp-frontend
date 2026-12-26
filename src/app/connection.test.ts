import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { useToasts } from '../shared/services/toasts';
import { watchConnection } from './connection';

function messages(): string[] {
  return useToasts
    .getState()
    .toasts.map((toast) => (toast.kind === 'error' ? toast.message : toast.says));
}

function startWithTheBrowser(state: 'online' | 'offline'): void {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(state === 'online');
  watchConnection();
}

afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
});

it('shows no message when the application starts with a connection', () => {
  startWithTheBrowser('online');

  expect(messages()).toEqual([]);
});

it('tells about the connection at once when the application starts without it', () => {
  startWithTheBrowser('offline');

  expect(messages()).toEqual(['errors.network']);
  expect(onlineManager.isOnline()).toBe(false);
});

it('tells about the connection when it is lost', () => {
  startWithTheBrowser('online');

  window.dispatchEvent(new Event('offline'));

  expect(messages()).toEqual(['errors.network']);
});

it('takes the message away when the connection is back', () => {
  startWithTheBrowser('offline');

  window.dispatchEvent(new Event('online'));

  expect(messages()).toEqual([]);
  expect(onlineManager.isOnline()).toBe(true);
});
