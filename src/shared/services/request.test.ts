import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { LANGUAGES_PATH, languages, problem, server } from '../testing/server';
import {
  AnswerOfAnEarlierSession,
  ApiError,
  currentSession,
  failureKey,
  isAnswerOfAnEarlierSession,
  isApiError,
  NETWORK_FAILURE,
  request,
  startAnotherSession,
  UnreadableAnswer,
} from './request';

const PATH = '/api/v1/things';

async function failureOf(action: Promise<unknown>): Promise<unknown> {
  try {
    await action;
  } catch (error) {
    return error;
  }
  throw new Error('The request was expected to fail, and it did not.');
}

it('returns the body of a successful answer', async () => {
  server.use(http.get(PATH, () => HttpResponse.json({ name: 'a thing' })));

  const body = await request<{ name: string }>(PATH);

  expect(body).toEqual({ name: 'a thing' });
});

it('returns nothing when the answer has no body', async () => {
  server.use(http.delete(PATH, () => new HttpResponse(null, { status: 204 })));

  const body = await request<void>(PATH, { method: 'DELETE' });

  expect(body).toBeUndefined();
});

it('returns nothing when a created answer has no body, as the answer to a sign-in', async () => {
  server.use(http.post(PATH, () => new HttpResponse(null, { status: 201 })));

  const body = await request<void>(PATH, { method: 'POST' });

  expect(body).toBeUndefined();
});

it('returns the body of a created answer that has one', async () => {
  server.use(http.post(PATH, () => HttpResponse.json({ id: 7 }, { status: 201 })));

  const body = await request<{ id: number }>(PATH, { method: 'POST' });

  expect(body).toEqual({ id: 7 });
});

it('reports a successful answer whose body is not JSON', async () => {
  server.use(http.get(PATH, () => new HttpResponse('not JSON')));

  const failure = await failureOf(request(PATH));

  expect(failure).toBeInstanceOf(SyntaxError);
});

it('asks for JSON when the caller names no format', async () => {
  let accept: string | null = null;
  server.use(
    http.get(PATH, ({ request: sent }) => {
      accept = sent.headers.get('Accept');
      return HttpResponse.json({});
    }),
  );

  await request(PATH);

  expect(accept).toBe('application/json');
});

// A caller may hand the headers over in any of the forms the browser takes.
it.each<[string, HeadersInit]>([
  ['an object', { Accept: 'text/csv', 'X-Sample': 'kept' }],
  ['an object with a name in small letters', { accept: 'text/csv', 'X-Sample': 'kept' }],
  ['a set of headers', new Headers({ Accept: 'text/csv', 'X-Sample': 'kept' })],
  [
    'a list of pairs',
    [
      ['Accept', 'text/csv'],
      ['X-Sample', 'kept'],
    ],
  ],
])(
  'keeps the format and the other headers the caller has set as %s',
  async (_form, callerHeaders) => {
    let headers = new Headers();
    server.use(
      http.get(PATH, ({ request: sent }) => {
        headers = sent.headers;
        return HttpResponse.json({});
      }),
    );

    await request(PATH, { headers: callerHeaders });

    expect(headers.get('Accept')).toBe('text/csv');
    expect(headers.get('X-Sample')).toBe('kept');
  },
);

it.each([
  [401, 'unauthorized'],
  [403, 'forbidden'],
  [404, 'not-found'],
  [500, 'internal-error'],
])(
  'turns the answer %i into an error with the status and the description',
  async (status, code) => {
    server.use(http.get(PATH, () => HttpResponse.json(problem(status, code), { status })));

    const error = await failureOf(request(PATH));

    expect(isApiError(error)).toBe(true);
    expect(error).toMatchObject({
      name: 'ApiError',
      status,
      problem: { code, requestId: 'prepared-request' },
      message: `The prepared answer ${status}.`,
    });
  },
);

it.each([
  ['is not JSON', () => new Response('{"id":"mat', { status: 201 })],
  [
    'breaks off',
    () =>
      new Response(
        new ReadableStream({ start: (body) => body.error(new TypeError('terminated')) }),
        { status: 201 },
      ),
  ],
])('says that a change was accepted when its answer %s', async (_, answer) => {
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  vi.spyOn(window, 'fetch').mockImplementationOnce(() => Promise.resolve(answer()));

  const failure = await failureOf(request(PATH, { method: 'POST' }));

  expect(failure).toBeInstanceOf(UnreadableAnswer);
  expect((failure as Error).cause).toBeInstanceOf(Error);
});

it('takes an accepted change for done only when its answer is the expected one', async () => {
  server.use(http.post(PATH, () => HttpResponse.json({ id: 'a-thing' }, { status: 201 })));
  const isExpected = vi.fn(() => true);

  expect(await request(PATH, { method: 'POST' }, { isExpected })).toEqual({ id: 'a-thing' });
  expect(isExpected).toHaveBeenCalledExactlyOnceWith(201, { id: 'a-thing' });

  isExpected.mockReturnValue(false);
  const failure = await failureOf(request(PATH, { method: 'POST' }, { isExpected }));

  expect(failure).toBeInstanceOf(UnreadableAnswer);
});

it('looks at the answer to a reading too when it is told what to expect', async () => {
  const isExpected = vi.fn(() => true);
  server.use(http.get(PATH, () => HttpResponse.json({ id: 'a-thing' })));
  expect(await request(PATH, undefined, { isExpected })).toEqual({ id: 'a-thing' });
  expect(isExpected).toHaveBeenCalledExactlyOnceWith(200, { id: 'a-thing' });

  isExpected.mockReturnValue(false);
  const ofAnotherKind = await failureOf(request(PATH, undefined, { isExpected }));
  expect(ofAnotherKind).toBeInstanceOf(UnreadableAnswer);

  server.use(http.get(PATH, () => new HttpResponse('<html>Sign in to the network</html>')));
  const notJson = await failureOf(request(PATH, undefined, { isExpected }));
  expect(notJson).toBeInstanceOf(UnreadableAnswer);
  expect((notJson as Error).message).toBe('The answer cannot be read.');
});

it('keeps only the status when the body of a failed answer is not JSON', async () => {
  server.use(http.get(PATH, () => new HttpResponse('<html>Bad gateway</html>', { status: 502 })));

  const error = await failureOf(request(PATH));

  expect(error).toMatchObject({
    status: 502,
    problem: null,
    message: 'The server answered with the status 502.',
  });
});

it.each([
  ['a text', '"down"'],
  ['an empty value', 'null'],
  ['an object without the name of the error', '{"requestId":"1"}'],
  ['an object without the number of the request', '{"code":"internal-error"}'],
])('does not take %s in a failed answer for a description of the error', async (_, body) => {
  server.use(
    http.get(
      PATH,
      () =>
        new HttpResponse(body, { status: 500, headers: { 'Content-Type': 'application/json' } }),
    ),
  );

  const error = await failureOf(request(PATH));

  expect(error).toMatchObject({ status: 500, problem: null });
});

it('reports no answer at all as a failure of the network and keeps its cause', async () => {
  server.use(http.get(PATH, () => HttpResponse.error()));

  const error = await failureOf(request(PATH));

  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({
    status: NETWORK_FAILURE,
    problem: null,
    message: 'The server did not answer.',
  });
  expect((error as ApiError).cause).toBeInstanceOf(Error);
});

it('does not take an ordinary error for an error of a request', () => {
  const error = new Error('Something else failed.');

  const result = isApiError(error);

  expect(result).toBe(false);
});

const TOKEN_HEADER = 'X-XSRF-TOKEN';

function theBrowserHolds(...cookies: string[]): void {
  for (const cookie of cookies) {
    document.cookie = `${cookie}; Path=/`;
  }
}

// The address the token comes from: every request for it is counted, and the answer may bring a cookie.
function theServerGivesTheToken(...tokens: string[]): { requests: number } {
  const source = { requests: 0 };
  server.use(
    http.get(LANGUAGES_PATH, () => {
      const token = tokens[source.requests];
      source.requests += 1;
      if (token !== undefined) {
        theBrowserHolds(`XSRF-TOKEN=${token}`);
      }
      return HttpResponse.json(languages);
    }),
  );
  return source;
}

// What the server has received at the address of the test: the token of every attempt, in their order.
function theServerRemembersTheTokens(
  answer: (attempt: number) => Response = () => HttpResponse.json({}),
): (string | null)[] {
  const tokens: (string | null)[] = [];
  server.use(
    http.all(PATH, ({ request: sent }) => {
      tokens.push(sent.headers.get(TOKEN_HEADER));
      return answer(tokens.length);
    }),
  );
  return tokens;
}

function refusal(status: number, code: string): Response {
  return HttpResponse.json(problem(status, code), { status });
}

it.each(['POST', 'PUT', 'PATCH', 'DELETE', 'post'])(
  'sends the token of the cookie with a changing request %s',
  async (method) => {
    theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
    const source = theServerGivesTheToken();
    const tokens = theServerRemembersTheTokens();

    await request(PATH, { method });

    expect(tokens).toEqual(['token-of-the-cookie']);
    expect(source.requests).toBe(0);
  },
);

it.each([undefined, 'GET', 'get'])(
  'sends no token with a reading request, the method is %s',
  async (method) => {
    theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
    const source = theServerGivesTheToken();
    const tokens = theServerRemembersTheTokens();

    await request(PATH, { method });

    expect(tokens).toEqual([null]);
    expect(source.requests).toBe(0);
  },
);

it('finds the token among the other cookies of the browser', async () => {
  theBrowserHolds('MY-XSRF-TOKEN=of-another-cookie', 'XSRF-TOKEN=the-right-one', 'theme=dark');
  const tokens = theServerRemembersTheTokens();

  await request(PATH, { method: 'POST' });

  expect(tokens).toEqual(['the-right-one']);
});

it('reads the token anew for every request, so a new token of the server is used at once', async () => {
  const tokens = theServerRemembersTheTokens();
  theBrowserHolds('XSRF-TOKEN=before-the-sign-in');
  await request(PATH, { method: 'POST' });

  theBrowserHolds('XSRF-TOKEN=after-the-sign-in');
  await request(PATH, { method: 'POST' });

  expect(tokens).toEqual(['before-the-sign-in', 'after-the-sign-in']);
});

it.each([
  ['no token', []],
  ['an empty token', ['XSRF-TOKEN=']],
])('asks the server for the token first when the browser holds %s', async (_, cookies) => {
  theBrowserHolds(...cookies);
  const source = theServerGivesTheToken('token-of-the-server');
  const tokens = theServerRemembersTheTokens();

  await request(PATH, { method: 'POST' });

  expect(source.requests).toBe(1);
  expect(tokens).toEqual(['token-of-the-server']);
});

it('does not send a changing request when the server gives no token', async () => {
  const source = theServerGivesTheToken();
  const tokens = theServerRemembersTheTokens();

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(source.requests).toBe(1);
  expect(tokens).toEqual([]);
  expect(error).toMatchObject({ message: 'The server gave no anti-forgery token.' });
});

it('reports the refusal of the request for the token and does not send the changing request', async () => {
  server.use(http.get(LANGUAGES_PATH, () => refusal(500, 'common.internal-error')));
  const tokens = theServerRemembersTheTokens();

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(tokens).toEqual([]);
  expect(error).toMatchObject({ status: 500, problem: { code: 'common.internal-error' } });
});

it('does not repeat a request when the server gives the refused token again', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  const source = theServerGivesTheToken('refused');
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(source.requests).toBe(1);
  expect(tokens).toEqual(['refused']);
  expect(error).toMatchObject({ status: 403, problem: { code: 'auth.csrf' } });
});

it('does not repeat a request with a refused token when the server gives no new token', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  server.use(
    http.get(LANGUAGES_PATH, () => {
      theBrowserHolds('XSRF-TOKEN=');
      return HttpResponse.json(languages);
    }),
  );
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(tokens).toEqual(['refused']);
  expect(error).toMatchObject({ message: 'The server gave no anti-forgery token.' });
});

it('reports a failure of the network when the token cannot be asked for', async () => {
  server.use(http.get(LANGUAGES_PATH, () => HttpResponse.error()));
  const tokens = theServerRemembersTheTokens();

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(error).toMatchObject({ status: NETWORK_FAILURE });
  expect(tokens).toEqual([]);
});

it('takes a new token and sends the request once more when the server refuses the token', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  const source = theServerGivesTheToken('fresh');
  const tokens = theServerRemembersTheTokens((attempt) =>
    attempt === 1 ? refusal(403, 'auth.csrf') : HttpResponse.json({ name: 'done' }),
  );

  const body = await request<{ name: string }>(PATH, { method: 'POST' });

  expect(body).toEqual({ name: 'done' });
  expect(source.requests).toBe(1);
  expect(tokens).toEqual(['refused', 'fresh']);
});

it('gives the answer without a body of the second attempt as it is', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  theServerGivesTheToken('fresh');
  theServerRemembersTheTokens((attempt) =>
    attempt === 1 ? refusal(403, 'auth.csrf') : new HttpResponse(null, { status: 204 }),
  );

  const body = await request<void>(PATH, { method: 'DELETE' });

  expect(body).toBeUndefined();
});

it('repeats a request with a refused token once only and then reports the refusal', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  theServerGivesTheToken('fresh');
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(tokens).toEqual(['refused', 'fresh']);
  expect(error).toMatchObject({ status: 403, problem: { code: 'auth.csrf' } });
});

it('reports the failure of the second attempt, not the refusal of the first one', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  theServerGivesTheToken('fresh');
  theServerRemembersTheTokens((attempt) =>
    attempt === 1 ? refusal(403, 'auth.csrf') : refusal(409, 'conflict'),
  );

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(error).toMatchObject({ status: 409, problem: { code: 'conflict' } });
});

it.each([
  ['another refusal of a changing request', 'POST', 'auth.forbidden'],
  ['a refusal of a reading request', 'GET', 'auth.csrf'],
])('does not repeat %s', async (_, method, code) => {
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  const source = theServerGivesTheToken('fresh');
  const tokens = theServerRemembersTheTokens(() => refusal(403, code));

  await failureOf(request(PATH, { method }));

  expect(tokens).toHaveLength(1);
  expect(source.requests).toBe(0);
});

it('reports a failed changing request the server has not described by its status', async () => {
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  const tokens = theServerRemembersTheTokens(
    () => new HttpResponse('<html>Bad gateway</html>', { status: 502 }),
  );

  const error = await failureOf(request(PATH, { method: 'POST' }));

  expect(isApiError(error)).toBe(true);
  expect(error).toMatchObject({ status: 502, problem: null });
  expect(tokens).toHaveLength(1);
});

it('keeps the number of seconds the server asks to wait', async () => {
  server.use(
    http.get(PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: { 'Retry-After': '58' },
      }),
    ),
  );

  const error = await failureOf(request(PATH));

  expect(error).toMatchObject({ status: 429, retryAfterSeconds: 58 });
});

it.each([
  ['no time to wait', undefined],
  ['a date instead of seconds', 'Wed, 21 Oct 2026 07:28:00 GMT'],
  ['seconds with something after them', '58 seconds'],
  ['something before the seconds', 'in 58'],
  ['nothing in the header', ''],
])('keeps no time to wait when the failed answer names %s', async (_, header) => {
  server.use(
    http.get(PATH, () =>
      HttpResponse.json(problem(429, 'auth.too-many-attempts'), {
        status: 429,
        headers: header === undefined ? {} : { 'Retry-After': header },
      }),
    ),
  );

  const error = await failureOf(request(PATH));

  expect(error).toMatchObject({ status: 429, retryAfterSeconds: null });
});

it.each([
  [400, null],
  [413, null],
  [415, null],
  [403, 58],
  [409, 58],
  [429, 58],
  [503, 58],
])(
  'takes a time to wait from a refusal %i only when a wait may help: %j',
  async (status, seconds) => {
    server.use(
      http.get(PATH, () => new HttpResponse(null, { status, headers: { 'Retry-After': '58' } })),
    );

    const error = await failureOf(request(PATH));

    expect(error).toMatchObject({ status, problem: null, retryAfterSeconds: seconds });
  },
);

it.each([
  ['5', 5],
  ['0', 0],
  ['soon', null],
  [null, null],
])(
  'tells how long an accepted answer asks to wait: the header %j is %j',
  async (header, seconds) => {
    const headers: Record<string, string> = header === null ? {} : { 'Retry-After': header };
    server.use(http.get(PATH, () => HttpResponse.json({ name: 'Travel' }, { headers })));
    const told = vi.fn();

    const answer = await request(PATH, undefined, { onRetryAfter: told });

    expect(answer).toEqual({ name: 'Travel' });
    expect(told.mock.calls).toEqual([[seconds]]);
  },
);

it('keeps no time to wait in an error that is made without it', () => {
  const error = new ApiError(500, null);

  expect(error.retryAfterSeconds).toBeNull();
});

it('names the words of a failure: no connection, a failed server, anything else', () => {
  expect(failureKey(new ApiError(0, null))).toBe('errors.network');
  expect(failureKey(new ApiError(500, null))).toBe('errors.server');
  expect(failureKey(new ApiError(499, null))).toBe('errors.unexpected');
  expect(failureKey(new Error('broken'))).toBe('errors.unexpected');
});

// The server holds its answer until the test lets it go, so the user can change in the meantime.
function anAnswerHeldBack(answer: () => Response) {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.all(PATH, async () => {
      asked = true;
      await untilLetGo;
      return answer();
    }),
  );
  return { letItGo, asked: () => asked };
}

it.each([
  ['a successful answer', () => HttpResponse.json({ name: 'Anna' })],
  [
    'the answer 401',
    () => HttpResponse.json(problem(401, 'auth.unauthenticated'), { status: 401 }),
  ],
  ['no answer at all', () => HttpResponse.error()],
])(
  'gives %s that comes after the user has changed as an answer of an earlier session',
  async (_, answer) => {
    const held = anAnswerHeldBack(answer);
    const asked = failureOf(request(PATH));
    await vi.waitFor(() => expect(held.asked()).toBe(true));

    startAnotherSession();
    held.letItGo();

    const error = await asked;
    expect(error).toBeInstanceOf(AnswerOfAnEarlierSession);
    expect(isAnswerOfAnEarlierSession(error)).toBe(true);
    expect(isApiError(error)).toBe(false);
  },
);

it('gives the answer to a request asked after the user has changed as it is', async () => {
  startAnotherSession();
  server.use(http.get(PATH, () => HttpResponse.json({ name: 'Bob' })));

  const body = await request<{ name: string }>(PATH);

  expect(body).toEqual({ name: 'Bob' });
});

it('does not take an error of a request for an answer of an earlier session', () => {
  expect(isAnswerOfAnEarlierSession(new ApiError(401, null))).toBe(false);
  expect(new AnswerOfAnEarlierSession()).toMatchObject({
    name: 'AnswerOfAnEarlierSession',
    message: 'The answer came after the user had changed.',
  });
});

// The request for the token waits until the test lets it go, so the user can change between the token and the request.
function theTokenHeldBack(token: string) {
  let letItGo = () => {};
  const untilLetGo = new Promise<void>((resolve) => {
    letItGo = resolve;
  });
  let asked = false;
  server.use(
    http.get(LANGUAGES_PATH, async () => {
      asked = true;
      await untilLetGo;
      theBrowserHolds(`XSRF-TOKEN=${token}`);
      return HttpResponse.json(languages);
    }),
  );
  return { letItGo, asked: () => asked };
}

it('sends nothing for an owner whose session has ended before the request', async () => {
  const owner = currentSession();
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  const tokens = theServerRemembersTheTokens();
  startAnotherSession();

  const error = await failureOf(request(PATH, { method: 'PATCH' }, { owner }));

  expect(error).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(tokens).toEqual([]);
});

it('sends the request of the owner whose session is still there', async () => {
  const owner = currentSession();
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  const tokens = theServerRemembersTheTokens();

  await request(PATH, { method: 'PATCH' }, { owner });

  expect(tokens).toEqual(['token-of-the-cookie']);
});

it('does not send a changing request when the user changes while the token is asked for', async () => {
  const held = theTokenHeldBack('token-of-the-next-user');
  const tokens = theServerRemembersTheTokens();
  const sent = failureOf(request(PATH, { method: 'PATCH' }, { owner: currentSession() }));
  await vi.waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  expect(await sent).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(tokens).toEqual([]);
});

it('does not send a refused request again when the user changes while a new token is asked for', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  const held = theTokenHeldBack('token-of-the-next-user');
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));
  const sent = failureOf(request(PATH, { method: 'PATCH' }, { owner: currentSession() }));
  await vi.waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  expect(await sent).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(tokens).toEqual(['refused']);
});

it('gives the answer that sets the cookie also when the user has changed while it was on its way', async () => {
  const held = anAnswerHeldBack(() => new HttpResponse(null, { status: 201 }));
  const sent = request<void>(
    PATH,
    { method: 'GET' },
    { owner: currentSession(), keptAfterAChange: true },
  );
  await vi.waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  await expect(sent).resolves.toBeUndefined();
});

it('gives a refusal of a request that sets the cookie, after the user has changed, as an answer of an earlier session', async () => {
  const held = anAnswerHeldBack(() =>
    HttpResponse.json(problem(401, 'auth.invalid-credentials'), { status: 401 }),
  );
  const sent = failureOf(
    request<void>(PATH, { method: 'GET' }, { owner: currentSession(), keptAfterAChange: true }),
  );
  await vi.waitFor(() => expect(held.asked()).toBe(true));

  startAnotherSession();
  held.letItGo();

  expect(await sent).toBeInstanceOf(AnswerOfAnEarlierSession);
});

it('checks before each sending of a change, the second try after a refused token too', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  theServerGivesTheToken('token-of-the-same-user');
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));
  const checks: string[] = [];

  await failureOf(
    request(
      PATH,
      { method: 'PATCH' },
      {
        owner: currentSession(),
        beforeSending: () => {
          checks.push(`before ${tokens.length}`);
          return Promise.resolve();
        },
        onRefusedToken: () => checks.push(`refused ${tokens.length}`),
      },
    ),
  );

  // The second refusal is the end: no other try follows it.
  expect(checks).toEqual(['before 0', 'refused 1', 'before 1']);
  expect(tokens).toEqual(['refused', 'token-of-the-same-user']);
});

it('sends no second try when the check finds another user after the token was refused', async () => {
  theBrowserHolds('XSRF-TOKEN=refused');
  theServerGivesTheToken('token-of-the-next-user');
  const tokens = theServerRemembersTheTokens(() => refusal(403, 'auth.csrf'));
  let checked = 0;

  const error = await failureOf(
    request(
      PATH,
      { method: 'PATCH' },
      {
        owner: currentSession(),
        beforeSending: () => {
          checked += 1;
          if (checked === 2) {
            startAnotherSession();
          }
          return Promise.resolve();
        },
      },
    ),
  );

  expect(error).toBeInstanceOf(AnswerOfAnEarlierSession);
  expect(tokens).toEqual(['refused']);
});

it('sends nothing when the check before a change fails', async () => {
  theBrowserHolds('XSRF-TOKEN=token-of-the-cookie');
  const tokens = theServerRemembersTheTokens();
  const refused = new Error('Another user is signed in.');

  const error = await failureOf(
    request(PATH, { method: 'PATCH' }, { beforeSending: () => Promise.reject(refused) }),
  );

  expect(error).toBe(refused);
  expect(tokens).toEqual([]);
});

it('makes no check before reading', async () => {
  server.use(http.get(PATH, () => HttpResponse.json({ name: 'a thing' })));
  const check = vi.fn(() => Promise.resolve());

  await request(PATH, undefined, { beforeSending: check });

  expect(check).not.toHaveBeenCalled();
});
