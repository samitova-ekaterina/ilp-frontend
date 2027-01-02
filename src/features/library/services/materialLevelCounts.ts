import { useQuery } from '@tanstack/react-query';
import type { MaterialLevelCountResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { useAudience, valuesOf } from './audience';
import { areLevelCounts } from './materialAnswers';
import { MATERIALS_KEY, theLastChange, useNoOlderReading } from './materialReadings';

// How many materials each level has, also those of the pages not read yet. The list does without the numbers.
export function useMaterialLevelCounts() {
  const audience = useAudience();
  const values = new URLSearchParams(valuesOf(audience));
  const queryKey = [...MATERIALS_KEY, 'level-counts', audience];
  const reading = useQuery({
    queryKey,
    queryFn: async () => {
      const asOf = theLastChange();
      const counts = await request<MaterialLevelCountResponse[]>(
        `/api/v1/material-level-counts?${values}`,
        undefined,
        { isExpected: areLevelCounts },
      );
      return { counts, asOf };
    },
    select: ({ counts }) => counts,
    enabled: audience !== null,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
  useNoOlderReading(queryKey);
  return reading;
}
