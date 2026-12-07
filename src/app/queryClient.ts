import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { logError } from '../shared/services/logger';
import { ME_KEY } from '../shared/services/me';
import { refusalOf } from '../shared/services/refusals';
import { type ApiError, isApiError, NETWORK_FAILURE } from '../shared/services/request';
import { useToasts } from '../shared/services/toasts';

const UNAUTHORIZED = 401;
const SESSION_ENDED = 'auth.unauthenticated';
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const ATTEMPTS_AFTER_THE_FIRST = 2;

function isShownInPlaceOfThePage(error: unknown): boolean {
  return isApiError(error) && (error.status === FORBIDDEN || error.status === NOT_FOUND);
}

function isWorthAnotherAttempt(error: unknown): boolean {
  return isApiError(error) && (error.status === NETWORK_FAILURE || error.status >= SERVER_ERROR);
}

function tell(error: ApiError, shownByThePage: boolean): void {
  const { show } = useToasts.getState();
  if (error.status === NETWORK_FAILURE) {
    show('errors.network');
  } else if (error.status >= SERVER_ERROR) {
    show('errors.server');
  } else if (!shownByThePage || !isShownInPlaceOfThePage(error)) {
    show('errors.unexpected', refusalOf(error) ?? undefined);
  }
}

function report(error: unknown, shownByThePage: boolean): void {
  if (!isApiError(error)) {
    logError('A request failed before its answer could be used', error);
    useToasts.getState().show('errors.unexpected');
    return;
  }
  logError('A request failed', error, {
    status: error.status,
    code: error.problem?.code,
    requestId: error.problem?.requestId,
  });
  if (error.status === UNAUTHORIZED && (error.problem?.code ?? SESSION_ENDED) === SESSION_ENDED) {
    forgetThePerson();
    return;
  }
  tell(error, shownByThePage);
}

// The frame of the page sees that nobody is signed in and opens the sign-in page, with the address to return to.
function forgetThePerson(): void {
  const wasSignedIn = Boolean(queryClient.getQueryData(ME_KEY));
  queryClient.setQueryData(ME_KEY, null);
  if (wasSignedIn) {
    useToasts.getState().show('errors.unexpected', { code: SESSION_ENDED, waitSeconds: null });
  }
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => report(error, true),
  }),
  mutationCache: new MutationCache({ onError: (error) => report(error, false) }),
  defaultOptions: {
    queries: {
      throwOnError: isShownInPlaceOfThePage,
      retry: (failures, error) =>
        failures < ATTEMPTS_AFTER_THE_FIRST && isWorthAnotherAttempt(error),
    },
  },
});
