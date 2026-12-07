import { useQuery } from '@tanstack/react-query';
import type { FindAllResponse } from '../models/api';
import type { Language } from '../models/language';
import { request } from './request';

function fetchLanguages(): Promise<Language[]> {
  return request<FindAllResponse>('/api/v1/languages');
}

export function useLanguages() {
  return useQuery({
    queryKey: ['languages'],
    queryFn: fetchLanguages,
    staleTime: Infinity,
    throwOnError: false,
  });
}
