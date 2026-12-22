import {
  type MutationFunctionContext,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { MeResponse } from '../models/api';
import { isTheSameUser, ME_KEY } from './me';
import { answered, goingOut, numberOf, type OnceAtATime, takeBack } from './oneAtATime';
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
const numbers = new WeakMap<MutationFunctionContext, { action: OnceAtATime; number: symbol }>();

// What an action gives each of its requests: whose it is and the check before each change is sent.
export type Owner = Required<Pick<Asked, 'owner' | 'beforeSending'>>;

type Run<TData, TVariables> = (
  variables: TVariables,
  owner: Owner,
  client: QueryClient,
) => Promise<TData>;

type Settings = {
  // A result of the link or of a new session is shown also when the user has changed meanwhile.
  resultKeptAfterAChange?: boolean;
  // An action asked for once at a time in the whole tab, which Cancel or leaving its page takes back until it goes.
  action?: OnceAtATime;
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
  { resultKeptAfterAChange = false, action }: Settings = {},
) {
  return {
    onMutate: (_variables: TVariables, context: MutationFunctionContext) => {
      owners.set(context, currentSession());
      rememberTheWindowOf(context);
      if (action !== undefined) {
        numbers.set(context, { action, number: numberOf(action) });
      }
    },
    mutationFn: async (variables: TVariables, context: MutationFunctionContext): Promise<TData> => {
      const owner = owners.get(context) ?? currentSession();
      const once = numbers.get(context);
      const theUserHasChanged = () => !resultKeptAfterAChange && owner !== currentSession();
      const beforeSending = async () => {
        await sameUserAsBefore(context.client);
        if (once !== undefined) {
          goingOut(once.action, once.number);
        }
      };
      let result: TData;
      try {
        result = await run(variables, { owner, beforeSending }, context.client);
      } catch (error) {
        // A refusal is the user's who sent it: after a change it is not shown to the user there is now.
        if (theUserHasChanged()) {
          throw new AnswerOfAnEarlierSession();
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

// A sign-in or a new account not sent yet, waiting for the network or for the token, is not sent once its page is left.
export function useNotSentAfterLeaving(mutationKey: readonly unknown[], action: OnceAtATime): void {
  const client = useQueryClient();
  useEffect(
    () => () => {
      takeBack(action);
      const actions = client.getMutationCache();
      for (const waiting of actions.findAll({ mutationKey, exact: true })) {
        if (waiting.state.isPaused) {
          actions.remove(waiting);
        }
      }
    },
    [client, mutationKey, action],
  );
}
