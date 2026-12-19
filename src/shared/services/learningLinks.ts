import { useQuery } from '@tanstack/react-query';
import type { LearningLinkResponse, OwnLinksResponse } from '../models/api';
import { rolesOf, useMe } from './me';
import { request } from './request';

export const LEARNING_LINKS_KEY = ['learning-links'];

function fetchLearningLinks(): Promise<OwnLinksResponse> {
  return request<OwnLinksResponse>('/api/v1/learning-links');
}

// Only a learner has learning links, so nobody else asks the server for them.
export function useLearningLinks() {
  const me = useMe();
  const learner = me.data ? rolesOf(me.data).includes('learner') : false;
  return useQuery({
    queryKey: LEARNING_LINKS_KEY,
    queryFn: fetchLearningLinks,
    enabled: learner,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}

export function hasTeacher(links: readonly LearningLinkResponse[]): boolean {
  return links.some((link) => link.kind === 'with_teacher');
}
