import { infiniteQueryOptions, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { PagedModelMaterialSummaryResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { type Audience, useAudience, valuesOf } from './audience';
import { tellTheFailure } from './failure';
import { MATERIALS_KEY, readTheMaterialsAgain } from './materialUpload';
import { noteUnknownStatuses } from './materialView';

type LevelOrder = 'asc' | 'desc';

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

const turned = (order: LevelOrder): LevelOrder => (order === 'asc' ? 'desc' : 'asc');

function readingOf(order: LevelOrder, audience: Audience) {
  return infiniteQueryOptions({
    queryKey: [...MATERIALS_KEY, 'list', order, audience],
    queryFn: ({ pageParam }) => readThePage(pageParam, order, valuesOf(audience)),
    initialPageParam: 0,
    getNextPageParam: ({ page }) =>
      page.number + 1 < page.totalPages ? page.number + 1 : undefined,
    meta: { failureShownByThePage: 'untilRead' },
  });
}

// The own materials by level, page after page; the order is kept while the page is open.
export function useMaterials() {
  const client = useQueryClient();
  const audience = useAudience();
  const [order, setOrder] = useState<LevelOrder>('asc');
  const { queryKey } = readingOf(order, audience);
  const reading = useInfiniteQuery({
    ...readingOf(order, audience),
    select: ({ pages }) => eachOnce(pages),
    // The rows stay till they come in the other order; the materials of the other role are never shown in place of these.
    placeholderData: (before, its) => (its?.queryKey.at(-1) === audience ? before : undefined),
    enabled: audience !== null,
  });
  // The press of the user goes first: it takes the place of a reading on its way, which is made again after it.
  const showMore = async () => {
    const readingAgain = reading.isRefetching;
    const { isError } = await reading.fetchNextPage();
    if (readingAgain && !isError) {
      await reading.refetch();
    }
  };
  // The last press of the arrows that waits for its order; none once the page is left or the role has changed.
  const lastTurn = useRef<symbol | null>(null);
  useEffect(
    () => () => {
      lastTurn.current = null;
    },
    [audience],
  );
  // When the other order does not come, the rows go back to the order they stand in, if it is still waited for.
  const turnTheOrder = async () => {
    const mine = Symbol('turn');
    lastTurn.current = mine;
    const next = readingOf(turned(order), audience);
    setOrder(turned(order));
    try {
      await client.fetchInfiniteQuery(next);
    } catch (error) {
      if (lastTurn.current === mine && client.getQueryData(next.queryKey) === undefined) {
        setOrder(order);
        tellTheFailure(error);
      }
    }
  };
  // The list and the numbers of the levels; tells whether the list has been read.
  const readAgain = async () => {
    await readTheMaterialsAgain(client);
    return client.getQueryState(queryKey)?.status === 'success';
  };
  return {
    ...reading,
    showMore: () => void showMore(),
    turnTheOrder: () => void turnTheOrder(),
    readAgain,
  };
}
