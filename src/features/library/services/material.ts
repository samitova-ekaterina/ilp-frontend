import type { QueryClient } from '@tanstack/react-query';
import type { MaterialResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { MATERIALS_KEY } from './materialUpload';

export type ReadMaterial = { material: MaterialResponse; retryAfterSeconds: number | null };

// The material as it is now, and how long the server asks to wait before the next question while it is processed.
export function readMaterial(client: QueryClient, id: string): Promise<ReadMaterial> {
  return client.fetchQuery({
    queryKey: [...MATERIALS_KEY, 'one', id],
    queryFn: async () => {
      let retryAfterSeconds: number | null = null;
      const material = await request<MaterialResponse>(
        `/api/v1/materials/${encodeURIComponent(id)}`,
        undefined,
        { onRetryAfter: (seconds) => (retryAfterSeconds = seconds) },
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
