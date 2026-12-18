import { useQuery } from '@tanstack/react-query';
import type { PolicyVersionResponse } from '../models/api';
import { request } from './request';

export const CURRENT_POLICY_KEY = ['policy-versions', 'current'];

function fetchCurrentPolicy(): Promise<PolicyVersionResponse> {
  return request<PolicyVersionResponse>('/api/v1/policy-versions/current');
}

// The box with the terms shows its own failure with a button to try again. The text is not asked again by itself,
// so it does not change while the user reads it; a refusal of an outdated version asks for the new one.
export function useCurrentPolicy() {
  return useQuery({
    queryKey: CURRENT_POLICY_KEY,
    queryFn: fetchCurrentPolicy,
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}

// The server keeps the terms as plain text, with an empty line between paragraphs.
export function paragraphsOf(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '');
}
