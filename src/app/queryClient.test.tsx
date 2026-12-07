import { MutationObserver, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { request } from '../shared/services/request';
import { useToasts } from '../shared/services/toasts';
import { silenceTheErrorLog } from '../shared/testing/log';
import { problem, server } from '../shared/testing/server';
import { queryClient } from './queryClient';
import { router } from './router';

const PATH = '/api/v1/things';
const PAUSE_BETWEEN_ATTEMPTS = 1000;

let attempts = 0;
let errorLog = silenceTheErrorLog();

function theServerAnswers(status: number, code: string): void {
  server.use(
    http.all(PATH, () => {
      attempts += 1;
      return HttpResponse.json(problem(status, code), { status });
    }),
  );
}

function theServerDoesNotAnswer(): void {
  server.use(
    http.all(PATH, () => {
      attempts += 1;
      return HttpResponse.error();
    }),
  );
}

// The pauses between the attempts are skipped, so a test of three attempts does not wait for seconds.
async function untilItFails(action: Promise<unknown>): Promise<void> {
  let failed = false;
  action.catch(() => {
    failed = true;
  });
  while (!failed) {
    await vi.advanceTimersByTimeAsync(PAUSE_BETWEEN_ATTEMPTS);
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// The application opens another page without waiting for it, and a page is loaded on demand: the test waits until it is open.
async function untilThePageIs(path: string): Promise<void> {
  vi.useRealTimers();
  await vi.waitFor(() => expect(router.state.location.pathname).toBe(path), { timeout: 5000 });
}

function pageRequest(): Promise<unknown> {
  return queryClient.fetchQuery({ queryKey: ['things'], queryFn: () => request(PATH) });
}

function action(): Promise<unknown> {
  return new MutationObserver(queryClient, {
    mutationFn: () => request(PATH, { method: 'POST' }),
  }).mutate();
}

function messages(): string[] {
  return useToasts.getState().toasts.map((toast) => toast.message);
}

beforeEach(async () => {
  attempts = 0;
  errorLog = silenceTheErrorLog();
  await router.navigate('/library');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  queryClient.clear();
});

it('opens the sign-in page and shows no message when the server answers 401', async () => {
  theServerAnswers(401, 'unauthorized');

  await untilItFails(pageRequest());

  await untilThePageIs('/sign-in');
  expect(messages()).toEqual([]);
  expect(attempts).toBe(1);
});

it('asks two more times when the server fails and then tells to try in a minute', async () => {
  theServerAnswers(500, 'internal-error');

  await untilItFails(pageRequest());

  expect(attempts).toBe(3);
  expect(messages()).toEqual(['errors.server']);
  expect(router.state.location.pathname).toBe('/library');
});

it('asks two more times when there is no answer and then tells about the connection', async () => {
  theServerDoesNotAnswer();

  await untilItFails(pageRequest());

  expect(attempts).toBe(3);
  expect(messages()).toEqual(['errors.network']);
});

it.each([
  [403, 'forbidden'],
  [404, 'not-found'],
])(
  'leaves the answer %i to a request of a page to the page: one attempt and no message',
  async (status, code) => {
    theServerAnswers(status, code);

    await untilItFails(pageRequest());

    expect(attempts).toBe(1);
    expect(messages()).toEqual([]);
  },
);

it.each([
  [400, 'bad-request'],
  [409, 'conflict'],
  [499, 'client-closed'],
])('shows the spare message after one attempt when the answer is %i', async (status, code) => {
  theServerAnswers(status, code);

  await untilItFails(pageRequest());

  expect(attempts).toBe(1);
  expect(messages()).toEqual(['errors.unexpected']);
});

it.each([
  [403, 'forbidden'],
  [404, 'not-found'],
])(
  'shows the spare message when an action of a person is refused with %i',
  async (status, code) => {
    theServerAnswers(status, code);

    await untilItFails(action());

    expect(messages()).toEqual(['errors.unexpected']);
  },
);

it('keeps the reason of a refused action, so the person reads the text of that reason', async () => {
  theServerAnswers(403, 'auth.forbidden');

  await untilItFails(action());

  expect(useToasts.getState().toasts).toMatchObject([
    { message: 'errors.unexpected', refusal: { code: 'auth.forbidden', waitSeconds: null } },
  ]);
});

it('keeps the time to wait when the server asks for a pause', async () => {
  server.use(
    http.all(PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '58' },
      }),
    ),
  );

  await untilItFails(action());

  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.too-many-attempts', waitSeconds: 58 } },
  ]);
});

it('shows the spare message without a reason when the server has not described the failure', async () => {
  server.use(http.all(PATH, () => new HttpResponse('<html>Bad request</html>', { status: 400 })));

  await untilItFails(action());

  const [toast] = useToasts.getState().toasts;
  expect(toast).toMatchObject({ message: 'errors.unexpected' });
  expect(toast.refusal).toBeUndefined();
});

it('tells to try in a minute when the server fails during an action of a person', async () => {
  theServerAnswers(503, 'unavailable');

  await untilItFails(action());

  expect(messages()).toEqual(['errors.server']);
});

it('opens the sign-in page when an action of a person gets the answer 401', async () => {
  theServerAnswers(401, 'unauthorized');

  await untilItFails(action());

  await untilThePageIs('/sign-in');
  expect(messages()).toEqual([]);
});

it('shows the spare message after one attempt when an answer cannot be used', async () => {
  const useless = queryClient.fetchQuery({
    queryKey: ['things'],
    queryFn: () => {
      attempts += 1;
      throw new TypeError('The answer has another shape.');
    },
  });

  await untilItFails(useless);

  expect(attempts).toBe(1);
  expect(messages()).toEqual(['errors.unexpected']);
  expect(errorLog).toHaveBeenCalledWith(
    '[ILP] A request failed before its answer could be used',
    expect.any(TypeError),
    {},
  );
});

it('writes the status, the name of the error and the number of the request to the log', async () => {
  theServerAnswers(409, 'conflict');

  await untilItFails(pageRequest());

  expect(errorLog).toHaveBeenCalledWith(
    '[ILP] A request failed',
    expect.objectContaining({ status: 409 }),
    { status: 409, code: 'conflict', requestId: 'prepared-request' },
  );
});

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? <p>The page shows the refusal</p> : this.props.children;
  }
}

function Things() {
  const things = useQuery({ queryKey: ['things'], queryFn: () => request(PATH) });
  return things.isError ? <p>The part of the page shows the failure</p> : null;
}

function renderThings() {
  vi.useRealTimers();
  render(
    <QueryClientProvider client={queryClient}>
      <Boundary>
        <Things />
      </Boundary>
    </QueryClientProvider>,
  );
}

it.each([
  [403, 'forbidden'],
  [404, 'not-found'],
])('gives the answer %i to a request of a page to the page itself', async (status, code) => {
  theServerAnswers(status, code);

  renderThings();

  expect(await screen.findByText('The page shows the refusal')).toBeVisible();
});

it('keeps another refusal away from the page, so the page stays on the screen', async () => {
  theServerAnswers(400, 'bad-request');

  renderThings();

  expect(await screen.findByText('The part of the page shows the failure')).toBeVisible();
});
