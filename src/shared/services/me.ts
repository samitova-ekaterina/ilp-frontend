import {
  isCancelledError,
  onlineManager,
  type QueryClient,
  type QueryFunctionContext,
  queryOptions,
  useQuery,
} from '@tanstack/react-query';
import { create } from 'zustand';
import type { MeResponse } from '../models/api';
import { rememberTheAcceptedAction } from './acceptedAction';
import { isOnItsWay, sayThatTheUserIsStillSignedIn } from './actions';
import { takeWhatTheDeviceRemembers } from './currentRole';
import { LANGUAGES_KEY } from './languages';
import { canHearTheOtherTabs, type Correction, tellTheChangeOfTheProfile } from './otherTabs';
import {
  type ApiError,
  currentSession,
  isAnswerOfAnEarlierSession,
  isApiError,
  request,
  startAnotherSession,
} from './request';
import { forgetThePauseOf } from './shownRefusal';
import { useToasts } from './toasts';

const UNAUTHORIZED = 401;

export const SESSION_ENDED = 'auth.unauthenticated';
export const ME_KEY = ['me'];

// An answer 401 without a reason of its own: whoever was signed in is not any more.
export function isTheEndOfTheSession(error: ApiError): boolean {
  return error.status === UNAUTHORIZED && (error.problem?.code ?? SESSION_ENDED) === SESSION_ENDED;
}

export function showTheEndOfTheSession(): void {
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

// The own addresses corrected here or in another tab: an answer with one of them names the same user, not another one.
const expected = new Map<string, 'sent' | 'accepted'>();

export function forgetTheCorrections(): void {
  expected.clear();
}

// The server keeps an address without spaces around and in lower case: the answer names it so.
function asKept(address: string): string {
  return address.trim().toLowerCase();
}

export function noteTheCorrection({ address, state }: Correction): void {
  const kept = asKept(address);
  if (state === 'accepted') {
    // The address accepted before it is given up: whoever has it now is another user. One still on its way in another
    // tab stays, and so does one sent later whose answer has come first: that one is the address the server has now.
    for (const [other, itsState] of expected) {
      if (other === kept) {
        break;
      }
      if (itsState === 'accepted') {
        expected.delete(other);
      }
    }
    expected.set(kept, state);
  } else if (state === 'sent') {
    // In the order sent, so an address corrected back is the last one again; it stays accepted.
    const before = expected.get(kept) ?? state;
    expected.delete(kept);
    expected.set(kept, before);
  } else if (expected.get(kept) !== 'accepted') {
    // Not accepted, or no answer to tell it: the address may be the one of the next user.
    expected.delete(kept);
  }
}

// The answer has no number of the user, so the user is known by the address, the one shown or the one just corrected.
export function isTheSameUser(known: MeResponse, now: MeResponse): boolean {
  return now.email === known.email || expected.has(now.email);
}

// Each change of the user opens the page anew: a form keeps nothing typed or chosen for the user before.
const changes = create<{ count: number }>(() => ({ count: 0 }));

export function useChangesOfTheUser(): number {
  return changes((state) => state.count);
}

// What was received or sent for one user must not reach the next one on the same tab.
function forgetWhatWasReceivedAndSent(client: QueryClient): void {
  changes.setState((state) => ({ count: state.count + 1 }));
  // A message of the user before speaks of what is no longer on the screen; no connection is still news.
  useToasts.getState().clear();
  if (!onlineManager.isOnline()) {
    useToasts.getState().show('errors.network');
  }
  forgetTheCorrections();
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

// Every reading of the user has a number, in the order it was asked, also one read only to be compared: what a later
// one has told is newer, whichever answer comes first.
let asked = 0;

// The last question asked because the user may have changed: only its answer tells what there is after that change.
let askedOfAChange = 0;

// The question whose answer is on the screen.
let answered = 0;

function aQuestionOfAChange(): number {
  asked += 1;
  askedOfAChange = asked;
  return asked;
}

// The server counts the letters of each address by itself, so the pause goes with the address given up. Two things tell
// of the new one, in any order: the profile and the answer to the correction. Only the first of them takes the pause
// away: after it a pause is of the new address, or of a still newer one the screen shows already.
export function forgetThePauseOfTheAddressBefore(client: QueryClient, corrected: string): void {
  const inTheOrderSent = [...expected.keys()];
  const shown = client.getQueryData<MeResponse | null>(ME_KEY)?.email ?? '';
  if (inTheOrderSent.indexOf(shown) < inTheOrderSent.indexOf(asKept(corrected))) {
    forgetThePauseOf('confirmation-letter');
  }
}

// The answer names another user than the one shown: the tab forgets the user before, then shows the new one.
function takeTheUser(client: QueryClient, me: MeResponse): void {
  const known = client.getQueryData<MeResponse | null>(ME_KEY);
  if (known && !isTheSameUser(known, me)) {
    startAnotherSession();
    forgetWhatWasReceivedAndSent(client);
  } else if (known && expected.get(me.email) !== 'accepted') {
    forgetThePauseOfTheAddressBefore(client, me.email);
  }
  // Named for the first time in this session: the user starts from the section opened last on the device.
  takeWhatTheDeviceRemembers();
}

// Someone has signed in: neither the end of the earlier session nor a result still unknown is news any more.
function takeTheLastAnswer(client: QueryClient, me: MeResponse, mine: number): void {
  mayHaveEnded = null;
  if (missed !== null && mine > missed.after) {
    missed = null;
  }
  takeTheUser(client, me);
  answered = mine;
  sayThatTheUserIsStillSignedIn();
}

type Question = Pick<QueryFunctionContext, 'client' | 'signal'>;

// The session whose end is no news: a new password may have ended it, and the check after the password has failed.
let mayHaveEnded: symbol | null = null;

// Where the end of the session comes to light only now, the other tabs do not know of it either: each asks itself.
function tellTheEndLeftOpen(): void {
  if (mayHaveEnded === currentSession()) {
    tellTheChangeOfTheProfile();
  }
}

// The session in which the own data have changed, here or in another tab, and no answer asked after that has come yet.
let missed: { session: symbol; after: number } | null = null;

export function hasMissedAChange(): boolean {
  return missed?.session === currentSession();
}

// A link of a letter may have confirmed the address of the user here, or of another account: the next answer tells.
export function noteAChangeNotReadYet(): void {
  missed = { session: currentSession(), after: asked };
}

// The answer "nobody has signed in" is a state of the application, not a failure of the request.
// An answer no longer waited for, as one asked before a change, does nothing at all.
export async function fetchMe({ client, signal }: Question): Promise<MeResponse | null> {
  const mine = aQuestionOfAChange();
  let me: MeResponse;
  try {
    me = await request<MeResponse>('/api/v1/users/me');
  } catch (error) {
    if (signal.aborted) {
      throw error;
    }
    // The user has changed while the question was on its way: it is asked again, of the session there is now.
    if (isAnswerOfAnEarlierSession(error)) {
      return fetchMe({ client, signal });
    }
    if (isApiError(error) && error.status === UNAUTHORIZED) {
      tellTheEndLeftOpen();
      endTheSession(client, mayHaveEnded !== currentSession());
      return null;
    }
    throw error;
  }
  if (signal.aborted) {
    return me;
  }
  takeTheLastAnswer(client, me, mine);
  forgetTheEndOfTheSession();
  rememberTheAcceptedAction(null);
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

// A change of the user's own data that the server has accepted is shown before "who am I" is read anew,
// and stays shown when that answer fails: nothing already done is asked for once more.
export function showAtOnce(client: QueryClient, change: Partial<MeResponse>): void {
  client.setQueryData<MeResponse | null>(ME_KEY, (user) => user && { ...user, ...change });
}

// A change the server has accepted stays done: a failure of the new answer is shown by the frame, in place of the page.
export function showTheChange(client: QueryClient): Promise<MeResponse | null | undefined> {
  return askWhoAmIAnew(client).catch(() => undefined);
}

// The own data changed here: the other tabs show the same user and would go on asking for what is done already.
export function showAndTellTheChange(client: QueryClient): Promise<MeResponse | null | undefined> {
  tellTheChangeOfTheProfile();
  return showTheChange(client);
}

// Whether a reading was asked after every change known of: one told and not asked about yet counts too.
function isOfTheLastChange(number: number): boolean {
  return number >= askedOfAChange && (missed === null || number > missed.after);
}

// The user as read for a comparison, with the number of the question that has told it.
export type Reading = { user: MeResponse | null | undefined; number: number };

// The user known without a question.
export function theUserShown(client: QueryClient): Reading {
  return { user: client.getQueryData<MeResponse | null>(ME_KEY), number: answered };
}

// The user as the server has them now, read only to be compared. What a later question has told counts more, also when
// this one has failed. A change made since, whose answer is still on its way, is not outrun by what was read before it:
// the user is read once more.
export async function theUserRightNow(client: QueryClient): Promise<Reading> {
  for (;;) {
    asked += 1;
    const mine = asked;
    const read = await request<MeResponse>('/api/v1/users/me').then(
      (user) => ({ user }),
      (error: unknown) => ({ error }),
    );
    if ('error' in read && isAnswerOfAnEarlierSession(read.error)) {
      throw read.error;
    }
    if (answered > mine && isOfTheLastChange(answered)) {
      return theUserShown(client);
    }
    if (isOfTheLastChange(mine)) {
      if ('error' in read) {
        throw read.error;
      }
      return { ...read, number: mine };
    }
  }
}

// What a check has read is shown only when it is the latest there is: an answer still on its way was asked before it
// then, and is not waited for.
export function showWhatTheCheckHasFound(client: QueryClient, { user, number }: Reading): void {
  if (!user || number <= answered || !isOfTheLastChange(number)) {
    return;
  }
  void client.cancelQueries({ queryKey: ME_KEY });
  takeTheLastAnswer(client, user, number);
  client.setQueryData(ME_KEY, user);
}

// The screen is left as it is by a check that finds nothing against its action, unless a question has no answer yet or
// has failed: the check has the newer one, and the late answer, or one that names nobody, does not count any more.
export function answerTheQuestionLeftOpen(client: QueryClient, read: Reading): void {
  if (answered < askedOfAChange) {
    showWhatTheCheckHasFound(client, read);
  }
}

type Quietly = { tellTheEnd: boolean; onFailure: () => void };

// Asked beside what is on the screen: a failure leaves the user as known and does not take the place of the page.
async function askQuietly(
  client: QueryClient,
  { tellTheEnd, onFailure }: Quietly,
): Promise<MeResponse | null | undefined> {
  await client.cancelQueries({ queryKey: ME_KEY });
  const mine = aQuestionOfAChange();
  const session = currentSession();
  try {
    const me = await request<MeResponse>('/api/v1/users/me');
    // A later answer, asked after a change made meanwhile, is newer: this one only tells the result of the link.
    if (askedOfAChange === mine && answered < mine) {
      takeTheLastAnswer(client, me, mine);
      client.setQueryData(ME_KEY, me);
    }
    return me;
  } catch (error) {
    // A later answer knows better, whatever the earlier question has come to: a failure, or nobody signed in.
    if (answered > mine && session === currentSession()) {
      return client.getQueryData<MeResponse>(ME_KEY);
    }
    // Asked before another question that is still on its way: only that one tells who is signed in.
    if (askedOfAChange !== mine) {
      return undefined;
    }
    if (!isApiError(error) || error.status !== UNAUTHORIZED) {
      onFailure();
      return undefined;
    }
    tellTheEndLeftOpen();
    forgetTheUser(client, {
      tellThatTheSessionEnded: tellTheEnd && mayHaveEnded !== currentSession(),
    });
    return null;
  }
}

// After a change that may have ended the session of this tab: that nobody is signed in now is no news to tell.
export function askWhetherStillSignedIn(
  client: QueryClient,
): Promise<MeResponse | null | undefined> {
  const session = currentSession();
  return askQuietly(client, {
    tellTheEnd: false,
    onFailure: () => {
      mayHaveEnded = session;
    },
  });
}

// Another tab has changed the own data of the user: the page here shows it and keeps what has been typed in it.
export async function takeTheChangeOfAnotherTab(client: QueryClient): Promise<void> {
  const known = client.getQueryState<MeResponse | null>(ME_KEY);
  // The session the user is ending here may be over already, and its end is then no news.
  // A tab without the channel does not expect its own new address yet and would take it for another user's.
  const waitsForItsOwn = isOnItsWay('sign-out') || (isOnItsWay('email') && !canHearTheOtherTabs());
  if (known?.data === null) {
    return;
  }
  noteAChangeNotReadYet();
  if (waitsForItsOwn) {
    return;
  }
  // Nothing is shown yet: the answer on its way may have been asked before the change.
  if (known?.data === undefined || known.status === 'error') {
    await showTheChange(client);
    return;
  }
  await askQuietly(client, { tellTheEnd: true, onFailure: () => {} });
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
  takeWhatTheDeviceRemembers();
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
