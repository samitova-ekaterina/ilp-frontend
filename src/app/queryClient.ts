import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { logError } from '../shared/services/logger';
import { isShownByTheForm } from '../shared/services/formRefusals';
import { forgetTheUser, SESSION_ENDED } from '../shared/services/me';
import { refusalOf } from '../shared/services/refusals';
import { type ApiError, isApiError, NETWORK_FAILURE } from '../shared/services/request';
import { useToasts } from '../shared/services/toasts';

const UNAUTHORIZED = 401;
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

// The words for a failed request: no connection, the server failed, or anything else.
export function failureKey(
  error: unknown,
): 'errors.network' | 'errors.server' | 'errors.unexpected' {
  if (isApiError(error) && error.status === NETWORK_FAILURE) {
    return 'errors.network';
  }
  return isApiError(error) && error.status >= SERVER_ERROR ? 'errors.server' : 'errors.unexpected';
}

function tell(error: ApiError, shownByThePage: boolean): void {
  const { show } = useToasts.getState();
  const key = failureKey(error);
  if (key !== 'errors.unexpected') {
    show(key);
  } else if (!shownByThePage || !isShownInPlaceOfThePage(error)) {
    show(key, refusalOf(error) ?? undefined);
  }
}

declare module '@tanstack/react-query' {
  interface Register {
    // A form that shows the refusals about itself marks its request, so the same refusal is not told twice.
    mutationMeta: { refusalShownByForm?: boolean };
    // A page that puts the failure of its request in place of itself marks the request, so it is not told twice.
    queryMeta: { failureShownByThePage?: boolean };
  }
}

function report(
  error: unknown,
  shownByThePage: boolean,
  toldThere: (error: ApiError) => boolean,
): void {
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
    // The frame of the page sees that nobody is signed in and opens the sign-in page, with the address to return to.
    forgetTheUser(queryClient);
    return;
  }
  if (toldThere(error)) {
    return;
  }
  tell(error, shownByThePage);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) =>
      report(error, true, () => query.meta?.failureShownByThePage === true),
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _result, mutation) =>
      report(
        error,
        false,
        (refused) => mutation.meta?.refusalShownByForm === true && isShownByTheForm(refused),
      ),
  }),
  defaultOptions: {
    queries: {
      throwOnError: isShownInPlaceOfThePage,
      retry: (failures, error) =>
        failures < ATTEMPTS_AFTER_THE_FIRST && isWorthAnotherAttempt(error),
    },
  },
});
