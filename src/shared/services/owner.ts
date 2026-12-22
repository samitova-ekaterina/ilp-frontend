import {
  type MutationFunctionContext,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import type { createBrowserRouter } from 'react-router';
import type { MeResponse } from '../models/api';
import { isTheSameUser, ME_KEY } from './me';
import {
  type ActionKey,
  ActionTakenBack,
  answered,
  endTheLink,
  failTheLink,
  goingOut,
  isTakenBack,
  numberOf,
  takeBack,
} from './actions';
import { canHearTheOtherTabs, actOnAChangeOfTheUser } from './otherTabs';
import { refusalOf } from './refusals';
import {
  AnswerOfAnEarlierSession,
  type Asked,
  currentSession,
  isApiError,
  request,
} from './request';
import { rememberThePause } from './shownRefusal';
import { rememberTheWindowOf } from './toastHost';

// The session in which the user pressed the button, kept with the action also while it waits for the network.
const owners = new WeakMap<MutationFunctionContext, symbol>();
// An action asked for once at a time and its number, which its request checks right before it goes.
const numbers = new WeakMap<MutationFunctionContext, { action: ActionKey; number: symbol }>();

// What an action gives each of its requests: whose it is and the check before each change is sent.
export type Owner = Required<Pick<Asked, 'owner' | 'beforeSending'>>;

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
type Pressed = { action: ActionKey | undefined };

type Settings<TVariables> = {
  // A result of the link or of a new session is shown also when the user has changed meanwhile.
  resultKeptAfterAChange?: boolean;
  // An action asked for once at a time in the whole tab, which Cancel or leaving its page takes back until it goes.
  // An action by a link of a letter is known only with the link it is sent for.
  action?: ActionKey | ((variables: TVariables) => ActionKey);
};

// A tab that cannot hear of a change asks who is signed in before each change it sends for the user it knows.
async function sameUserAsBefore(client: QueryClient): Promise<void> {
  const known = client.getQueryData<MeResponse | null>(ME_KEY);
  if (canHearTheOtherTabs() || !known) {
    return;
  }
  const now = await request<MeResponse>('/api/v1/users/me');
  if (!isTheSameUser(known, now)) {
    actOnAChangeOfTheUser();
    throw new AnswerOfAnEarlierSession();
  }
}

// An action belongs to the user who started it: it is not sent and its result not shown for anyone else.
export function owned<TData, TVariables = void>(
  run: Run<TData, TVariables>,
  { resultKeptAfterAChange = false, action }: Settings<TVariables> = {},
) {
  return {
    onMutate: (variables: TVariables, context: MutationFunctionContext): Pressed => {
      owners.set(context, currentSession());
      rememberTheWindowOf(context);
      const key = typeof action === 'function' ? action(variables) : action;
      if (key !== undefined) {
        numbers.set(context, { action: key, number: numberOf(key) });
      }
      return { action: key };
    },
    mutationFn: async (variables: TVariables, context: MutationFunctionContext): Promise<TData> => {
      const owner = owners.get(context) ?? currentSession();
      const once = numbers.get(context);
      const theUserHasChanged = () => !resultKeptAfterAChange && owner !== currentSession();
      let sent = false;
      const beforeSending = async () => {
        await sameUserAsBefore(context.client);
        if (once !== undefined) {
          goingOut(once.action, once.number);
          sent = true;
        }
      };
      let result: TData;
      try {
        result = await run(variables, { owner, beforeSending }, context.client, {
          end: (signedIn) => once && endTheLink(once.action, once.number, signedIn),
          fail: (failure) => once && failTheLink(once.action, once.number, failure),
        });
      } catch (error) {
        // A refusal is the user's who sent it: after a change it is not shown to the user there is now.
        if (theUserHasChanged()) {
          throw new AnswerOfAnEarlierSession();
        }
        // Taken back while the token was asked for: a failure of the token is no news for a user who has left.
        if (once !== undefined && !sent && isTakenBack(once.action, once.number)) {
          throw new ActionTakenBack();
        }
        // A pause holds the action also when its form was left before the answer came.
        if (once !== undefined && isApiError(error)) {
          const refusal = refusalOf(error);
          if (refusal !== null) {
            rememberThePause(once.action, refusal);
          }
        }
        throw error;
      } finally {
        if (once !== undefined) {
          answered(once.action, once.number);
        }
      }
      if (theUserHasChanged()) {
        throw new AnswerOfAnEarlierSession();
      }
      return result;
    },
  };
}

// What is to be done once the user starts to leave the page: a form takes its action back.
const onLeaving = new Set<() => void>();

function whenThePageIsLeft(act: () => void): () => void {
  onLeaving.add(act);
  return () => {
    onLeaving.delete(act);
  };
}

let onTheWay = false;

// The entry of the history stays the one of the page left until the next page has loaded.
export function isOnTheWayToAnotherPage(): boolean {
  return onTheWay;
}

type Router = Pick<ReturnType<typeof createBrowserRouter>, 'state' | 'subscribe'>;

// Heard from the router itself, in the very press: the page left stays on the screen while the next one is loading,
// and a page drawn a moment later would let the network, back at that moment, send what must not go.
export function hearOfEveryLeaving(router: Router): () => void {
  let place = router.state.location;
  let chosen = place;
  return router.subscribe(({ navigation, location }) => {
    const next = navigation.location ?? location;
    const isLeft = next !== chosen && next.pathname !== place.pathname;
    chosen = next;
    place = location;
    onTheWay = next.pathname !== location.pathname;
    if (isLeft) {
      onLeaving.forEach((act) => act());
    }
  });
}

// A change as a password, not sent yet and waiting for the network or for the token, is not sent once its form
// is left or closed by another one. The user may still stay, when the next page is given up while it is loading:
// the form then opens again, because its action is not on its way any more.
export function useNotSentAfterLeaving(action: ActionKey, openTheForm: () => void): void {
  const client = useQueryClient();
  const openAgain = useEffectEvent(openTheForm);
  useEffect(() => {
    const leave = () => {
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
    };
    const forget = whenThePageIsLeft(() => {
      if (leave()) {
        openAgain();
      }
    });
    return () => {
      forget();
      leave();
    };
  }, [client, action]);
}
