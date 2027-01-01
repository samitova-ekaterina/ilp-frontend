import { useQuery } from '@tanstack/react-query';
import type { MaterialLevelCountResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { useAudience, valuesOf } from './audience';
import { MATERIALS_KEY } from './materialUpload';

// How many materials each level has, also those of the pages not read yet. The list does without the numbers.
export function useMaterialLevelCounts() {
  const audience = useAudience();
  const values = new URLSearchParams(valuesOf(audience)).toString();
  return useQuery({
    queryKey: [...MATERIALS_KEY, 'level-counts', audience],
    queryFn: () =>
      request<MaterialLevelCountResponse[]>(
        `/api/v1/material-level-counts${values === '' ? '' : `?${values}`}`,
      ),
    enabled: audience !== null,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}
