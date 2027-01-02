import {
  MutationCache,
  type MutationFunctionContext,
  type MutationMeta,
  onlineManager,
  type Query,
  QueryCache,
  QueryClient,
} from '@tanstack/react-query';
import { logError } from '../shared/services/logger';
import {
  isAPauseOfTheServer,
  isShownByTheForm,
  refusalOfALeftForm,
} from '../shared/services/formRefusals';
import { forgetTheUser, isTheEndOfTheSession } from '../shared/services/me';
import { isActionTakenBack } from '../shared/services/actions';
import {
  actionOf,
  askedOnTheForm,
  isAskedOnAFormOpenedAgain,
  isLeft,
} from '../shared/services/owner';
import { isRefusedHere, refusalOf, type ValuesOfTheTexts } from '../shared/services/refusals';
import {
  type ApiError,
  failureKey,
  isAnswerOfAnEarlierSession,
  isApiError,
  NETWORK_FAILURE,
  UnreadableAnswer,
} from '../shared/services/request';
import { windowOf } from '../shared/services/toastHost';
import { useToasts } from '../shared/services/toasts';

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

function tell(
  error: ApiError,
  shownByThePage: boolean,
  window: symbol | null,
  action: string | undefined,
): void {
  const { show } = useToasts.getState();
  const key = failureKey(error);
  if (key === 'errors.network' && !onlineManager.isOnline()) {
    // The browser is offline: the message goes with the connection back, not with another try.
    show(key, undefined, window);
  } else if (key !== 'errors.unexpected') {
    show(key, undefined, window, { action });
  } else if (!shownByThePage || !isShownInPlaceOfThePage(error)) {
    show(key, refusalOf(error) ?? undefined, window, { action });
  }
}

declare module '@tanstack/react-query' {
  interface Register {
    // A form that shows the refusals about itself marks its request, so the same refusal is not told twice.
    // With the name of the form a refusal is told also to a user who has left it: a key of the interface texts.
    mutationMeta: {
      refusalShownByForm?: boolean;
      nameOfTheForm?: string;
      // What the words of a refusal name besides the field, found from what was sent.
      valuesOfTheTexts?: (sent: unknown, client: QueryClient) => ValuesOfTheTexts;
      // The page of a link of a letter keeps its refusal for the user who comes back to it.
      refusalKeptByThePage?: boolean;
      // The refused field may stand on the screen not open now: the message then stays also when the user stays.
      mayBeOnAnotherScreen?: (refused: ApiError) => boolean;
    };
    // A page that puts the failure of its request in place of itself marks the request, so it is not told twice.
    // Until read: once the page shows what was read, a failure of a new reading is told at the top of the screen,
    // and after the page is left it is told nowhere: it says nothing of what the user does by then.
    // A page that shows nothing of what it has read once that is out of date says itself when it is so.
    queryMeta: {
      failureShownByThePage?: boolean | 'untilRead' | ((answer: unknown) => boolean);
    };
  }
}

function report(
  error: unknown,
  shownByThePage: boolean,
  toldThere: (error: unknown) => boolean,
  window: symbol | null = null,
  action?: string,
): void {
  // Neither a failure nor a success asked by the earlier user is told to the user there is now,
  // and an action taken back before it was sent has nothing to tell.
  if (isAnswerOfAnEarlierSession(error) || isActionTakenBack(error)) {
    return;
  }
  if (!isApiError(error)) {
    const refusedHere = isRefusedHere(error);
    logError(
      refusedHere
        ? 'An action was refused before it was sent'
        : 'A request failed before its answer could be used',
      error,
    );
    const mayBeToldThere = refusedHere || error instanceof UnreadableAnswer;
    if (!(mayBeToldThere && toldThere(error))) {
      useToasts.getState().show('errors.unexpected', undefined, window);
    }
    return;
  }
  logError('A request failed', error, {
    status: error.status,
    code: error.problem?.code,
    requestId: error.problem?.requestId,
  });
  if (isTheEndOfTheSession(error)) {
    // The frame of the page sees that nobody is signed in and opens the sign-in page, with the address to return to.
    forgetTheUser(queryClient);
    return;
  }
  if (toldThere(error)) {
    return;
  }
  tell(error, shownByThePage, window, action);
}

// A form that is not left counts a pause itself, also one asked for by a server that is out of work.
function isCountedByTheForm(error: unknown, context: MutationFunctionContext): boolean {
  return isAPauseOfTheServer(error) && !isLeft(context);
}

// A refusal that comes after its form was left names the form: the user may be busy with another one by then.
function tellAboutALeftForm(
  error: unknown,
  {
    nameOfTheForm: name,
    valuesOfTheTexts,
    refusalKeptByThePage,
    mayBeOnAnotherScreen,
  }: MutationMeta,
  sent: unknown,
  context: MutationFunctionContext,
): boolean {
  if (name === undefined || !isApiError(error) || !isLeft(context)) {
    return false;
  }
  if (refusalKeptByThePage && isShownByTheForm(error)) {
    return false;
  }
  const refusal = refusalOf(error);
  if (error.status === NETWORK_FAILURE || isTheEndOfTheSession(error)) {
    return false;
  }
  // The same form opened again counts the pause itself.
  if (refusal === null || refusal.waitSeconds === null || !isAskedOnAFormOpenedAgain(context)) {
    const { show } = useToasts.getState();
    const values = valuesOfTheTexts?.(sent, context.client);
    show('errors.unexpected', refusal ?? undefined, windowOf(context), {
      text: () => refusalOfALeftForm(error, name, values),
      action: actionOf(context),
      shownByTheForm:
        (isShownByTheForm(error) || isAPauseOfTheServer(error)) && !mayBeOnAnotherScreen?.(error)
          ? askedOnTheForm(context)
          : undefined,
    });
  }
  return true;
}

function isShownByItsPage(query: Query<unknown, unknown>): boolean {
  const shown = query.meta?.failureShownByThePage;
  if (typeof shown === 'function') {
    return !query.isActive() || shown(query.state.data);
  }
  return (
    shown === true ||
    (shown === 'untilRead' && (query.state.data === undefined || !query.isActive()))
  );
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => report(error, true, () => isShownByItsPage(query)),
  }),
  mutationCache: new MutationCache({
    onError: (error, sent, _result, mutation, context) =>
      report(
        error,
        false,
        (refused) =>
          tellAboutALeftForm(refused, mutation.meta ?? {}, sent, context) ||
          (mutation.meta?.refusalShownByForm === true &&
            (isShownByTheForm(refused) || isCountedByTheForm(refused, context))),
        windowOf(context),
        actionOf(context),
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
