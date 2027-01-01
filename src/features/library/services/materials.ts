import { useInfiniteQuery } from '@tanstack/react-query';
import type { PagedModelMaterialSummaryResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { useAudience, valuesOf } from './audience';
import { MATERIALS_KEY } from './materialUpload';
import { noteUnknownStatuses } from './materialView';

export type LevelOrder = 'asc' | 'desc';

async function readThePage(page: number, order: LevelOrder, values: Record<string, string>) {
  const query = new URLSearchParams({ page: String(page), sort: `level,${order}`, ...values });
  const answer = await request<PagedModelMaterialSummaryResponse>(`/api/v1/materials?${query}`);
  noteUnknownStatuses(answer.content);
  return answer;
}

// A material uploaded between two readings moves the others: the last one of a page may come again with the next page.
function eachOnce(pages: readonly PagedModelMaterialSummaryResponse[]) {
  const seen = new Set<string>();
  return pages.flatMap(({ content }) => content).filter(({ id }) => !seen.has(id) && seen.add(id));
}

// The own materials by level, page after page.
export function useMaterials(order: LevelOrder) {
  const audience = useAudience();
  const reading = useInfiniteQuery({
    queryKey: [...MATERIALS_KEY, 'list', order, audience],
    queryFn: ({ pageParam }) => readThePage(pageParam, order, valuesOf(audience)),
    initialPageParam: 0,
    getNextPageParam: ({ page }) =>
      page.number + 1 < page.totalPages ? page.number + 1 : undefined,
    select: ({ pages }) => eachOnce(pages),
    enabled: audience !== null,
    meta: { failureShownByThePage: 'untilRead' },
  });
  // The press of the user goes first: it takes the place of a reading on its way, which is made again after it.
  const showMore = async () => {
    const readingAgain = reading.isRefetching;
    const { isError } = await reading.fetchNextPage();
    if (readingAgain && !isError) {
      await reading.refetch();
    }
  };
  return { ...reading, showMore: () => void showMore() };
}
