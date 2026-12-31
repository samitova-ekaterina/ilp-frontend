import { type QueryClient, useQuery } from '@tanstack/react-query';
import type { LearningLinkResponse, OwnLinksResponse } from '../models/api';
import { rolesOf } from '../models/role';
import { useMe } from './me';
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

// Another tab has left a group. An answer still on its way may have been written before that, so it is withdrawn.
export async function takeTheChangeOfTheLinks(client: QueryClient): Promise<void> {
  await client.cancelQueries({ queryKey: LEARNING_LINKS_KEY });
  await client.invalidateQueries({ queryKey: LEARNING_LINKS_KEY });
}

// A user who learns alone or has not begun with anybody uploads the materials; the others get them from a teacher.
export function mayLearnAlone(links: readonly LearningLinkResponse[]): boolean {
  return links.length === 0 || links.some((link) => link.kind === 'self_directed');
}

export function hasTeacher(links: readonly LearningLinkResponse[]): boolean {
  return links.some((link) => link.kind === 'with_teacher');
}
