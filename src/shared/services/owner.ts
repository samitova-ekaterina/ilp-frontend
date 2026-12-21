import {
  type MutationFunctionContext,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { MeResponse } from '../models/api';
import { ME_KEY } from './me';
import { canHearTheOtherTabs, actOnAChangeOfTheUser } from './otherTabs';
import { AnswerOfAnEarlierSession, type Asked, currentSession, request } from './request';
import { rememberTheWindowOf } from './toastHost';

// The session in which the user pressed the button, kept with the action also while it waits for the network.
const owners = new WeakMap<MutationFunctionContext, symbol>();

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
};

// A tab that cannot hear of a change asks who is signed in before each change it sends for the user it knows.
async function sameUserAsBefore(client: QueryClient): Promise<void> {
  const known = client.getQueryData<MeResponse | null>(ME_KEY);
  if (canHearTheOtherTabs() || !known) {
    return;
  }
  const now = await request<MeResponse>('/api/v1/users/me');
  if (now.email !== known.email) {
    actOnAChangeOfTheUser();
    throw new AnswerOfAnEarlierSession();
  }
}

export function ownerOf(context: MutationFunctionContext): symbol | undefined {
  return owners.get(context);
}

// An action belongs to the user who started it: it is not sent and its result not shown for anyone else.
export function owned<TData, TVariables = void>(
  run: Run<TData, TVariables>,
  { resultKeptAfterAChange = false }: Settings = {},
) {
  return {
    onMutate: (_variables: TVariables, context: MutationFunctionContext) => {
      owners.set(context, currentSession());
      rememberTheWindowOf(context);
    },
    mutationFn: async (variables: TVariables, context: MutationFunctionContext): Promise<TData> => {
      const owner = owners.get(context) ?? currentSession();
      const theUserHasChanged = () => !resultKeptAfterAChange && owner !== currentSession();
      let result: TData;
      try {
        result = await run(
          variables,
          { owner, beforeSending: () => sameUserAsBefore(context.client) },
          context.client,
        );
      } catch (error) {
        // A refusal is the user's who sent it: after a change it is not shown to the user there is now.
        throw theUserHasChanged() ? new AnswerOfAnEarlierSession() : error;
      }
      if (theUserHasChanged()) {
        throw new AnswerOfAnEarlierSession();
      }
      return result;
    },
  };
}

// A sign-in or a new account that waits for the network is not sent once the user has left its page.
export function useNotSentAfterLeaving(mutationKey: readonly unknown[]): void {
  const client = useQueryClient();
  useEffect(
    () => () => {
      const actions = client.getMutationCache();
      for (const action of actions.findAll({ mutationKey, exact: true })) {
        if (action.state.isPaused) {
          actions.remove(action);
        }
      }
    },
    [client, mutationKey],
  );
}
