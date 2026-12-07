import { useQuery } from '@tanstack/react-query';
import type { MeResponse } from '../models/api';
import { type Role, ROLES } from '../models/role';
import { isApiError, request } from './request';

const UNAUTHORIZED = 401;

export const ME_KEY = ['me'];

// The answer "nobody has signed in" is a state of the application, not a failure of the request.
async function fetchMe(): Promise<MeResponse | null> {
  try {
    return await request<MeResponse>('/api/v1/users/me');
  } catch (error) {
    if (isApiError(error) && error.status === UNAUTHORIZED) {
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
