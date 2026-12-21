import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { logError } from '../shared/services/logger';
import { isShownByTheForm } from '../shared/services/formRefusals';
import { forgetTheUser, SESSION_ENDED } from '../shared/services/me';
import { isActionTakenBack } from '../shared/services/oneAtATime';
import { refusalOf } from '../shared/services/refusals';
import {
  type ApiError,
  failureKey,
  isAnswerOfAnEarlierSession,
  isApiError,
  NETWORK_FAILURE,
} from '../shared/services/request';
import { windowOf } from '../shared/services/toastHost';
import { useToasts } from '../shared/services/toasts';

const UNAUTHORIZED = 401;
const FORBIDDEN = 403;
const NOT_FOUND = 404;
const SERVER_ERROR = 500;
const ATTEMPTS_AFTER_THE_FIRST = 2;

function isShownInPlaceOfThePage(error: unknown): boolean {
  return isApiError(error) && (error.status === FORBIDDEN || error.status === NOT_FOUND);
}

// A page whose answer came for the earlier user asks again, now for the user there is.
function isWorthAnotherAttempt(error: unknown): boolean {
  return (
    isAnswerOfAnEarlierSession(error) ||
    (isApiError(error) && (error.status === NETWORK_FAILURE || error.status >= SERVER_ERROR))
  );
}

function tell(error: ApiError, shownByThePage: boolean, window: symbol | null): void {
  const { show } = useToasts.getState();
  const key = failureKey(error);
  if (key !== 'errors.unexpected') {
    show(key, undefined, window);
  } else if (!shownByThePage || !isShownInPlaceOfThePage(error)) {
    show(key, refusalOf(error) ?? undefined, window);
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
  window: symbol | null = null,
): void {
  // Neither a failure nor a success asked by the earlier user is told to the user there is now,
  // and an action taken back before it was sent has nothing to tell.
  if (isAnswerOfAnEarlierSession(error) || isActionTakenBack(error)) {
    return;
  }
  if (!isApiError(error)) {
    logError('A request failed before its answer could be used', error);
    useToasts.getState().show('errors.unexpected', undefined, window);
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
  tell(error, shownByThePage, window);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) =>
      report(error, true, () => query.meta?.failureShownByThePage === true),
  }),
  mutationCache: new MutationCache({
    onError: (error, _variables, _result, mutation, context) =>
      report(
        error,
        false,
        (refused) => mutation.meta?.refusalShownByForm === true && isShownByTheForm(refused),
        windowOf(context),
      ),
  }),
  defaultOptions: {
    // An action that has ended and is on no screen is forgotten at once, with what it sent: a password, an e-mail.
    mutations: { gcTime: 0 },
    queries: {
      throwOnError: isShownInPlaceOfThePage,
      retry: (failures, error) =>
        failures < ATTEMPTS_AFTER_THE_FIRST && isWorthAnotherAttempt(error),
    },
  },
});
