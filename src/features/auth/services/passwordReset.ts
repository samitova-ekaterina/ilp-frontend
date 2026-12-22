import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { ofTheLink, sayThatAUserIsSignedIn } from '../../../shared/services/actions';
import {
  askWhetherStillSignedIn,
  showTheChange,
  showTheEndOfTheSession,
} from '../../../shared/services/me';
import { isTheLinkOpen } from '../../../shared/services/linkValue';
import { isOnTheWayToAnotherPage, owned } from '../../../shared/services/owner';
import { request } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';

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

const keyOf = ({ link }: { link: string }) => ofTheLink('password-reset', link);

// The server ends every session of the owner of the link only: whether this tab is still signed in is asked.
export function useResetPassword(link: string) {
  return useMutation({
    ...owned(
      async (form: PasswordResetRequest, asked, client, record) => {
        // The link works once: its result is kept for its page opened anew without the value.
        try {
          await request<void>(
            '/api/v1/password-resets',
            { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(form) },
            { ...asked, keptAfterAChange: true },
          );
        } catch (error) {
          record.fail(error);
          throw error;
        }
        const now = await askWhetherStillSignedIn(client);
        // The page says that a user is still signed in only when the answer has named one.
        record.end(now === undefined ? null : now !== null);
        return now;
      },
      { resultKeptAfterAChange: true, action: () => keyOf({ link }) },
    ),
    meta: { refusalShownByForm: true },
  });
}

// The check after the new password has failed, so the user shown may have no session any more: who is signed in
// is asked before the way to the sign-in. A second failure is shown by the frame, with Try again.
export function useSignInAfterTheCheck(link: string) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(false);
  const signIn = async () => {
    setChecking(true);
    let now = await askWhetherStillSignedIn(client);
    if (now === undefined) {
      now = await showTheChange(client);
    }
    setChecking(false);
    if (now === undefined) {
      return;
    }
    if (now !== null) {
      sayThatAUserIsSignedIn(keyOf({ link }));
    } else if (isTheLinkOpen(link) && !isOnTheWayToAnotherPage()) {
      await navigate(SIGN_IN_PATH);
    } else {
      // The user has gone on, to a page of the session that has ended or to another link.
      showTheEndOfTheSession();
    }
  };
  return { checking, signIn };
}
