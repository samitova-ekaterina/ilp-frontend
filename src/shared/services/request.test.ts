import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { problem, server } from '../testing/server';
import { ApiError, isApiError, NETWORK_FAILURE, request } from './request';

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
