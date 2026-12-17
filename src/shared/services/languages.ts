import { useQuery } from '@tanstack/react-query';
import type { FindAllResponse } from '../models/api';
import type { Language } from '../models/language';
import { request } from './request';

// The list of languages is the same for every user, so it outlives a sign-out.
export const LANGUAGES_KEY = ['languages'];

function fetchLanguages(): Promise<Language[]> {
  return request<FindAllResponse>('/api/v1/languages');
}

export function useLanguages() {
  return useQuery({
    queryKey: LANGUAGES_KEY,
    queryFn: fetchLanguages,
    staleTime: Infinity,
    throwOnError: false,
  });
}
