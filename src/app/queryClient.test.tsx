import { MutationObserver, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ME_KEY } from '../shared/services/me';
import { ApiError, request } from '../shared/services/request';
import { useToasts } from '../shared/services/toasts';
import { silenceTheErrorLog } from '../shared/testing/log';
import { problem, server, teacher } from '../shared/testing/server';
import { failureKey, queryClient } from './queryClient';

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

function pageRequest(): Promise<unknown> {
  return queryClient.fetchQuery({ queryKey: ['things'], queryFn: () => request(PATH) });
}

function action(): Promise<unknown> {
  return new MutationObserver(queryClient, {
    mutationFn: () => request(PATH, { method: 'POST' }),
  }).mutate();
}

function actionOfAForm(): Promise<unknown> {
  return new MutationObserver(queryClient, {
    mutationFn: () => request(PATH, { method: 'POST' }),
    meta: { refusalShownByForm: true },
  }).mutate();
}

function messages(): string[] {
  return useToasts
    .getState()
    .toasts.map((toast) => (toast.kind === 'error' ? toast.message : toast.text));
}

function theSignedInUser(): unknown {
  return queryClient.getQueryData(ME_KEY);
}

beforeEach(() => {
  attempts = 0;
  errorLog = silenceTheErrorLog();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

// The page goes first: a page still on the screen sends its request again once its answer is cleared.
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  cleanup();
  queryClient.clear();
});

it.each([
  ['a request of a page', pageRequest],
  ['an action of a user', action],
])(
  'forgets the user and tells that the session has ended when %s gets the answer 401',
  async (_, ask) => {
    queryClient.setQueryData(ME_KEY, teacher);
    theServerAnswers(401, 'auth.unauthenticated');

    await untilItFails(ask());

    expect(theSignedInUser()).toBeNull();
    expect(useToasts.getState().toasts).toMatchObject([
      {
        message: 'errors.unexpected',
        refusal: { code: 'auth.unauthenticated', waitSeconds: null },
      },
    ]);
    expect(attempts).toBe(1);
  },
);

it('takes the answer 401 the server has not described for the end of the session too', async () => {
  queryClient.setQueryData(ME_KEY, teacher);
  server.use(http.all(PATH, () => new HttpResponse(null, { status: 401 })));

  await untilItFails(pageRequest());

  expect(theSignedInUser()).toBeNull();
  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.unauthenticated' } },
  ]);
});

it.each([
  ['nobody was signed in', null],
  ['it is not known yet who is signed in', undefined],
])('shows no message about the session when the answer is 401 and %s', async (_, user) => {
  queryClient.setQueryData(ME_KEY, user);
  theServerAnswers(401, 'auth.unauthenticated');

  await untilItFails(pageRequest());

  expect(theSignedInUser()).toBeNull();
  expect(messages()).toEqual([]);
});

it('keeps the user when the answer 401 names another reason, and tells that reason', async () => {
  queryClient.setQueryData(ME_KEY, teacher);
  theServerAnswers(401, 'auth.invalid-credentials');

  await untilItFails(action());

  expect(theSignedInUser()).toEqual(teacher);
  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.invalid-credentials' } },
  ]);
});

it('asks two more times when the server fails and then tells to try in a minute', async () => {
  theServerAnswers(500, 'internal-error');

  await untilItFails(pageRequest());

  expect(attempts).toBe(3);
  expect(messages()).toEqual(['errors.server']);
  expect(useToasts.getState().toasts[0]).toMatchObject({ refusal: undefined });
});

it('tells nothing above the page when the page shows the failure of its request in place of itself', async () => {
  theServerDoesNotAnswer();

  await untilItFails(
    queryClient.fetchQuery({
      queryKey: ['shown'],
      queryFn: () => request(PATH),
      meta: { failureShownByThePage: true },
    }),
  );

  expect(attempts).toBe(3);
  expect(messages()).toEqual([]);
});

it('names the words of a failure: no connection, a failed server, anything else', () => {
  expect(failureKey(new ApiError(0, null))).toBe('errors.network');
  expect(failureKey(new ApiError(500, null))).toBe('errors.server');
  expect(failureKey(new ApiError(499, null))).toBe('errors.unexpected');
  expect(failureKey(new Error('broken'))).toBe('errors.unexpected');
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
])('shows the spare message when an action of a user is refused with %i', async (status, code) => {
  theServerAnswers(status, code);

  await untilItFails(action());

  expect(messages()).toEqual(['errors.unexpected']);
});

it('keeps the reason of a refused action, so the user reads the text of that reason', async () => {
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

it('keeps the time to wait when the server asks for a pause and names no reason', async () => {
  server.use(
    http.all(PATH, () => new HttpResponse(null, { status: 429, headers: { 'Retry-After': '90' } })),
  );

  await untilItFails(action());

  expect(useToasts.getState().toasts).toMatchObject([
    { message: 'errors.unexpected', refusal: { code: null, waitSeconds: 90 } },
  ]);
});

it('shows the spare message without a reason when the server has not described the failure', async () => {
  server.use(http.all(PATH, () => new HttpResponse('<html>Bad request</html>', { status: 400 })));

  await untilItFails(action());

  expect(useToasts.getState().toasts).toEqual([
    { id: expect.any(String), kind: 'error', message: 'errors.unexpected', refusal: undefined },
  ]);
});

it('tells to try in a minute when the server fails during an action of a user', async () => {
  theServerAnswers(503, 'unavailable');

  await untilItFails(action());

  expect(messages()).toEqual(['errors.server']);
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

it.each([
  [400, 'common.bad-request'],
  [401, 'auth.invalid-credentials'],
  [409, 'user.email-taken'],
  [429, 'auth.too-many-attempts'],
])(
  'leaves the refusal %i to the form that shows it, and writes it to the log',
  async (status, code) => {
    theServerAnswers(status, code);

    await untilItFails(actionOfAForm());

    expect(messages()).toEqual([]);
    expect(errorLog).toHaveBeenCalled();
  },
);

it('still tells the end of the session when an action of a form gets it', async () => {
  queryClient.setQueryData(ME_KEY, teacher);
  theServerAnswers(401, 'auth.unauthenticated');

  await untilItFails(actionOfAForm());

  expect(theSignedInUser()).toBeNull();
  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.unauthenticated' } },
  ]);
});

it.each([
  [500, 'common.internal-error', 'errors.server'],
  [403, 'auth.forbidden', 'errors.unexpected'],
])(
  'tells the refusal %i of an action of a form, which the form does not show',
  async (status, code, message) => {
    theServerAnswers(status, code);

    await untilItFails(actionOfAForm());

    expect(messages()).toEqual([message]);
  },
);

it('tells a lost connection during an action of a form', async () => {
  theServerDoesNotAnswer();

  await untilItFails(actionOfAForm());

  expect(messages()).toEqual(['errors.network']);
});

it('tells the refusal 409 of an action that is not marked as shown by its form', async () => {
  theServerAnswers(409, 'user.email-taken');

  await untilItFails(action());

  expect(messages()).toEqual(['errors.unexpected']);
});
