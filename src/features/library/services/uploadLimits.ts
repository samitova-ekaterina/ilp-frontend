import { useQuery } from '@tanstack/react-query';
import { languageOfTheTexts } from '../../../shared/i18n/i18n';
import type { UploadLimitsResponse } from '../../../shared/models/api';
import type { ValuesOfTheTexts } from '../../../shared/services/refusals';
import { request } from '../../../shared/services/request';

export const UPLOAD_LIMITS_KEY = ['upload-limits'];
const MEGABYTE = 1024 * 1024;

// Without the limits the form works all the same: its words name no numbers and the server decides.
export function useUploadLimits() {
  return useQuery({
    queryKey: UPLOAD_LIMITS_KEY,
    queryFn: () => request<UploadLimitsResponse>('/api/v1/upload-limits'),
    staleTime: Infinity,
    throwOnError: false,
    meta: { failureShownByThePage: true },
  });
}

// Rounded down: a size named to the user is never more than the server takes.
function megabytes(bytes: number): string {
  const size = Math.floor((bytes / MEGABYTE) * 10) / 10;
  return new Intl.NumberFormat(languageOfTheTexts()).format(size);
}

// The numbers in the words about a file; until the limits are known, each text has another one without numbers.
export function valuesOfTheLimits(limits: UploadLimitsResponse | undefined): ValuesOfTheTexts {
  return limits === undefined
    ? { context: 'no-limit' }
    : { size: megabytes(limits.maxFileSizeBytes), count: limits.maxPageCount };
}
