import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { forgetTheUser } from '../../../shared/services/me';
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

// The server ends every session of the user with the new password, this one too: the page says to sign in again.
export function useResetPassword() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (form: PasswordResetRequest) =>
      request<void>('/api/v1/password-resets', {
        method: 'POST',
        headers: JSON_TYPE,
        body: JSON.stringify(form),
      }),
    onSuccess: () => forgetTheUser(client, { tellThatTheSessionEnded: false }),
    meta: { refusalShownByForm: true },
  });
}
