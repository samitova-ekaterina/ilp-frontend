import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { LEARNING_LINKS_KEY } from '../../../shared/services/learningLinks';
import { fetchMe, ME_KEY } from '../../../shared/services/me';
import { type ApiError, request } from '../../../shared/services/request';
import { useToasts } from '../../../shared/services/toasts';

const NOT_FOUND = 404;
const NOT_FOUND_CODE = 'common.not-found';

// The texts are of the profile, which its page has loaded before.
// teaching adds the role of a teacher, learning the role of a learner; neither can be taken back.
export function useStartRole(kind: 'teaching' | 'learning') {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: async () => {
      await request<void>(`/api/v1/users/me/${kind}`, { method: 'PUT' });
      await client.fetchQuery({ queryKey: ME_KEY, queryFn: fetchMe, staleTime: 0 });
    },
    // The message comes also after the window was closed with Cancel while the server answered.
    onSuccess: () =>
      useToasts
        .getState()
        .showDone(t(kind === 'teaching' ? 'profile:teach.done' : 'profile:learn.done')),
  });
}

// The user is not in the group any more, removed by the teacher or with the group gone: the wish is done.
async function leave(groupId: string): Promise<void> {
  try {
    await request<void>(`/api/v1/groups/${encodeURIComponent(groupId)}/membership`, {
      method: 'DELETE',
    });
  } catch (error) {
    // request gives every failure as an ApiError, an answer without a connection too.
    const failure = error as ApiError;
    if (failure.status !== NOT_FOUND || failure.problem?.code !== NOT_FOUND_CODE) {
      throw error;
    }
  }
}

export function useLeaveGroup() {
  const client = useQueryClient();
  const { t } = useTranslation();
  return useMutation({
    mutationFn: async (groupId: string) => {
      await leave(groupId);
      await client.refetchQueries({ queryKey: LEARNING_LINKS_KEY });
    },
    onSuccess: () => useToasts.getState().showDone(t('profile:groups.left')),
  });
}
