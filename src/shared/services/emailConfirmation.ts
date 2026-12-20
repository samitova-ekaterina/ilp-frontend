import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { showTheChange } from './me';
import { owned } from './owner';
import { currentSession, isApiError, request } from './request';
import { useToasts } from './toasts';

// The one refusal of a new letter with this status: the address is confirmed already.
const CONFLICT = 409;

// The link of a letter works once: its result is kept for the session of the tab, also when the page opens anew.
export const EMAIL_CONFIRMED_KEY = ['email-confirmation', 'done'];

// The result is shown only to the session in which the link was confirmed, and only for the last link.
export function useConfirmedInThisSession(): boolean {
  return useQueryClient().getQueryData(EMAIL_CONFIRMED_KEY) === currentSession();
}

// The confirmation is open without a sign-in; a signed-in user then gets the new state of the address at once.
export function useConfirmEmail() {
  return useMutation({
    ...owned(
      async (value: string, owner, client) => {
        client.removeQueries({ queryKey: EMAIL_CONFIRMED_KEY });
        await request<void>(
          '/api/v1/email-confirmations',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ value }),
          },
          { owner, keptAfterAChange: true },
        );
        client.setQueryDefaults(EMAIL_CONFIRMED_KEY, { gcTime: Infinity });
        client.setQueryData(EMAIL_CONFIRMED_KEY, currentSession());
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
    ...owned((_: void, owner) =>
      request<void>('/api/v1/email-confirmation-letters', { method: 'POST' }, { owner }),
    ),
    onSuccess: () => useToasts.getState().showDone(t('emailLine.sent')),
    onError: (error) => {
      // Confirmed on another device in the meantime: the line asking for it goes.
      if (isApiError(error) && error.status === CONFLICT) {
        void showTheChange(client);
      }
    },
  });
}
