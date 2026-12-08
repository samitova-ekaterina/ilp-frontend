import { type QueryClient, type QueryFunctionContext, useQuery } from '@tanstack/react-query';
import type { MeResponse } from '../models/api';
import { type Role, ROLES } from '../models/role';
import { isApiError, request } from './request';
import { useToasts } from './toasts';

const UNAUTHORIZED = 401;

export const SESSION_ENDED = 'auth.unauthenticated';
export const ME_KEY = ['me'];

// A person who was signed in is told that the session has ended; a guest is told nothing.
export function forgetThePerson(client: QueryClient): void {
  const wasSignedIn = Boolean(client.getQueryData(ME_KEY));
  client.setQueryData(ME_KEY, null);
  if (wasSignedIn) {
    useToasts.getState().show('errors.unexpected', { code: SESSION_ENDED, waitSeconds: null });
  }
}

// The answer "nobody has signed in" is a state of the application, not a failure of the request.
async function fetchMe({ client }: QueryFunctionContext): Promise<MeResponse | null> {
  try {
    return await request<MeResponse>('/api/v1/users/me');
  } catch (error) {
    if (isApiError(error) && error.status === UNAUTHORIZED) {
      forgetThePerson(client);
      return null;
    }
    throw error;
  }
}

// Who has signed in is asked from the server and kept only in the store of requests, never in the browser.
export function useMe() {
  return useQuery({
    queryKey: ME_KEY,
    queryFn: fetchMe,
    staleTime: Infinity,
    throwOnError: false,
  });
}

export function rolesOf(person: MeResponse): Role[] {
  return ROLES.filter((role) => person.roles.includes(role));
}
