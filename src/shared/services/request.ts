import type { Problem } from '../models/api';

export const NETWORK_FAILURE = 0;
export const SERVER_ERROR = 500;

const TOKEN_COOKIE = 'XSRF-TOKEN';
const TOKEN_HEADER = 'X-XSRF-TOKEN';
const TOKEN_REFUSED = 'auth.csrf';
// The server gives the cookie with the token in its answer to any request; this address is open to everyone.
const TOKEN_SOURCE = '/api/v1/languages';
const READING_METHOD = 'GET';

export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem | null;
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    problem: Problem | null,
    cause?: unknown,
    retryAfterSeconds: number | null = null,
  ) {
    super(
      problem?.detail ??
        (status === NETWORK_FAILURE
          ? 'The server did not answer.'
          : `The server answered with the status ${status}.`),
      { cause },
    );
    this.name = 'ApiError';
    this.status = status;
    this.problem = problem;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

// The session of this tab: a new mark each time a user signs in or out and when the session ends.
let session = Symbol('session');

const atItsStart = new Set<() => void>();

// What is kept of the user before is forgotten here, so no way to change the user can leave it.
export function atEachNewSession(forget: () => void): void {
  atItsStart.add(forget);
}

export function startAnotherSession(): void {
  session = Symbol('session');
  atItsStart.forEach((forget) => forget());
}

export function currentSession(): symbol {
  return session;
}

// The answer to a request asked before the user changed says nothing to the user there is now.
export class AnswerOfAnEarlierSession extends Error {
  // The answer itself, when one came: a page that keeps a result of a link still tells it.
  constructor(answer?: unknown) {
    super('The answer came after the user had changed.', { cause: answer });
    this.name = 'AnswerOfAnEarlierSession';
  }
}

export function isAnswerOfAnEarlierSession(error: unknown): error is AnswerOfAnEarlierSession {
  return error instanceof AnswerOfAnEarlierSession;
}

// The words for a failed request: no connection, the server failed, or anything else.
export function failureKey(
  error: unknown,
): 'errors.network' | 'errors.server' | 'errors.unexpected' {
  if (isApiError(error) && error.status === NETWORK_FAILURE) {
    return 'errors.network';
  }
  return isApiError(error) && error.status >= SERVER_ERROR ? 'errors.server' : 'errors.unexpected';
}

function isProblem(body: unknown): body is Problem {
  const fields = body as Record<string, unknown> | null;
  return typeof fields?.code === 'string' && typeof fields.requestId === 'string';
}

async function readProblem(response: Response): Promise<Problem | null> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return null;
  }
  return isProblem(body) ? body : null;
}

// Refused for what was sent: a wait makes it no better, and a pause would close the form for what is sent next.
const REFUSED_AS_SENT = new Set([400, 413, 415]);

function retryAfterOf(response: Response): number | null {
  if (REFUSED_AS_SENT.has(response.status)) {
    return null;
  }
  const seconds = response.headers.get('Retry-After');
  return seconds?.match(/^\d+$/) ? Number(seconds) : null;
}

async function failureOf(response: Response): Promise<ApiError> {
  return new ApiError(
    response.status,
    await readProblem(response),
    undefined,
    retryAfterOf(response),
  );
}

// The token is read at the moment of every request: the server gives a new one after a sign-in and a sign-out.
function tokenInTheBrowser(): string | null {
  const start = `${TOKEN_COOKIE}=`;
  const cookie = document.cookie.split('; ').find((pair) => pair.startsWith(start));
  return cookie?.slice(start.length) || null;
}

async function answerTo(
  path: string,
  init: RequestInit | undefined,
  token: string | null,
): Promise<Response> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (token !== null) {
    headers.set(TOKEN_HEADER, token);
  }
  try {
    return await fetch(path, { ...init, headers });
  } catch (cause) {
    throw new ApiError(NETWORK_FAILURE, null, cause);
  }
}

// A changing request is never sent without the token: the server would refuse it and hide the first failure.
async function tokenFromTheServer(): Promise<string> {
  const response = await answerTo(TOKEN_SOURCE, undefined, null);
  if (!response.ok) {
    throw await failureOf(response);
  }
  const token = tokenInTheBrowser();
  if (token === null) {
    throw new Error('The server gave no anti-forgery token.');
  }
  return token;
}

async function bodyOf<T>(response: Response): Promise<T> {
  // An answer may have no body at all, as 204 or 201 of a sign-in, which only sets the cookie of the session.
  const text = await response.text();
  return (text === '' ? undefined : JSON.parse(text)) as T;
}

// An answer of a success that has broken off, cannot be read or is not the one described. After a change the caller
// decides what the user is told, because what has been done is not known.
export class UnreadableAnswer extends Error {
  constructor(cause?: unknown) {
    super('The answer cannot be read.', { cause });
    this.name = 'UnreadableAnswer';
  }
}

type Expected = (status: number, body: unknown) => boolean;

async function answerAsDescribed<T>(response: Response, isExpected: Expected): Promise<T> {
  let body: T;
  try {
    body = await bodyOf<T>(response);
  } catch (error) {
    throw new UnreadableAnswer(error);
  }
  if (!isExpected(response.status, body)) {
    throw new UnreadableAnswer();
  }
  return body;
}

export type Asked = {
  // The session in which the user pressed the button; a request of a page belongs to the session it is asked in.
  owner?: symbol;
  // A sign-in, a sign-out or a new account sets the cookie of the browser: their answer is used whoever is on the screen now.
  keptAfterAChange?: boolean;
  // A change is sent only after this check, each time: after the wait for the token and before a second try too.
  beforeSending?: () => Promise<void>;
  // The server has refused the token and carried nothing out: until the second try goes, the change is not sent.
  onRefusedToken?: () => void;
  // Whether the answer is the one described: asked of a change, and of a reading whose page could not do without it.
  isExpected?: Expected;
  // Called at the answer itself, before the caller reads anything else.
  onAccepted?: () => void;
  // How long the server asks to wait before the next question, also in an answer that is not a refusal; null: not said.
  onRetryAfter?: (seconds: number | null) => void;
};

export async function request<T>(
  path: string,
  init?: RequestInit,
  {
    owner = session,
    keptAfterAChange = false,
    beforeSending,
    onRefusedToken,
    isExpected,
    onAccepted,
    onRetryAfter,
  }: Asked = {},
): Promise<T> {
  const theSameSession = () => {
    if (owner !== session) {
      throw new AnswerOfAnEarlierSession();
    }
  };
  // Nothing is sent for a user who is not there any more: it is checked right before each sending.
  const stillTheOwner = async (changing: boolean) => {
    theSameSession();
    if (changing && beforeSending) {
      await beforeSending();
      theSameSession();
    }
  };
  let answer: T;
  try {
    answer = await ask<T>(path, init, stillTheOwner, isExpected, onRefusedToken, onRetryAfter);
  } catch (error) {
    throw owner === session ? error : new AnswerOfAnEarlierSession(error);
  }
  if (owner !== session && !keptAfterAChange) {
    throw new AnswerOfAnEarlierSession();
  }
  onAccepted?.();
  return answer;
}

async function ask<T>(
  path: string,
  init: RequestInit | undefined,
  stillTheOwner: (changing: boolean) => Promise<void>,
  isExpected?: Expected,
  onRefusedToken?: () => void,
  onRetryAfter?: (seconds: number | null) => void,
): Promise<T> {
  const changing = (init?.method ?? READING_METHOD).toUpperCase() !== READING_METHOD;
  const read = (answer: Response) => {
    onRetryAfter?.(retryAfterOf(answer));
    return changing || isExpected !== undefined
      ? answerAsDescribed<T>(answer, isExpected ?? (() => true))
      : bodyOf<T>(answer);
  };
  const token = changing ? (tokenInTheBrowser() ?? (await tokenFromTheServer())) : null;
  await stillTheOwner(changing);
  let response = await answerTo(path, init, token);
  if (response.ok) {
    return read(response);
  }
  let failure = await failureOf(response);
  if (changing && failure.problem?.code === TOKEN_REFUSED) {
    onRefusedToken?.();
    const newToken = await tokenFromTheServer();
    // The server has not carried out the refused request, so it is sent once more, but only with another token.
    if (newToken !== token) {
      await stillTheOwner(changing);
      response = await answerTo(path, init, newToken);
      if (response.ok) {
        return read(response);
      }
      failure = await failureOf(response);
    }
  }
  throw failure;
}
