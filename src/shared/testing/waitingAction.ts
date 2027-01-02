import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect } from 'vitest';
import type { OnceAtATime } from '../services/actions';
import { noteAnActionDone } from '../services/laterChoices';
import { startAnotherSession } from '../services/request';
import { newRequests, withRequests } from './render';
import { server } from './server';

// Any hook of an action: its variables are what the test passes.
export type ActionHook = () => {
  mutate: (variables: never) => void;
  isPaused: boolean;
  isPending: boolean;
  isError: boolean;
  error: unknown;
};

const EVERY_ACTION: Record<OnceAtATime, true> = {
  'confirmation-letter': true,
  'leaving-a-group': true,
  name: true,
  'time-zone': true,
  language: true,
  email: true,
  password: true,
  'statistics-consent': true,
  teaching: true,
  learning: true,
  'sign-out': true,
  'sign-in': true,
  registration: true,
  'password-reset-letter': true,
  'material-upload': true,
  'place-confirmation': true,
  'exercise-exclusion': true,
  'exercise-return': true,
};

// Done in another tab, none of them may hold back an action they have nothing to do with.
export function noteEveryActionDoneBut(...names: OnceAtATime[]): void {
  (Object.keys(EVERY_ACTION) as OnceAtATime[])
    .filter((name) => !names.includes(name))
    .forEach(noteAnActionDone);
}

type Waiting = {
  useAction: ActionHook;
  variables?: unknown;
  method: 'post' | 'put' | 'patch' | 'delete';
  path: string;
  requests?: QueryClient;
};

// Pressed without the network, so that something can happen before the action reaches the server.
export async function afterWaiting(
  { useAction, variables, method, path, requests = newRequests() }: Waiting,
  meanwhile: () => void,
): Promise<{ sent: number; error: unknown }> {
  let sent = 0;
  server.use(
    http[method](path, () => {
      sent += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  document.cookie = 'XSRF-TOKEN=a-token; Path=/';
  const { result } = renderHook(useAction, {
    wrapper: ({ children }) => withRequests(children, requests),
  });
  onlineManager.setOnline(false);
  try {
    act(() => result.current.mutate(variables as never));
    await waitFor(() => expect(result.current.isPaused).toBe(true));
    act(meanwhile);
  } finally {
    onlineManager.setOnline(true);
  }
  await waitFor(() => expect(result.current.isPending).toBe(false));
  return { sent, error: result.current.error };
}

// Another user signs in while an action waits: how many of its requests reach the server.
export async function sentForTheNextUser(
  useAction: ActionHook,
  variables: unknown,
  method: Waiting['method'],
  path: string,
): Promise<number> {
  const { sent, error } = await afterWaiting(
    { useAction, variables, method, path },
    startAnotherSession,
  );
  expect(error).not.toBeNull();
  return sent;
}
