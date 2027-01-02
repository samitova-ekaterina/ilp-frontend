import type { QueryClient } from '@tanstack/react-query';
import type { MaterialResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { isAMaterial } from './materialAnswers';
import { MATERIALS_KEY } from './materialReadings';

export type ReadMaterial = { material: MaterialResponse; retryAfterSeconds: number | null };

const QUESTIONS_KEY = [...MATERIALS_KEY, 'one'];

// The questions on their way are for nobody any more, nor are their further attempts.
export function withdrawTheQuestions(client: QueryClient): void {
  void client.cancelQueries({ queryKey: QUESTIONS_KEY });
}

// The material as it is now, and how long the server asks to wait before the next question while it is processed.
export function readMaterial(client: QueryClient, id: string): Promise<ReadMaterial> {
  return client.fetchQuery({
    queryKey: [...QUESTIONS_KEY, id],
    queryFn: async ({ signal }) => {
      let retryAfterSeconds: number | null = null;
      const material = await request<MaterialResponse>(
        `/api/v1/materials/${encodeURIComponent(id)}`,
        { signal },
        { isExpected: isAMaterial, onRetryAfter: (seconds) => (retryAfterSeconds = seconds) },
      );
      return { material, retryAfterSeconds };
    },
    // Each question is asked of the server, and its answer is kept for nobody.
    staleTime: 0,
    gcTime: 0,
    // Several materials are asked about at once: the one who asks tells of a failure, once for all of them.
    meta: { failureShownByThePage: true },
  });
}
