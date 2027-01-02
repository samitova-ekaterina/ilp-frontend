import { onTestFinished } from 'vitest';
import { server } from './server';

// The queries of the requests to this address in the order they have come. The listener goes with the test: the
// requests of the next one are not written down here.
export function requestsTo(path: string): string[] {
  const queries: string[] = [];
  const untilTheEnd = new AbortController();
  server.events.on(
    'request:start',
    ({ request }) => {
      const { pathname, search } = new URL(request.url);
      if (pathname === path) {
        queries.push(search);
      }
    },
    { signal: untilTheEnd.signal },
  );
  onTestFinished(() => untilTheEnd.abort());
  return queries;
}
