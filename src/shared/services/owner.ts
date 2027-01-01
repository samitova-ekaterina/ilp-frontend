import {
  type MutationFunctionContext,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import type { createBrowserRouter } from 'react-router';
import type { MeResponse } from '../models/api';
import {
  type Followed,
  followFromThePress,
  isOutOfDate,
  noteALostTry,
  noteAnActionDone,
} from './laterChoices';
import {
  hasMissedAChange,
  isTheEndOfTheSession,
  isTheSameUser,
  ME_KEY,
  theQuestions,
  theUserRightNow,
} from './me';
import {
  type ActionKey,
  ActionTakenBack,
  answered,
  backToWaiting,
  endTheLink,
  failTheLink,
  goingOut,
  holdBack,
  isTakenBack,
  nameOf,
  numberOf,
  type OnceAtATime,
  takeBack,
} from './actions';
import {
  actOnAChangeOfTheUser,
  canHearTheOtherTabs,
  tellTheActionDone,
  tellTheChangeOfTheProfile,
} from './otherTabs';
import { ChangedElsewhere, refusalOf, RefusedToAGuest } from './refusals';
import {
  AnswerOfAnEarlierSession,
  ApiError,
  type Asked,
  currentSession,
  isApiError,
  NETWORK_FAILURE,
  SERVER_ERROR,
} from './request';
import { openAddress, rememberTheAddresses } from './openAddress';
import {
  addressOfTheForm,
  formOf,
  isFormOpen,
  letTheOpenFormsTell,
  pausedSince,
  rememberThePause,
  timesLifted,
} from './shownRefusal';
import { rememberTheWindowOf } from './toastHost';
import { isTheSameAddress } from './thePage';
import { useToasts } from './toasts';

// The session in which the user pressed the button, kept with the action also while it waits for the network.
const owners = new WeakMap<MutationFunctionContext, symbol>();
// An action asked for once at a time and its number, which its request checks right before it goes.
const numbers = new WeakMap<MutationFunctionContext, { action: ActionKey; number: symbol }>();

// The action followed from its press on: what another tab has changed since then makes it out of date.
const followed = new WeakMap<MutationFunctionContext, Followed>();

function mayBeSavedAlready(error: unknown): boolean {
  return isApiError(error) && (error.status === NETWORK_FAILURE || error.status >= SERVER_ERROR);
}

// The form an action was asked from: the form shows the result itself, unless the user has left it.
const askedFrom = new WeakMap<
  MutationFunctionContext,
  { action: ActionKey; form: symbol; at: string | null }
>();

// The form of the action is gone, or going: its result would be seen by nobody there and is told as a message.
export function isLeft(context: MutationFunctionContext): boolean {
  const asked = askedFrom.get(context);
  return asked !== undefined && (hasLeft(asked.at) || !isFormOpen(asked.action, asked.form));
}

// The form an action was asked from, or nothing for a switch, a row or a question window.
export function askedOnTheForm(context: MutationFunctionContext): symbol | undefined {
  return askedFrom.get(context)?.form;
}

// The name of the action, the same for every link of one kind.
export function actionOf(context: MutationFunctionContext): string | undefined {
  const asked = numbers.get(context);
  return asked && nameOf(asked.action);
}

// Another form of the action is open now: it shows a pause of the server by its own count.
export function isAskedOnAFormOpenedAgain(context: MutationFunctionContext): boolean {
  const asked = askedFrom.get(context);
  if (asked === undefined || hasLeft(asked.at)) {
    return false;
  }
  const open = formOf(asked.action);
  return open !== null && open !== asked.form;
}

// What an action gives each of its requests: whose it is and the check before each change is sent.
export type Owner = Required<Pick<Asked, 'owner' | 'onRefusedToken' | 'onAccepted'>> & {
  // The last look at what is sent is given to this check and not done before it: the check itself may wait for the
  // server, and what is sent may change meanwhile.
  beforeSending: (lastLook?: () => void | Promise<void>) => Promise<void>;
};

type Run<TData, TVariables> = (
  variables: TVariables,
  owner: Owner,
  client: QueryClient,
  link: LinkRecord,
) => Promise<TData>;

// The result of a link of a letter, written for the asking it belongs to.
type LinkRecord = {
  end: (signedIn?: boolean | null) => void;
  fail: (failure: unknown) => void;
};

// What the store of the actions keeps from the press on.
type Pressed = { action: ActionKey };

type Settings<TVariables> = {
  // Without a name no action is written, and an action by a link of a letter is known only with its link.
  action: ActionKey | ((variables: TVariables) => ActionKey);
  // A result of the link or of a new session is shown also when the user has changed meanwhile.
  resultKeptAfterAChange?: boolean;
  // The saved data the action changes: when another tab has changed them since the press, the action is not sent.
  saved?: (user: MeResponse) => string | null;
  // What the server makes of the user with this choice. Not named for a role or a letter: nothing is chosen in them.
  makes?: (variables: TVariables) => Partial<MeResponse>;
  // The actions which, done in another tab since the press, make this one out of date also with the same data saved.
  outdatedBy?: readonly OnceAtATime[];
  // To lose the choice that takes a consent back is worse than to ask again, so only a later press heard of holds it.
  takesBack?: (variables: TVariables) => boolean;
  // What was typed is worth another try: the user is told why it is not saved. Otherwise the screen shows it all.
  toldWhenOutdated?: boolean;
};

function knownUser(client: QueryClient): MeResponse | null | undefined {
  return client.getQueryData<MeResponse | null>(ME_KEY);
}

// The end of a session is told to nobody where nobody is signed in: a guest gets it as a refusal of the action.
function asToldHere(client: QueryClient, error: unknown): unknown {
  return isApiError(error) && isTheEndOfTheSession(error) && !knownUser(client)
    ? new RefusedToAGuest(error)
    : error;
}

// A tab that cannot hear of a change asks who is signed in before each change it sends for the user it knows.
async function sameUserAsBefore(
  client: QueryClient,
  asksAnyway: boolean,
): Promise<MeResponse | null | undefined> {
  const known = knownUser(client);
  if ((canHearTheOtherTabs() && !asksAnyway) || !known) {
    return known;
  }
  const now = await theUserRightNow(client, known);
  if (!isTheSameUser(known, now)) {
    actOnAChangeOfTheUser();
    throw new AnswerOfAnEarlierSession();
  }
  return now;
}

// An action belongs to the user who started it: it is not sent and its result not shown for anyone else.
export function owned<TData, TVariables = void>(
  run: Run<TData, TVariables>,
  {
    resultKeptAfterAChange = false,
    action,
    saved,
    makes,
    outdatedBy = [],
    takesBack,
    toldWhenOutdated = false,
  }: Settings<TVariables>,
) {
  return {
    onMutate: (variables: TVariables, context: MutationFunctionContext): Pressed => {
      owners.set(context, currentSession());
      rememberTheWindowOf(context);
      const key = typeof action === 'function' ? action(variables) : action;
      const onlyByALaterPress = takesBack?.(variables) ?? false;
      followed.set(
        context,
        followFromThePress(nameOf(key), knownUser(context.client), {
          pressed: Date.now(),
          newsFrom: theQuestions().newsFrom,
          outdatedBy,
          onlyByALaterPress,
          saved: onlyByALaterPress ? undefined : saved,
        }),
      );
      numbers.set(context, { action: key, number: numberOf(key) });
      // Asked anew: what was told of the last asking is no news any more.
      useToasts.getState().forgetTheRefusals(nameOf(key));
      const form = formOf(key);
      if (form !== null) {
        askedFrom.set(context, { action: key, form, at: addressOfTheForm(key, form) });
      }
      return { action: key };
    },
    mutationFn: async (variables: TVariables, context: MutationFunctionContext): Promise<TData> => {
      const owner = owners.get(context) ?? currentSession();
      // The press has always come first: onMutate runs before this for every action.
      const once = numbers.get(context)!;
      const theUserHasChanged = () => !resultKeptAfterAChange && owner !== currentSession();
      const waiting = followed.get(context)!;
      let sent = false;
      // Until the request goes, the lifts are counted from the start: the last count is the one of the sending.
      let liftedAtTheSending = timesLifted(once.action);
      const beforeSending: Owner['beforeSending'] = async (lastLook) => {
        const now = await sameUserAsBefore(
          context.client,
          saved !== undefined && hasMissedAChange(),
        );
        await lastLook?.();
        if (isOutOfDate(waiting, { user: now, asked: theQuestions().answered })) {
          throw toldWhenOutdated ? new ChangedElsewhere() : new ActionTakenBack();
        }
        // Another link of the kind has been answered with a pause since the press: it counts for this one too.
        if ((pausedSince(once.action) ?? 0) >= waiting.pressed) {
          holdBack(once.action, once.number);
        }
        goingOut(once.action, once.number);
        sent = true;
        liftedAtTheSending = timesLifted(once.action);
      };
      const onRefusedToken = () => {
        sent = false;
        backToWaiting(once.action, once.number);
        // Left after it was sent: there is no second try, so no new token is waited for either.
        if (isTakenBack(once.action, once.number)) {
          throw new ActionTakenBack();
        }
      };
      const onAccepted = () => {
        noteAnActionDone(nameOf(once.action));
        // Only for the actions that may still hold another one back: nobody asks about the others.
        if (outdatedBy.length > 0) {
          tellTheActionDone({ done: nameOf(once.action), pressedAt: waiting.pressed });
        }
      };
      let result: TData;
      try {
        result = await run(
          variables,
          { owner, beforeSending, onRefusedToken, onAccepted },
          context.client,
          {
            end: (signedIn) => endTheLink(once.action, once.number, signedIn),
            fail: (failure) =>
              failTheLink(once.action, once.number, asToldHere(context.client, failure)),
          },
        );
      } catch (caught) {
        const error = asToldHere(context.client, caught);
        // A refusal is the user's who sent it: after a change it is not shown to the user there is now.
        if (theUserHasChanged()) {
          throw new AnswerOfAnEarlierSession();
        }
        if (sent && makes && mayBeSavedAlready(error)) {
          // The other tabs ask what is saved and compare it with what waits there.
          tellTheChangeOfTheProfile();
          if (waiting.onlyByALaterPress) {
            // May not be saved, so it is told as the earliest press: that holds back a consent, never another refusal.
            tellTheActionDone({ done: nameOf(once.action), pressedAt: 0 });
          } else {
            noteALostTry(nameOf(once.action), makes(variables), theQuestions().asked);
          }
        }
        // Taken back while the token was asked for: a failure of the token is no news for a user who has left.
        if (!sent && isTakenBack(once.action, once.number)) {
          throw new ActionTakenBack();
        }
        // The pause is over, so its time is told no more; away from the form a message would only speak of what is past.
        if (
          isApiError(error) &&
          error.retryAfterSeconds !== null &&
          timesLifted(once.action) !== liftedAtTheSending
        ) {
          throw formOf(once.action) === null
            ? new ActionTakenBack()
            : new ApiError(error.status, error.problem, error);
        }
        // A pause holds the action also when its form was left before the answer came.
        if (isApiError(error)) {
          const refusal = refusalOf(error);
          if (refusal !== null) {
            rememberThePause(once.action, refusal);
          }
        }
        throw error;
      } finally {
        answered(once.action, once.number);
      }
      if (theUserHasChanged()) {
        throw new AnswerOfAnEarlierSession();
      }
      return result;
    },
  };
}

type Router = Pick<ReturnType<typeof createBrowserRouter>, 'state' | 'subscribe'>;
type Place = Router['state']['location'];
type Way = { from: Place; to: Place };

// What is to be done once the user starts to go somewhere: a form left on that way takes its action back.
const onEachWay = new Set<(way: Way) => void>();

function onEachWayTaken(act: (way: Way) => void): () => void {
  onEachWay.add(act);
  return () => {
    onEachWay.delete(act);
  };
}

let onTheWay = false;

// The entry of the history stays the one of the page left until the next page has loaded.
export function isOnTheWayToAnotherPage(): boolean {
  return onTheWay;
}

// The user has chosen another page than the one at this address, which may still be on the screen.
export function hasLeft(address: string | null): boolean {
  const open = openAddress();
  return onTheWay || (open !== null && (address === null || !isTheSameAddress(address, open)));
}

// Heard from the router itself, in the very press: the page left stays on the screen while the next one is loading,
// and a page drawn a moment later would let the network, back at that moment, send what must not go.
export function hearOfEveryLeaving(router: Router): () => void {
  let place = router.state.location;
  let chosen = place;
  rememberTheAddresses(place.pathname, place.pathname);
  const forget = router.subscribe(({ navigation, location }) => {
    const next = navigation.location ?? location;
    const way = next === chosen ? null : { from: place, to: next };
    chosen = next;
    place = location;
    const wasOnTheWay = onTheWay;
    onTheWay = !isTheSameAddress(next.pathname, location.pathname);
    const arrived = !onTheWay && (wasOnTheWay || location.pathname !== openAddress());
    rememberTheAddresses(location.pathname, next.pathname);
    if (arrived) {
      letTheOpenFormsTell();
    }
    if (way !== null) {
      onEachWay.forEach((act) => act(way));
    }
  });
  return () => {
    forget();
    onTheWay = false;
    rememberTheAddresses(null, null);
  };
}

// An action not sent yet is taken back, and nothing of what it was asked with stays in the store of the actions.
function takeBackNotSent(client: QueryClient, action: ActionKey): boolean {
  let takenBack = takeBack(action);
  const mutations = client.getMutationCache();
  for (const waiting of mutations.getAll()) {
    const asked = waiting.state.context as Pressed | undefined;
    // It keeps what was typed, a password too.
    if (waiting.state.isPaused && asked?.action === action) {
      mutations.remove(waiting);
      takenBack = true;
    }
  }
  return takenBack;
}

// Cancel of a question window: what has not gone yet does not go, what has gone waits for its answer.
export function useCancelNotSent(action: ActionKey, forget: () => void): () => void {
  const client = useQueryClient();
  return () => {
    if (takeBackNotSent(client, action)) {
      forget();
    }
  };
}

function toAnotherPage({ from, to }: Way): boolean {
  return !isTheSameAddress(to.pathname, from.pathname);
}

// A change as a password, not sent yet and waiting for the network or for the token, is not sent once its form
// is left or closed by another one. The user may still stay, when the next page is given up while it is loading:
// the form then opens again, because its action is not on its way any more.
// A page may show different forms at one address, as the page of a link of a letter: it says itself which way leaves it.
export function useNotSentAfterLeaving(
  action: ActionKey,
  openTheForm: () => void,
  leavesTheForm: (to: Place) => boolean = () => false,
): void {
  const client = useQueryClient();
  const openAgain = useEffectEvent(openTheForm);
  const leaves = useEffectEvent((way: Way) => toAnotherPage(way) || leavesTheForm(way.to));
  useEffect(() => {
    const forget = onEachWayTaken((way) => {
      if (leaves(way) && takeBackNotSent(client, action)) {
        openAgain();
      }
    });
    return () => {
      forget();
      takeBackNotSent(client, action);
    };
  }, [client, action]);
}
