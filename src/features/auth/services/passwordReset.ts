import { useMutation } from '@tanstack/react-query';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { askWhetherStillSignedIn } from '../../../shared/services/me';
import { owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';

const JSON_TYPE = { 'Content-Type': 'application/json' };

// The answer is the same for any address: it does not tell whether an account has it.
export function useSendPasswordResetLetter() {
  return useMutation({
    ...owned((form: PasswordResetLetterRequest, owner) =>
      request<void>(
        '/api/v1/password-reset-letters',
        { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(form) },
        { owner },
      ),
    ),
    meta: { refusalShownByForm: true },
  });
}

// The server ends every session of the owner of the link only: whether this tab is still signed in is asked.
export function useResetPassword() {
  return useMutation({
    ...owned(
      async (form: PasswordResetRequest, owner, client) => {
        await request<void>(
          '/api/v1/password-resets',
          { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(form) },
          { owner, keptAfterAChange: true },
        );
        return askWhetherStillSignedIn(client);
      },
      { resultKeptAfterAChange: true },
    ),
    meta: { refusalShownByForm: true },
  });
}
