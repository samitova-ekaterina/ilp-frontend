import {
  isCancelledError,
  type QueryClient,
  type QueryFunctionContext,
  queryOptions,
  useQuery,
} from '@tanstack/react-query';
import { create } from 'zustand';
import type { MeResponse } from '../models/api';
import { type Role, ROLES } from '../models/role';
import { rememberTheAcceptedAction } from './acceptedAction';
import { LANGUAGES_KEY } from './languages';
import { isAnswerOfAnEarlierSession, isApiError, request, startAnotherSession } from './request';
import { useToasts } from './toasts';

const UNAUTHORIZED = 401;

export const SESSION_ENDED = 'auth.unauthenticated';
export const ME_KEY = ['me'];

function showTheEndOfTheSession(): void {
  useToasts.getState().show('errors.unexpected', { code: SESSION_ENDED, waitSeconds: null });
}

// Someone has signed in: the message of the session that ended says nothing to the user there is now.
function forgetTheEndOfTheSession(): void {
  const { toasts, dismiss } = useToasts.getState();
  toasts
    .filter((toast) => toast.refusal?.code === SESSION_ENDED)
    .forEach((toast) => dismiss(toast.id));
}

// Only these whole keys stay: the answer "who am I", set to nobody, and the list of languages, the same for everyone.
const KEPT_FOR_THE_NEXT_USER = new Set([ME_KEY, LANGUAGES_KEY].map((key) => JSON.stringify(key)));

// Each change of the user opens the page anew: a form keeps nothing typed or chosen for the user before.
const changes = create<{ count: number }>(() => ({ count: 0 }));

export function useChangesOfTheUser(): number {
  return changes((state) => state.count);
}

// What was received or sent for one user must not reach the next one on the same tab.
function forgetWhatWasReceivedAndSent(client: QueryClient): void {
  changes.setState((state) => ({ count: state.count + 1 }));
  // A message of the user before speaks of what is no longer on the screen.
  useToasts.getState().clear();
  client.removeQueries({
    predicate: (query) => !KEPT_FOR_THE_NEXT_USER.has(JSON.stringify(query.queryKey)),
  });
  // A finished action keeps what was sent, a password too; an action on its way goes when it ends.
  const actions = client.getMutationCache();
  for (const action of actions.getAll()) {
    if (action.state.status !== 'pending') {
      actions.remove(action);
    }
  }
}

// Only a user who was signed in ends a session: a guest is told nothing and keeps what the guest has received.
function endTheSession(client: QueryClient, tell: boolean): void {
  if (!client.getQueryData(ME_KEY)) {
    return;
  }
  startAnotherSession();
  forgetWhatWasReceivedAndSent(client);
  if (tell) {
    showTheEndOfTheSession();
  }
}

export function forgetTheUser(
  client: QueryClient,
  { tellThatTheSessionEnded = true }: { tellThatTheSessionEnded?: boolean } = {},
): void {
  // An answer "who am I" still on its way was asked before the session ended and must not bring the user back.
  void client.cancelQueries({ queryKey: ME_KEY });
  endTheSession(client, tellThatTheSessionEnded);
  client.setQueryData(ME_KEY, null);
}

type Question = Pick<QueryFunctionContext, 'client' | 'signal'>;

// The answer "nobody has signed in" is a state of the application, not a failure of the request.
export async function fetchMe({ client, signal }: Question): Promise<MeResponse | null> {
  let me: MeResponse | null;
  try {
    me = await request<MeResponse>('/api/v1/users/me');
  } catch (error) {
    // The user has changed while the question was on its way: it is asked again, of the session there is now.
    if (!signal.aborted && isAnswerOfAnEarlierSession(error)) {
      return fetchMe({ client, signal });
    }
    if (isApiError(error) && error.status === UNAUTHORIZED) {
      endTheSession(client, true);
      return null;
    }
    throw error;
  }
  // Someone has signed in: neither the end of the earlier session nor a result still unknown is news any more.
  if (me !== null) {
    forgetTheEndOfTheSession();
    rememberTheAcceptedAction(null);
  }
  return me;
}

// The frame shows a failure of "who am I" in place of the page, for every way of asking it.
const WHO_AM_I = queryOptions({
  queryKey: ME_KEY,
  queryFn: fetchMe,
  meta: { failureShownByThePage: true },
});

// After a change "who am I" is asked anew: an answer already on its way may have been asked before the change.
export async function askWhoAmIAnew(client: QueryClient): Promise<MeResponse | null> {
  await client.cancelQueries({ queryKey: ME_KEY });
  for (;;) {
    try {
      return await client.fetchQuery({ ...WHO_AM_I, staleTime: 0 });
    } catch (error) {
      // Another change has asked anew in the meantime: its answer, asked later still, is waited for.
      if (!isCancelledError(error)) {
        throw error;
      }
    }
  }
}

// A change the server has accepted stays done: a failure of the new answer is shown by the frame, in place of the page.
export function showTheChange(client: QueryClient): Promise<MeResponse | null | undefined> {
  return askWhoAmIAnew(client).catch(() => undefined);
}

// After a change that may have ended the session of this tab: that nobody is signed in now is no news to tell.
// A failure of the question leaves the user as known, and the page says only what it knows.
export async function askWhetherStillSignedIn(
  client: QueryClient,
): Promise<MeResponse | null | undefined> {
  await client.cancelQueries({ queryKey: ME_KEY });
  try {
    const me = await request<MeResponse>('/api/v1/users/me');
    client.setQueryData(ME_KEY, me);
    return me;
  } catch (error) {
    if (isApiError(error) && error.status === UNAUTHORIZED) {
      forgetTheUser(client, { tellThatTheSessionEnded: false });
      return null;
    }
    return undefined;
  }
}

// The user has changed, in another tab or by a late answer in this one: the tab forgets the user and asks anew,
// and its open page starts again.
export async function theUserHasChanged(
  client: QueryClient,
  // A sign-in of this tab that the browser has not kept is told by its page, not as the end of a session.
  { tellTheEnd = true }: { tellTheEnd?: boolean } = {},
): Promise<MeResponse | null | undefined> {
  const wasSignedIn = Boolean(client.getQueryData(ME_KEY));
  startAnotherSession();
  forgetWhatWasReceivedAndSent(client);
  // An open page asks anew itself; the question is asked here only when no page waits for the answer.
  await client.resetQueries({ queryKey: ME_KEY });
  const asked = client.getQueryState<MeResponse | null>(ME_KEY);
  // A failure of the question is shown by the frame in place of the page, with Try again.
  const now =
    asked === undefined || asked.status === 'pending'
      ? await client.fetchQuery(WHO_AM_I).catch(() => undefined)
      : asked.data;
  if (tellTheEnd && wasSignedIn && now === null) {
    showTheEndOfTheSession();
  }
  return now;
}

// The last answer "who am I" has come and names nobody: not a failure, not a question still on its way.
export function nobodyIsKnown(client: QueryClient): boolean {
  const state = client.getQueryState(ME_KEY);
  return state?.status === 'success' && state.data === null;
}

// Who has signed in is asked from the server and kept only in the store of requests, never in the browser.
export function useMe() {
  return useQuery({ ...WHO_AM_I, staleTime: Infinity, throwOnError: false });
}

export function rolesOf(user: MeResponse): Role[] {
  return ROLES.filter((role) => user.roles.includes(role));
}
