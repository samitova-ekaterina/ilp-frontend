import {
  type MutationFunctionContext,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect } from 'react';
import type { MeResponse } from '../models/api';
import { ME_KEY } from './me';
import { canHearTheOtherTabs, actOnAChangeOfTheUser } from './otherTabs';
import { AnswerOfAnEarlierSession, currentSession, request } from './request';

// The session in which the user pressed the button, kept with the action also while it waits for the network.
const owners = new WeakMap<MutationFunctionContext, symbol>();

type Run<TData, TVariables> = (
  variables: TVariables,
  owner: symbol,
  client: QueryClient,
) => Promise<TData>;

type Settings = {
  // A result of the link or of a new session is shown also when the user has changed meanwhile.
  resultKeptAfterAChange?: boolean;
};

// A tab that cannot hear of a change asks who is signed in before it changes anything of the user it knows.
async function sameUserAsBefore(client: QueryClient, owner: symbol): Promise<void> {
  const known = client.getQueryData<MeResponse | null>(ME_KEY);
  if (canHearTheOtherTabs() || !known) {
    return;
  }
  const now = await request<MeResponse>('/api/v1/users/me', undefined, { owner });
  if (now.email !== known.email) {
    actOnAChangeOfTheUser();
    throw new AnswerOfAnEarlierSession();
  }
}

// An action belongs to the user who started it: it is not sent and its result not shown for anyone else.
export function owned<TData, TVariables = void>(
  run: Run<TData, TVariables>,
  { resultKeptAfterAChange = false }: Settings = {},
) {
  return {
    onMutate: (_variables: TVariables, context: MutationFunctionContext) => {
      owners.set(context, currentSession());
    },
    mutationFn: async (variables: TVariables, context: MutationFunctionContext): Promise<TData> => {
      const owner = owners.get(context) ?? currentSession();
      await sameUserAsBefore(context.client, owner);
      const result = await run(variables, owner, context.client);
      if (!resultKeptAfterAChange && owner !== currentSession()) {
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
