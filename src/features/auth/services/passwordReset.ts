import { useMutation } from '@tanstack/react-query';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { askWhetherStillSignedIn } from '../../../shared/services/me';
import {
  endTheAttempt,
  failTheAttempt,
  startAnAttempt,
} from '../../../shared/services/letterAttempts';
import { owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';

const JSON_TYPE = { 'Content-Type': 'application/json' };

// The answer is the same for any address: it does not tell whether an account has it.
export function useSendPasswordResetLetter() {
  return useMutation({
    ...owned(
      (form: PasswordResetLetterRequest, asked) =>
        request<void>(
          '/api/v1/password-reset-letters',
          { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(form) },
          asked,
        ),
      { action: 'password-reset-letter' },
    ),
    meta: { refusalShownByForm: true },
  });
}

// The server ends every session of the owner of the link only: whether this tab is still signed in is asked.
export function useResetPassword() {
  return useMutation({
    ...owned(
      async (form: PasswordResetRequest, asked, client) => {
        // The link works once: its result is kept for the page opened anew in the same place without the link.
        const attempt = startAnAttempt('password-reset');
        try {
          await request<void>(
            '/api/v1/password-resets',
            { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(form) },
            { ...asked, keptAfterAChange: true },
          );
        } catch (error) {
          failTheAttempt('password-reset', attempt, error);
          throw error;
        }
        const now = await askWhetherStillSignedIn(client);
        // The page says that a user is still signed in only when the answer has named one.
        endTheAttempt('password-reset', attempt, now === undefined ? null : now !== null);
        return now;
      },
      { resultKeptAfterAChange: true },
    ),
    meta: { refusalShownByForm: true },
  });
}
