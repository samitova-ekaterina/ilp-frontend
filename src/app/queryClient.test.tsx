import {
  MutationObserver,
  onlineManager,
  QueryObserver,
  QueryClientProvider,
  useMutation,
  useQuery,
  type MutationMeta,
} from '@tanstack/react-query';
import { act, cleanup, render, renderHook, screen, waitFor } from '@testing-library/react';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  askWhoAmIAnew,
  forgetTheUser,
  ME_KEY,
  takeTheChangeOfAnotherTab,
} from '../shared/services/me';
import { ActionTakenBack } from '../shared/services/actions';
import { owned } from '../shared/services/owner';
import { RefusedHere } from '../shared/services/refusals';
import { request } from '../shared/services/request';
import { aNewUserHasSignedIn } from '../shared/services/session';
import {
  forgetThePauses,
  letTheOpenFormsTell,
  useShownRefusal,
} from '../shared/services/shownRefusal';
import { rememberTheAddresses } from '../shared/services/openAddress';
import { useToasts } from '../shared/services/toasts';
import { anAnswerHeldBack } from '../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../shared/testing/log';
import { learner, ME_PATH, problem, server, teacher } from '../shared/testing/server';
import { queryClient } from './queryClient';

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
    .toasts.map((toast) => (toast.kind === 'error' ? toast.message : toast.says));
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

it('tells of a failure at the top of the screen only once the place of the data has something to show', async () => {
  const reading = {
    queryKey: ['shown-in-place'],
    queryFn: () => request(PATH),
    meta: { failureShownByThePage: 'untilRead' as const },
  };
  theServerAnswers(500, 'internal');

  const leave = new QueryObserver(queryClient, { ...reading, staleTime: Infinity }).subscribe(
    () => {},
  );
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual([]);

  queryClient.setQueryData(reading.queryKey, 'read before');
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual(['errors.server']);

  // The page is left: the failure says nothing of what the user does now.
  useToasts.getState().clear();
  leave();
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual([]);
});

it('leaves a failure to the page that says of its answer whether it still shows it', async () => {
  const reading = {
    queryKey: ['shown-while-new'],
    queryFn: () => request(PATH),
    meta: { failureShownByThePage: (answer: unknown) => answer !== 'new' },
  };
  theServerAnswers(500, 'internal');
  const leave = new QueryObserver(queryClient, { ...reading, staleTime: Infinity }).subscribe(
    () => {},
  );

  queryClient.setQueryData(reading.queryKey, 'out of date');
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual([]);

  queryClient.setQueryData(reading.queryKey, 'new');
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual(['errors.server']);

  useToasts.getState().clear();
  leave();
  await untilItFails(queryClient.fetchQuery(reading));
  expect(messages()).toEqual([]);
});

it.each([true, 'untilRead'] as const)(
  'leaves an answer that is not the one described to the page that shows it: %s',
  async (failureShownByThePage) => {
    server.use(http.get(PATH, () => new HttpResponse(null)));
    const reading = (key: string, meta?: { failureShownByThePage: true | 'untilRead' }) =>
      queryClient.fetchQuery({
        queryKey: [key],
        queryFn: () => request(PATH, undefined, { isExpected: (_, body) => body !== undefined }),
        meta,
      });

    await untilItFails(reading('shown-by-the-page', { failureShownByThePage }));
    expect(messages()).toEqual([]);
    expect(errorLog).toHaveBeenCalledTimes(1);

    await untilItFails(reading('shown-by-nobody'));
    expect(messages()).toEqual(['errors.unexpected']);
  },
);

it('tells of a mistake of the code itself also where the page shows the failures', async () => {
  const broken = queryClient.fetchQuery({
    queryKey: ['broken'],
    queryFn: () => Promise.reject(new TypeError('not a function')),
    meta: { failureShownByThePage: true },
  });

  await untilItFails(broken);

  expect(messages()).toEqual(['errors.unexpected']);
});

it('still ends the session by a reading of a page that is left', async () => {
  const reading = {
    queryKey: ['left'],
    queryFn: () => request(PATH),
    meta: { failureShownByThePage: 'untilRead' as const },
  };
  queryClient.setQueryData(reading.queryKey, 'read before');
  queryClient.setQueryData(ME_KEY, teacher);
  theServerAnswers(401, 'auth.unauthenticated');

  await untilItFails(queryClient.fetchQuery(reading));

  expect(queryClient.getQueryData(ME_KEY)).toBeNull();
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
    {
      id: expect.any(String),
      kind: 'error',
      message: 'errors.unexpected',
      refusal: undefined,
      text: undefined,
      action: undefined,
      timer: null,
      window: null,
    },
  ]);
});

it('tells to try in a minute when the server fails during an action of a user', async () => {
  theServerAnswers(503, 'unavailable');

  await untilItFails(action());

  expect(messages()).toEqual(['errors.server']);
});

it('tells nothing and writes nothing to the log of an action taken back before it was sent', async () => {
  const takenBack = new MutationObserver(queryClient, {
    mutationFn: () => Promise.reject(new ActionTakenBack()),
  }).mutate();

  await untilItFails(takenBack);

  expect(messages()).toEqual([]);
  expect(errorLog).not.toHaveBeenCalled();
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

it.each([
  ['the form that shows it', true, []],
  ['a message, when no form shows it', false, ['errors.unexpected']],
])('leaves what was found here before the sending to %s', async (_, refusalShownByForm, told) => {
  const refused = new RefusedHere('material.file-changed');
  const action = new MutationObserver(queryClient, {
    mutationFn: () => Promise.reject(refused),
    meta: { refusalShownByForm },
  });

  await untilItFails(action.mutate());

  expect(messages()).toEqual(told);
  expect(errorLog).toHaveBeenCalledWith(
    '[ILP] An action was refused before it was sent',
    refused,
    {},
  );
});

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

it('asks who is signed in again after a failure, more than once, when another tab has changed the user', async () => {
  let asked = 0;
  server.use(
    http.get(ME_PATH, () => {
      asked += 1;
      return asked === 5 ? HttpResponse.json(teacher) : new HttpResponse(null, { status: 503 });
    }),
  );
  queryClient.setQueryData(ME_KEY, teacher);
  await untilItFails(askWhoAmIAnew(queryClient));
  expect(queryClient.getQueryState(ME_KEY)?.status).toBe('error');
  expect(asked).toBe(3);

  const taken = takeTheChangeOfAnotherTab(queryClient);
  // Within the time of the repeated request, and before a request nobody shows is forgotten.
  await vi.advanceTimersByTimeAsync(10_000);
  await taken;

  expect(asked).toBe(5);
  expect(queryClient.getQueryState(ME_KEY)?.status).toBe('success');
});

it('tells the reason of a refusal that comes as the browser goes offline', async () => {
  const letItGo = theFirstAnswerIsHeldBack(() =>
    HttpResponse.json(problem(409, 'user.email-taken'), { status: 409 }),
  );
  const failing = action().catch(() => undefined);
  await untilAsked(1);

  onlineManager.setOnline(false);
  letItGo();
  await failing;

  expect(useToasts.getState().toasts).toMatchObject([{ refusal: { code: 'user.email-taken' } }]);
  onlineManager.setOnline(true);
});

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

// The server holds the first answer until the user has changed; a later attempt is answered at once.
function theFirstAnswerIsHeldBack(first: () => Response, later: () => Response = first) {
  let letItGo = () => {};
  const held = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  server.use(
    http.all(PATH, async () => {
      attempts += 1;
      if (attempts === 1) {
        await held;
        return first();
      }
      return later();
    }),
  );
  return letItGo;
}

async function untilAsked(times: number): Promise<void> {
  while (attempts < times) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

// The user signs out and another one signs in on the same tab.
function anotherUserSignsIn(): void {
  forgetTheUser(queryClient, { tellThatTheSessionEnded: false });
  aNewUserHasSignedIn();
  queryClient.setQueryData(ME_KEY, learner);
}

it.each([
  ['a request of a page', pageRequest],
  ['an action of a user', action],
])(
  'keeps the next user and tells nothing when %s of the earlier user gets the answer 401 late',
  async (_, ask) => {
    queryClient.setQueryData(ME_KEY, teacher);
    const letItGo = theFirstAnswerIsHeldBack(
      () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
      () => HttpResponse.json(['a thing of the next user']),
    );
    const late = ask().catch(() => undefined);
    await untilAsked(1);

    anotherUserSignsIn();
    letItGo();
    await late;

    expect(theSignedInUser()).toEqual(learner);
    expect(messages()).toEqual([]);
  },
);

it('still forgets the user when the answer 401 comes to a request of the user there is now', async () => {
  queryClient.setQueryData(ME_KEY, teacher);
  anotherUserSignsIn();
  theServerAnswers(401, 'auth.unauthenticated');

  await untilItFails(action());

  expect(theSignedInUser()).toBeNull();
  expect(useToasts.getState().toasts).toMatchObject([
    { refusal: { code: 'auth.unauthenticated' } },
  ]);
});

it('asks again for a page of a guest whose answer came after the sign-in, now for the user there is', async () => {
  queryClient.setQueryData(ME_KEY, null);
  const letItGo = theFirstAnswerIsHeldBack(
    () => HttpResponse.json(['the answer for the guest']),
    () => HttpResponse.json(['the answer for the user']),
  );
  let answer: unknown;
  const page = pageRequest().then((body) => (answer = body));
  await untilAsked(1);

  aNewUserHasSignedIn();
  letItGo();
  while (answer === undefined) {
    await vi.advanceTimersByTimeAsync(PAUSE_BETWEEN_ATTEMPTS);
  }
  await page;

  expect(answer).toEqual(['the answer for the user']);
  expect(attempts).toBe(2);
  expect(messages()).toEqual([]);
});

it('forgets an ended action that is on no screen at once, with what it sent', async () => {
  server.use(http.all(PATH, () => new HttpResponse(null, { status: 204 })));
  const { result, unmount } = renderHook(
    () =>
      useMutation({
        mutationFn: (password: string) => request(PATH, { method: 'POST', body: password }),
      }),
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    },
  );
  await act(() => result.current.mutateAsync('a long secret password'));
  expect(queryClient.getMutationCache().getAll()).toHaveLength(1);

  unmount();
  await vi.advanceTimersByTimeAsync(1);

  expect(queryClient.getMutationCache().getAll()).toEqual([]);
});

// A form of an action, as a page draws it: it shows the refusals of its action while it is open.
function openTheForm(
  action: 'name' | 'sign-in' = 'name',
  onAnotherScreen?: () => boolean,
  meta: MutationMeta = {},
) {
  return renderHook(
    () => {
      useShownRefusal(action);
      return useMutation({
        ...owned((_: void, asked) => request<void>(PATH, { method: 'POST' }, asked), { action }),
        meta: {
          refusalShownByForm: true,
          nameOfTheForm: 'profile:rows.name',
          mayBeOnAnotherScreen: onAnotherScreen,
          ...meta,
        },
      });
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    },
  );
}

describe('a refusal of a form', () => {
  // The answer comes when the test lets it go: the user leaves the form before it or stays.
  function theAnswerIsHeldBack(answer: () => Response) {
    const held = anAnswerHeldBack();
    document.cookie = 'XSRF-TOKEN=a-token; Path=/';
    server.use(
      http.post(PATH, async () => {
        await held.held();
        return answer();
      }),
    );
    return held;
  }
  const said = () =>
    useToasts
      .getState()
      .toasts.map((toast) => (toast.kind === 'error' ? toast.text?.() : toast.says));
  const refusedField = () =>
    HttpResponse.json(
      { ...problem(400, 'common.validation'), errors: [{ field: 'displayName', code: 'size' }] },
      { status: 400 },
    );
  const pause = () =>
    HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
      status: 429,
      headers: { 'Retry-After': '60' },
    });

  beforeEach(async () => {
    vi.useRealTimers();
    await i18n.loadNamespaces('profile');
  });

  async function asked(held: ReturnType<typeof anAnswerHeldBack>, form = openTheForm()) {
    act(() => form.result.current.mutate());
    await waitFor(() => expect(held.asked()).toBe(1));
    return form;
  }

  async function answered(held: ReturnType<typeof anAnswerHeldBack>) {
    const [mutation] = queryClient.getMutationCache().getAll();
    held.letItGo();
    await waitFor(() => expect(mutation.state.status).toBe('error'));
  }

  it('is not told while the form is open to show it', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    await asked(held);

    await answered(held);

    expect(said()).toEqual([]);
  });

  it('is told with the name of the form once the form was left', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held);
    form.unmount();

    await answered(held);

    expect(said()).toEqual(['Name: At most 100 characters.']);
    openTheForm();
    expect(said()).toEqual(['Name: At most 100 characters.']);
  });

  it('is told also when the same form is open again: that one has asked for nothing', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held);
    form.unmount();
    openTheForm();

    await answered(held);

    expect(said()).toEqual(['Name: At most 100 characters.']);
  });

  it('is left to the form opened again when it is a pause, which that form counts itself', async () => {
    const held = theAnswerIsHeldBack(pause);
    const form = await asked(held);
    form.unmount();
    openTheForm();

    await answered(held);

    expect(said()).toEqual([]);
  });

  const outOfWork = () => new HttpResponse(null, { status: 503, headers: { 'Retry-After': '90' } });
  const noAccess = () =>
    HttpResponse.json(problem(403, 'auth.forbidden'), {
      status: 403,
      headers: { 'Retry-After': '90' },
    });

  it.each([
    ['a server out of work', outOfWork, 'Name: It did not work. Try again in 2 minutes.'],
    ['no access', noAccess, 'Name: No access. Try again in 2 minutes.'],
  ])('is told once also as a pause of %s, and with its time', async (_, answer, afterwards) => {
    const held = theAnswerIsHeldBack(answer);
    const form = await asked(held);
    await answered(held);
    // The form on the screen counts the pause itself.
    expect(said()).toEqual([]);
    form.unmount();
    act(() => forgetThePauses());

    const heldAgain = theAnswerIsHeldBack(answer);
    const next = await asked(heldAgain);
    next.unmount();
    await answered(heldAgain);

    expect(said()).toEqual([afterwards]);
  });

  it('is told as a pause to a user on the way from a form with no name, before the form has gone', async () => {
    rememberTheAddresses('/profile/name', '/profile/name');
    const held = theAnswerIsHeldBack(outOfWork);
    const form = await asked(held, openTheForm('name', undefined, { nameOfTheForm: undefined }));
    rememberTheAddresses('/today', '/today');

    await answered(held);

    expect(messages()).toEqual(['errors.server']);
    form.unmount();
    rememberTheAddresses(null, null);
  });

  it('as a pause of a server out of work goes when the user stays: the form counts it itself', async () => {
    rememberTheAddresses('/profile/name', '/profile/name');
    const held = theAnswerIsHeldBack(outOfWork);
    const form = await asked(held);
    rememberTheAddresses('/today', '/today');
    await answered(held);
    expect(said()).toEqual(['Name: It did not work. Try again in 2 minutes.']);

    rememberTheAddresses('/profile/name', '/profile/name');
    letTheOpenFormsTell();

    expect(said()).toEqual([]);
    form.unmount();
    rememberTheAddresses(null, null);
  });
  it('of a server that asks for no pause stays when the user stays: the form does not show it', async () => {
    rememberTheAddresses('/profile/name', '/profile/name');
    const held = theAnswerIsHeldBack(() =>
      HttpResponse.json(problem(500, 'common.internal'), { status: 500 }),
    );
    const form = await asked(held);
    rememberTheAddresses('/today', '/today');
    await answered(held);

    rememberTheAddresses('/profile/name', '/profile/name');
    letTheOpenFormsTell();

    expect(said()).toEqual([`Name: ${i18n.t('errors.server')}`]);
    form.unmount();
    rememberTheAddresses(null, null);
  });

  it('goes when the action is asked for once more', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held);
    form.unmount();
    await answered(held);
    const again = openTheForm();

    act(() => again.result.current.mutate());

    expect(said()).toEqual([]);
  });

  it.each([
    ['goes with another try', true, []],
    ['stays with another try while the browser is offline', false, ['errors.network']],
  ])('that no answer has come %s', async (_, online, left) => {
    const held = theAnswerIsHeldBack(() => HttpResponse.error());
    const form = await asked(held);
    onlineManager.setOnline(online);
    await answered(held);
    expect(messages()).toEqual(['errors.network']);

    act(() => form.result.current.mutate());

    expect(messages()).toEqual(left);
    onlineManager.setOnline(true);
  });

  it('stays when another action is asked for', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held);
    form.unmount();
    await answered(held);
    const another = openTheForm('sign-in');

    act(() => another.result.current.mutate());

    expect(said()).toEqual(['Name: At most 100 characters.']);
  });

  it('is told in the language the screen has now', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held);
    form.unmount();
    await answered(held);

    await i18n.changeLanguage('ru');

    expect(said()).toEqual(['Имя: Не длиннее 100 знаков.']);
  });

  it('is told as a pause, for as long as it lasts, when no form of the action is open', async () => {
    const held = theAnswerIsHeldBack(pause);
    const form = await asked(held);
    form.unmount();

    await answered(held);

    expect(useToasts.getState().toasts).toMatchObject([
      {
        refusal: { code: 'auth.too-many-attempts', waitSeconds: 60 },
      },
    ]);
    expect(said()).toEqual(['Name: Too many attempts. Try again in 1 minute.']);
    // Opened again, the form counts the pause itself: two counts would differ.
    openTheForm();
    expect(said()).toEqual([]);
  });

  it.each([
    ['stays', 'may be hidden there', true, ['Name: At most 100 characters.']],
    ['goes', 'is seen there', false, []],
  ])('%s when the user comes back to the form and it %s', async (_, _where, hidden, left) => {
    rememberTheAddresses('/profile/name', '/profile/name');
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(
      held,
      openTheForm('name', () => hidden),
    );
    rememberTheAddresses('/today', '/today');
    await answered(held);
    expect(said()).toEqual(['Name: At most 100 characters.']);

    rememberTheAddresses('/profile/name', '/profile/name');
    letTheOpenFormsTell();

    expect(said()).toEqual(left);
    form.unmount();
    rememberTheAddresses(null, null);
  });

  it('of the server itself is told with the name of the form too', async () => {
    const held = theAnswerIsHeldBack(() =>
      HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 }),
    );
    const form = await asked(held);
    form.unmount();

    await answered(held);

    expect(said()).toEqual([`Name: ${i18n.t('errors.server')}`]);
  });

  it.each([
    ['no answer', () => HttpResponse.error(), 'errors.network'],
    [
      'the end of the session',
      () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
      'errors.unexpected',
    ],
  ])('%s is told as for any action, without the name', async (_, answer, message) => {
    queryClient.setQueryData(ME_KEY, teacher);
    const held = theAnswerIsHeldBack(answer);
    const form = await asked(held);
    form.unmount();

    await answered(held);

    expect(useToasts.getState().toasts).toMatchObject([{ message, text: undefined }]);
  });

  it('is told with no name when its form has given none', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held, openTheForm('name', undefined, { nameOfTheForm: undefined }));
    form.unmount();

    await answered(held);

    expect(said()).toEqual([]);
  });

  it('is kept for its page, as a page of a link, which shows it when opened again', async () => {
    const held = theAnswerIsHeldBack(refusedField);
    const form = await asked(held, openTheForm('name', undefined, { refusalKeptByThePage: true }));
    form.unmount();

    await answered(held);

    expect(said()).toEqual([]);
  });

  it('of a server that has not described it is told with the name of the form', async () => {
    const held = theAnswerIsHeldBack(() => new HttpResponse(null, { status: 400 }));
    const form = await asked(held);
    form.unmount();

    await answered(held);

    expect(said()).toEqual(['Name: It did not work.']);
    expect(messages()).toEqual(['errors.unexpected']);
  });

  it('is told as a pause when the form opened again was left again', async () => {
    rememberTheAddresses('/profile/name', '/profile/name');
    const held = theAnswerIsHeldBack(pause);
    const form = await asked(held);
    form.unmount();
    const again = openTheForm();
    rememberTheAddresses('/today', '/today');

    await answered(held);

    expect(said()).toEqual(['Name: Too many attempts. Try again in 1 minute.']);
    again.unmount();
    rememberTheAddresses(null, null);
  });

  it('of an action with no form goes with its next try', async () => {
    const held = theAnswerIsHeldBack(() =>
      HttpResponse.json(problem(409, 'user.role-already-held'), { status: 409 }),
    );
    const form = await asked(held, openTheForm('name', undefined, { refusalShownByForm: false }));
    await answered(held);
    expect(messages()).toEqual(['errors.unexpected']);

    act(() => form.result.current.mutate());

    expect(messages()).toEqual([]);
  });
});
