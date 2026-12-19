import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { askWhetherStillSignedIn } from '../../../shared/services/me';
import { request } from '../../../shared/services/request';

const JSON_TYPE = { 'Content-Type': 'application/json' };

// The answer is the same for any address: it does not tell whether an account has it.
export function useSendPasswordResetLetter() {
  return useMutation({
    mutationFn: (form: PasswordResetLetterRequest) =>
      request<void>('/api/v1/password-reset-letters', {
        method: 'POST',
        headers: JSON_TYPE,
        body: JSON.stringify(form),
      }),
    meta: { refusalShownByForm: true },
  });
}

// The server ends every session of the owner of the link only: whether this tab is still signed in is asked.
export function useResetPassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (form: PasswordResetRequest) => {
      await request<void>('/api/v1/password-resets', {
        method: 'POST',
        headers: JSON_TYPE,
        body: JSON.stringify(form),
      });
      return askWhetherStillSignedIn(client);
    },
    meta: { refusalShownByForm: true },
  });
}
