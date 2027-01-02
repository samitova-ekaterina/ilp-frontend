import { type QueryClient, useMutation } from '@tanstack/react-query';
import { askOnce, isAnyOnItsWay, type OnceAtATime } from '../../../shared/services/actions';
import { type Owner, owned } from '../../../shared/services/owner';
import {
  isApiError,
  NETWORK_FAILURE,
  request,
  SERVER_ERROR,
} from '../../../shared/services/request';
import { noteAnOwnChange, readTheMaterialsAgain } from './materialReadings';

// What the author does to a parsed material goes one at a time: each action changes what the next one is done over.
export const CHECK_ACTIONS = [
  'place-confirmation',
  'exercise-exclusion',
  'exercise-return',
] as const satisfies readonly OnceAtATime[];

type CheckAction = (typeof CHECK_ACTIONS)[number];

export function askForACheck(action: CheckAction): boolean {
  return !isAnyOnItsWay(CHECK_ACTIONS) && askOnce(action);
}

// The page is drawn only from what the server tells, so the action lasts until the page is read anew. After a refusal
// it is read anew too: the place may have been checked or excluded in another tab.
async function thenReadAnew<T>(client: QueryClient, send: () => Promise<T>): Promise<T> {
  let answer: T;
  try {
    answer = await send();
  } catch (error) {
    const reading = readTheMaterialsAgain(client);
    // Without an answer the reading may take long too, and the user is to know of the failure at once.
    if (isApiError(error) && error.status !== NETWORK_FAILURE && error.status < SERVER_ERROR) {
      await reading;
    }
    throw error;
  }
  noteAnOwnChange();
  await readTheMaterialsAgain(client);
  return answer;
}

const ofTheExercise = (id: string) => `/api/v1/exercises/${encodeURIComponent(id)}`;

const REQUESTS = {
  'place-confirmation': {
    method: 'POST',
    to: (id: string) => `/api/v1/flags/${encodeURIComponent(id)}/confirmation`,
  },
  'exercise-exclusion': { method: 'PUT', to: (id: string) => `${ofTheExercise(id)}/exclusion` },
  'exercise-return': { method: 'DELETE', to: (id: string) => `${ofTheExercise(id)}/exclusion` },
} as const;

// By the id of the place, or of the exercise.
export function useCheck(action: keyof typeof REQUESTS) {
  const { method, to } = REQUESTS[action];
  return useMutation(
    owned(
      (id: string, asked: Owner, client) =>
        thenReadAnew(client, () => request<void>(to(id), { method }, asked)),
      { action },
    ),
  );
}
