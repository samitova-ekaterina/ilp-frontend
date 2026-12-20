import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type {
  EmailCorrectionRequest,
  PasswordChangeRequest,
  ProfileChangeRequest,
} from '../../../shared/models/api';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import { showTheChange } from '../../../shared/services/me';
import { owned } from '../../../shared/services/owner';
import { type ApiError, isApiError, request } from '../../../shared/services/request';
import { useToasts } from '../../../shared/services/toasts';

const NOT_FOUND = 404;
const NOT_FOUND_CODE = 'common.not-found';

// The texts are of the profile, which its page has loaded before.
// teaching adds the role of a teacher, learning the role of a learner; neither can be taken back.
export function useStartRole(kind: 'teaching' | 'learning') {
  const { t } = useTranslation();
  return useMutation({
    ...owned(async (_: void, owner, client) => {
      await request<void>(`/api/v1/users/me/${kind}`, { method: 'PUT' }, { owner });
      await showTheChange(client);
    }),
    // The message comes also after the window was closed with Cancel while the server answered.
    onSuccess: () =>
      useToasts
        .getState()
        .showDone(t(kind === 'teaching' ? 'profile:teach.done' : 'profile:learn.done')),
  });
}

// The user is not in the group any more, removed by the teacher or with the group gone: the wish is done.
async function leave(groupId: string, owner: symbol): Promise<void> {
  try {
    await request<void>(
      `/api/v1/groups/${encodeURIComponent(groupId)}/membership`,
      { method: 'DELETE' },
      { owner },
    );
  } catch (error) {
    // request gives every failure as an ApiError, an answer without a connection too.
    const failure = error as ApiError;
    if (failure.status !== NOT_FOUND || failure.problem?.code !== NOT_FOUND_CODE) {
      throw error;
    }
  }
}

export function useLeaveGroup() {
  const { t } = useTranslation();
  return useMutation({
    ...owned(async (groupId: string, owner, client) => {
      await leave(groupId, owner);
      await client.refetchQueries({ queryKey: LEARNING_LINKS_KEY });
    }),
    onSuccess: () => useToasts.getState().showDone(t('profile:groups.left')),
  });
}

function sendJson(
  path: string,
  method: 'PATCH' | 'PUT',
  body: unknown,
  owner: symbol,
): Promise<void> {
  return request<void>(
    path,
    { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    { owner },
  );
}

// After each change the profile shows what the server has saved, so "who am I" is asked anew.
export function useChangeProfile() {
  return useMutation({
    ...owned(async (change: ProfileChangeRequest, owner, client) => {
      await sendJson('/api/v1/users/me', 'PATCH', change, owner);
      await showTheChange(client);
    }),
    meta: { refusalShownByForm: true },
  });
}

// The address was confirmed in the meantime, by a link of a letter: there is nothing to correct any more.
const ALREADY_CONFIRMED = 'user.email-already-confirmed';

function isConfirmedAlready(error: unknown): boolean {
  return isApiError(error) && error.problem?.code === ALREADY_CONFIRMED;
}

// The page of the correction leads back to the profile once the address is confirmed, so the reason goes in a message.
export function useCorrectEmail() {
  const { t } = useTranslation();
  return useMutation({
    ...owned(async (correction: EmailCorrectionRequest, owner, client) => {
      try {
        await sendJson('/api/v1/users/me/email', 'PUT', correction, owner);
      } catch (error) {
        if (isConfirmedAlready(error)) {
          await showTheChange(client);
        }
        throw error;
      }
      await showTheChange(client);
    }),
    onError: (error) => {
      if (isConfirmedAlready(error)) {
        useToasts.getState().showDone(t(`refusals.${ALREADY_CONFIRMED}`));
      }
    },
    meta: { refusalShownByForm: true },
  });
}

export function useChangePassword() {
  return useMutation({
    ...owned(async (change: PasswordChangeRequest, owner, client) => {
      await sendJson('/api/v1/users/me/password', 'PUT', change, owner);
      await showTheChange(client);
    }),
    meta: { refusalShownByForm: true },
  });
}
