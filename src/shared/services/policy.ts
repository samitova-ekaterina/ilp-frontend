import { useQuery } from '@tanstack/react-query';
import type { PolicyVersionResponse } from '../models/api';
import { request } from './request';

export const CURRENT_POLICY_KEY = ['policy-versions', 'current'];

function fetchCurrentPolicy(): Promise<PolicyVersionResponse> {
  return request<PolicyVersionResponse>('/api/v1/policy-versions/current');
}

// The box with the terms shows its own failure with a button to try again.
export function useCurrentPolicy() {
  return useQuery({
    queryKey: CURRENT_POLICY_KEY,
    queryFn: fetchCurrentPolicy,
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
