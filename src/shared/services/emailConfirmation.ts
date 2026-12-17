import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { fetchMe, ME_KEY } from './me';
import { isApiError, request } from './request';
import { useToasts } from './toasts';

// The one refusal of a new letter with this status: the address is confirmed already.
const CONFLICT = 409;

// The confirmation is open without a sign-in; a signed-in user then gets the new state of the address at once.
export function useConfirmEmail() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (value: string) => {
      await request<void>('/api/v1/email-confirmations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value }),
      });
      await client.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 });
    },
    meta: { refusalShownByForm: true },
  });
}

// A new letter goes to a signed-in user whose address is not confirmed; a pause is told by the common handler.
export function useSendConfirmationLetter() {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: () => request<void>('/api/v1/email-confirmation-letters', { method: 'POST' }),
    onSuccess: () => useToasts.getState().showDone(t('emailLine.sent')),
    onError: (error) => {
      // Confirmed on another device in the meantime: the line asking for it goes.
      if (isApiError(error) && error.status === CONFLICT) {
        void client.invalidateQueries({ queryKey: ME_KEY });
      }
    },
  });
}
