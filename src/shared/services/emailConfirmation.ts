import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { showAndTellTheChange } from './me';
import { owned } from './owner';
import { askOnce, ofTheLink, useOnItsWay } from './actions';
import { isApiError, request } from './request';
import { windowOf } from './toastHost';
import { useToasts } from './toasts';

// The one refusal of a new letter with this status: the address is confirmed already.
const CONFLICT = 409;

// The value of a link of a letter and the name of the link, under which its result is kept.
export type OfALetter = { value: string; link: string };

const keyOf = ({ link }: { link: string }) => ofTheLink('email-confirmation', link);

// The confirmation is open without a sign-in; a signed-in user then gets the new state of the address at once.
export function useConfirmEmail() {
  return useMutation({
    ...owned(
      async ({ value }: OfALetter, asked, client, record) => {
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
          // The link of a letter works once: its result is kept for its page opened anew without the value.
          record.fail(error);
          throw error;
        }
        record.end();
        await showAndTellTheChange(client);
      },
      { resultKeptAfterAChange: true, action: keyOf },
    ),
    meta: { refusalShownByForm: true },
  });
}

// A new letter goes to a signed-in user whose address is not confirmed; a pause is told by the common handler.
export function useSendConfirmationLetter() {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    ...owned(
      (_: void, asked) =>
        request<void>('/api/v1/email-confirmation-letters', { method: 'POST' }, asked),
      // A corrected address gets a letter of its own, and another letter would make its link invalid.
      {
        action: 'confirmation-letter',
        saved: ({ email, emailConfirmed }) => `${email} ${emailConfirmed}`,
        outdatedBy: ['confirmation-letter', 'email'],
      },
    ),
    onSuccess: (_data, _variables, _result, context) =>
      useToasts.getState().showDone(t('emailLine.sent'), windowOf(context)),
    onError: (error) => {
      // Confirmed on another device in the meantime: the line asking for it goes.
      if (isApiError(error) && error.status === CONFLICT) {
        void showAndTellTheChange(client);
      }
    },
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
