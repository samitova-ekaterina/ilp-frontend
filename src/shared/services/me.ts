import { type QueryClient, type QueryFunctionContext, useQuery } from '@tanstack/react-query';
import type { MeResponse } from '../models/api';
import { type Role, ROLES } from '../models/role';
import { isApiError, request } from './request';
import { useToasts } from './toasts';

const UNAUTHORIZED = 401;

export const SESSION_ENDED = 'auth.unauthenticated';
export const ME_KEY = ['me'];

// A person who was signed in is told that the session has ended; a guest is told nothing.
function tellThatTheSessionHasEnded(client: QueryClient): void {
  if (client.getQueryData(ME_KEY)) {
    useToasts.getState().show('errors.unexpected', { code: SESSION_ENDED, waitSeconds: null });
  }
}

export function forgetThePerson(client: QueryClient): void {
  tellThatTheSessionHasEnded(client);
  // An answer "who am I" still on its way was asked before the session ended and must not bring the person back.
  void client.cancelQueries({ queryKey: ME_KEY, exact: true });
  client.setQueryData(ME_KEY, null);
}

// The answer "nobody has signed in" is a state of the application, not a failure of the request.
export async function fetchMe({
  client,
  signal,
}: QueryFunctionContext): Promise<MeResponse | null> {
  try {
    return await request<MeResponse>('/api/v1/users/me');
  } catch (error) {
    // The answer to a question that has been withdrawn says nothing about the session there is now.
    if (!signal.aborted && isApiError(error) && error.status === UNAUTHORIZED) {
      tellThatTheSessionHasEnded(client);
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
