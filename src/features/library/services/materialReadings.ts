import {
  focusManager,
  hashKey,
  onlineManager,
  type Query,
  type QueryClient,
  type QueryKey,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';

// Every list of the materials of the user starts with this key.
export const MATERIALS_KEY = ['materials'];

// A list may be asked for again while it is being read. Whether what comes is new enough is not guessed from the state
// of the request, which may have waited, been tried again or given way to another one: each answer carries the number
// of the last change known when it was asked for.
export type AsOf = { asOf: number };

let lastChange = 0;

export const theLastChange = (): number => lastChange;

// Of a list in pages the first page is the oldest: the next ones are read after it, also by further attempts.
function isUpToDate(data: unknown): boolean {
  if (data === undefined) {
    return false;
  }
  const { pages } = data as { pages?: AsOf[] };
  return ((pages?.[0] ?? data) as AsOf).asOf >= lastChange;
}

const underWay = new WeakMap<Query, Promise<boolean>>();

async function untilUpToDate(client: QueryClient, query: Query): Promise<boolean> {
  // First this work is written down below: whoever asks for the same meanwhile waits for it and adds no reading.
  await Promise.resolve();
  try {
    while (query.isActive() && !isUpToDate(query.state.data)) {
      // Forgotten with the user: nothing comes to it any more, and a page still open would wait for it for ever.
      if (client.getQueryCache().get(query.queryHash) !== query) {
        return false;
      }
      if (query.state.fetchStatus !== 'idle') {
        // Not broken off: it may be the next page the user has asked for.
        await Promise.allSettled([query.promise]);
      } else {
        await client.refetchQueries({ queryKey: query.queryKey });
        const { fetchStatus, status, fetchMeta } = query.state;
        // The next page may have taken the place of this reading: its failure is not the failure of the list.
        const isOwn = fetchMeta?.fetchMore === undefined;
        if (query.isActive() && isOwn && fetchStatus === 'idle' && status === 'error') {
          return false;
        }
      }
    }
    return true;
  } finally {
    underWay.delete(query);
  }
}

// Reads the list under this key until it is as new as the last change. One that is not on the screen any more is not
// read: it is read at the next opening, and its failure is nobody's. Tells whether the list on the screen was read.
export function bringUpToDate(client: QueryClient, queryKey: QueryKey): Promise<boolean> {
  const query = client.getQueryCache().find({ queryKey });
  if (query === undefined) {
    return Promise.resolve(false);
  }
  const work = underWay.get(query) ?? untilUpToDate(client, query);
  underWay.set(query, work);
  return work;
}

export function noteAChange(): void {
  lastChange += 1;
}

let lastOwnChange = 0;

// Done by the user here: what was read before it is no longer so, and not only may be.
export function noteAnOwnChange(): void {
  noteAChange();
  lastOwnChange = lastChange;
}

export function isBeforeAnOwnChange(reading: unknown): boolean {
  return reading === undefined || (reading as AsOf).asOf < lastOwnChange;
}

// The materials have changed or may have: each list of them on the screen is read anew and waits only for itself.
export async function readTheMaterialsAgain(client: QueryClient): Promise<void> {
  noteAChange();
  // Also those not on the screen: the next opening reads them.
  void client.invalidateQueries({ queryKey: MATERIALS_KEY, refetchType: 'none' });
  const lists = client.getQueryCache().findAll({ queryKey: MATERIALS_KEY });
  await Promise.all(lists.map(({ queryKey }) => bringUpToDate(client, queryKey)));
}

// The materials may have changed while the user was in another tab or had no connection. What is on its way at the
// return may have been answered before it, so what is read anew is named by the page and not left to the store.
export function useEachReturn(readAgain: () => void): void {
  const onAReturn = useEffectEvent((isBack: boolean) => {
    if (isBack) {
      readAgain();
    }
  });
  useEffect(() => {
    const stops = [focusManager.subscribe(onAReturn), onlineManager.subscribe(onAReturn)];
    return () => stops.forEach((stop) => stop());
  }, []);
}

// A list that opens while an earlier reading of it is on its way takes that one: it may be older than the last change.
export function useNoOlderReading(queryKey: QueryKey): void {
  const client = useQueryClient();
  const name = hashKey(queryKey);
  useEffect(() => {
    // The reading of the page has put it there before this.
    const query = client.getQueryCache().get(name)!;
    const look = async () => {
      await Promise.allSettled([query.promise]);
      if (query.state.status === 'success') {
        await bringUpToDate(client, query.queryKey);
      }
    };
    void look();
  }, [client, name]);
}
