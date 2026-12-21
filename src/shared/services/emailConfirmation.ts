import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { showTheChange } from './me';
import { owned } from './owner';
import { endTheAttempt, failTheAttempt, startAnAttempt } from './letterAttempts';
import { answered, askOnce, useOnItsWay } from './oneAtATime';
import { isApiError, request } from './request';
import { windowOf } from './toastHost';
import { useToasts } from './toasts';

// The one refusal of a new letter with this status: the address is confirmed already.
const CONFLICT = 409;

// The confirmation is open without a sign-in; a signed-in user then gets the new state of the address at once.
export function useConfirmEmail() {
  return useMutation({
    ...owned(
      async (value: string, asked, client) => {
        // The link of a letter works once: its result is kept for the page opened anew without the link.
        const attempt = startAnAttempt('email-confirmation');
        try {
          await request<void>(
            '/api/v1/email-confirmations',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ value }),
            },
            { ...asked, keptAfterAChange: true },
          );
        } catch (error) {
          failTheAttempt('email-confirmation', attempt, error);
          throw error;
        }
        endTheAttempt('email-confirmation', attempt);
        await showTheChange(client);
      },
      { resultKeptAfterAChange: true },
    ),
    meta: { refusalShownByForm: true },
  });
}

// A new letter goes to a signed-in user whose address is not confirmed; a pause is told by the common handler.
export function useSendConfirmationLetter() {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    ...owned((_: void, asked) =>
      request<void>('/api/v1/email-confirmation-letters', { method: 'POST' }, asked),
    ),
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone(t('emailLine.sent'), windowOf(context)),
    onError: (error) => {
      // Confirmed on another device in the meantime: the line asking for it goes.
      if (isApiError(error) && error.status === CONFLICT) {
        void showTheChange(client);
      }
    },
    onSettled: (_data, _error, _variables, _result, context) =>
      answered('confirmation-letter', context),
  });
}

// One letter at a time for the user: Send again on any page waits for the letter already asked for.
export function useLetterAgain() {
  const send = useSendConfirmationLetter();
  return {
    onItsWay: useOnItsWay('confirmation-letter'),
    ask: () => {
      if (askOnce('confirmation-letter')) {
        send.mutate();
      }
    },
  };
}
