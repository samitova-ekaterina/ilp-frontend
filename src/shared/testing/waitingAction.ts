import { onlineManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect } from 'vitest';
import { startAnotherSession } from '../services/request';
import { newRequests, withRequests } from './render';
import { server } from './server';

// Any hook of an action: its variables are what the test passes.
export type ActionHook = () => {
  mutate: (variables: never) => void;
  isPaused: boolean;
  isError: boolean;
};

// An action is pressed without the network, another user signs in, the network comes back: how many requests reach the server.
export async function sentForTheNextUser(
  useAction: ActionHook,
  variables: unknown,
  method: 'post' | 'put' | 'patch' | 'delete',
  path: string,
): Promise<number> {
  let sent = 0;
  server.use(
    http[method](path, () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const requests = newRequests();
  const { result } = renderHook(useAction, {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  onlineManager.setOnline(false);
  try {
    act(() => result.current.mutate(variables as never));
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    startAnotherSession();
  } finally {
    onlineManager.setOnline(true);
  }
  await waitFor(() => expect(result.current.isError).toBe(true));
  return sent;
}
