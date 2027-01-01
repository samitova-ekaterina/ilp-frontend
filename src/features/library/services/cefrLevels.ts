import { useQuery } from '@tanstack/react-query';
import type { CefrLevelResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';

const CEFR_LEVELS_KEY = ['cefr-levels'];

// The levels a material may have, from the lowest one, in the order of the server.
export function useCefrLevels() {
  return useQuery({
    queryKey: CEFR_LEVELS_KEY,
    queryFn: () => request<CefrLevelResponse[]>('/api/v1/cefr-levels'),
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}
