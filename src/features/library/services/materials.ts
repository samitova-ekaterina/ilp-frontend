import {
  type InfiniteData,
  infiniteQueryOptions,
  notifyManager,
  type QueryClient,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PagedModelMaterialSummaryResponse } from '../../../shared/models/api';
import { request } from '../../../shared/services/request';
import { type Audience, useAudience, valuesOf } from './audience';
import { tellTheFailure } from './failure';
import { isAPageOfMaterials } from './materialAnswers';
import {
  type AsOf,
  bringUpToDate,
  MATERIALS_KEY,
  noteAChange,
  readTheMaterialsAgain,
  theLastChange,
  useEachReturn,
  useNoOlderReading,
} from './materialReadings';
import { noteUnknownStatuses } from './materialView';

type LevelOrder = 'asc' | 'desc';

type PageOfMaterials = PagedModelMaterialSummaryResponse & AsOf;

async function readThePage(
  page: number,
  order: LevelOrder,
  values: Record<string, string>,
): Promise<PageOfMaterials> {
  const asOf = theLastChange();
  const query = new URLSearchParams({ page: String(page), sort: `level,${order}`, ...values });
  const answer = await request<PagedModelMaterialSummaryResponse>(
    `/api/v1/materials?${query}`,
    undefined,
    { isExpected: isAPageOfMaterials },
  );
  noteUnknownStatuses(answer.content);
  return { ...answer, asOf };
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

// What the library has read of this material, to name its page while that page is read; forgotten with the user.
export function nameInTheLibrary(client: QueryClient, id: string): string | undefined {
  return client
    .getQueriesData<InfiniteData<PageOfMaterials>>({ queryKey: [...MATERIALS_KEY, 'list'] })
    .flatMap(([, list]) => list?.pages ?? [])
    .flatMap(({ content }) => content)
    .find((material) => material.id === id)?.name;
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
  useNoOlderReading(queryKey);
  // The list and the numbers of the levels; tells whether the list has been read, and does not wait for the numbers.
  const readAgain = () => {
    void readTheMaterialsAgain(client);
    return bringUpToDate(client, queryKey);
  };
  useEachReturn(() => void readAgain());
  // The press of the user goes first: it takes the place of a reading on its way, which is made again after it.
  const showMore = () => {
    const isReadingAgain = reading.isRefetching;
    void reading.fetchNextPage();
    if (isReadingAgain) {
      noteAChange();
      void bringUpToDate(client, queryKey);
    }
  };
  // Looked at in the store: a press that waits for the connection changes nothing the reading itself tells of.
  const isMoreAskedFor = useSyncExternalStore(
    (changed) => client.getQueryCache().subscribe(notifyManager.batchCalls(changed)),
    () => {
      const { fetchStatus, fetchMeta } = client.getQueryState(queryKey) ?? {};
      return fetchStatus !== 'idle' && fetchMeta?.fetchMore !== undefined;
    },
  );
  // The last press of the arrows that waits for its order; none once the page is left or the role has changed.
  const lastTurn = useRef<symbol | null>(null);
  useEffect(
    () => () => {
      lastTurn.current = null;
    },
    [audience],
  );
  // When the other order does not come, the rows stay in the order they stand in, if it is still waited for.
  const turnTheOrder = async () => {
    const mine = Symbol('turn');
    lastTurn.current = mine;
    const next = readingOf(turned(order), audience);
    // What was read in that order before is not shown: it may be older than the rows on the screen. A press while the
    // other order is waited for goes back to these very rows.
    if (!reading.isPlaceholderData) {
      client.removeQueries({ queryKey: next.queryKey });
    }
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
  return {
    ...reading,
    // Also while the rows come in the other order, and while a press waits for the connection: it has been taken.
    isMoreOnItsWay: reading.isPlaceholderData || isMoreAskedFor,
    showMore,
    turnTheOrder: () => void turnTheOrder(),
    readAgain,
  };
}
