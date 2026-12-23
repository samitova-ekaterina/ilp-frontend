import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { PasswordResetLetterRequest, PasswordResetRequest } from '../../../shared/models/api';
import { ofTheLink } from '../../../shared/services/actions';
import {
  askWhetherStillSignedIn,
  showTheChange,
  showTheEndOfTheSession,
} from '../../../shared/services/me';
import { isTheLinkOpen } from '../../../shared/services/linkValue';
import { isLeft, isOnTheWayToAnotherPage, owned } from '../../../shared/services/owner';
import { tellTheNewPassword } from '../../../shared/services/otherTabs';
import { forgetThePauseOf } from '../../../shared/services/shownRefusal';
import { useToasts } from '../../../shared/services/toasts';
import { windowOf } from '../../../shared/services/toastHost';
import { request } from '../../../shared/services/request';
import { SIGN_IN_PATH } from '../../../shared/services/session';

const JSON_TYPE = { 'Content-Type': 'application/json' };

// The answer is the same for any address: it does not tell whether an account has it.
export function useSendPasswordResetLetter() {
  const { t } = useTranslation();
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
    // The form open still says it under the field of the address.
    onSuccess: (_data, _variables, _result, context) => {
      if (isLeft(context)) {
        useToasts.getState().showDone(t('auth:forgotPassword.sent'), windowOf(context));
      }
    },
    meta: { refusalShownByForm: true, nameOfTheForm: 'auth:forgotPassword.title' },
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
        // The server has lifted the pause of the sign-in for the owner of the link; for anyone else it says it again.
        forgetThePauseOf('sign-in');
        // Its sessions have ended in every tab: each asks whether its user is still signed in.
        tellTheNewPassword();
        const now = await askWhetherStillSignedIn(client);
        // The page says that a user is still signed in only when the answer has named one.
        record.end(now === undefined ? null : now !== null);
        return now;
      },
      { resultKeptAfterAChange: true, action: () => keyOf({ link }) },
    ),
    meta: {
      refusalShownByForm: true,
      nameOfTheForm: 'auth:resetPassword.title',
      refusalKeptByThePage: true,
    },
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
    // A user still signed in is told by the page of the link, which knows it from the answer itself;
    // a second failure is shown by the frame.
    if (now !== null) {
      return;
    }
    if (isTheLinkOpen(link) && !isOnTheWayToAnotherPage()) {
      await navigate(SIGN_IN_PATH);
    } else {
      // The user has gone on, to a page of the session that has ended or to another link.
      showTheEndOfTheSession();
    }
  };
  return { checking, signIn };
}
