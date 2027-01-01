import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MaterialSummaryResponse } from '../../../shared/models/api';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { withRequests } from '../../../shared/testing/render';
import { inTheLibrary, material, problem, server } from '../../../shared/testing/server';
import { useParsingWatch } from './parsingWatch';

const queued = (name: string) => inTheLibrary(name, { status: 'processing', state: 'queued' });
const parsing = (name: string) => inTheLibrary(name, { status: 'processing', state: 'parsing' });

type Answer = {
  state?: string | null;
  status?: string;
  code?: number;
  problem?: string;
  retryAfter?: string;
};

// What the server says of a material, and which materials it was asked about, in the order asked.
const answers = new Map<string, Answer>();
let asked: string[] = [];
let visibility: DocumentVisibilityState = 'visible';

function theServerSays(name: string, answer: Answer) {
  answers.set(name, { ...answers.get(name), ...answer });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  answers.clear();
  asked = [];
  visibility = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  server.use(
    http.get('/api/v1/materials/:id', ({ params }) => {
      const name = String(params.id).replace('id-of-', '');
      asked.push(name);
      const {
        code = 200,
        problem: reason = 'refused',
        retryAfter,
        ...fields
      } = answers.get(name) ?? {};
      const headers: Record<string, string> = retryAfter ? { 'Retry-After': retryAfter } : {};
      return code === 200
        ? HttpResponse.json({ ...material, id: String(params.id), ...fields }, { headers })
        : HttpResponse.json(problem(code, reason), { status: code });
    }),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

// The time goes on by steps, and the answers on their way come between them.
async function pass(seconds: number) {
  for (let step = 0; step < seconds * 10; step += 1) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
      await new Promise((resolve) => setImmediate(resolve));
    });
  }
}

function watch(materials: MaterialSummaryResponse[], readAgain = vi.fn(async () => true)) {
  const requests = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const hook = renderHook(({ shown }) => useParsingWatch(shown, readAgain), {
    initialProps: { shown: materials },
    wrapper: ({ children }) => withRequests(children, requests),
  });
  return {
    ...hook,
    requests,
    readAgain,
    show: (shown: MaterialSummaryResponse[]) => hook.rerender({ shown }),
  };
}

it('asks about nothing when no material is processed', async () => {
  const timers = vi.spyOn(window, 'setTimeout');
  watch([inTheLibrary('Food'), inTheLibrary('Travel', { status: 'not_parsed' })]);

  await pass(3);

  expect(asked).toEqual([]);
  // Not even a timer that wakes the page for nothing.
  expect(timers.mock.calls.filter(([, pause]) => pause === 1000)).toEqual([]);
});

it('asks about each material in the queue or parsed now, once a second, and not about the others', async () => {
  theServerSays('Clothes', { state: 'parsing' });
  const { readAgain } = watch([inTheLibrary('Food'), queued('Travel'), parsing('Clothes')]);

  await pass(0.9);
  expect(asked).toEqual([]);
  await pass(0.3);
  expect(asked.toSorted()).toEqual(['Clothes', 'Travel']);
  await pass(1.1);

  expect(asked).toHaveLength(4);
  expect(readAgain).not.toHaveBeenCalled();
});

it.each([
  ['as long as the server asks', '5', undefined, 5],
  ['the longest of two times', '2', '4', 4],
  ['a second when the server names no time', undefined, undefined, 1],
  ['a second when the server names none to wait', '0', undefined, 1],
  ['a second when the time is not a number', 'soon', undefined, 1],
])('waits %s before the next question', async (_, one, other, seconds) => {
  theServerSays('Travel', { retryAfter: one });
  theServerSays('Work', { retryAfter: other });
  watch([queued('Travel'), queued('Work')]);
  await pass(1.2);
  expect(asked).toHaveLength(2);

  await pass(seconds - 0.4);
  expect(asked).toHaveLength(2);
  await pass(0.6);

  expect(asked).toHaveLength(4);
});

it.each([
  ['has begun to be parsed', { state: 'parsing' }],
  ['is parsed', { status: 'parsed', state: null }],
  ['is not parsed', { status: 'not_parsed', state: null }],
  ['is deleted', { code: 404 }],
])('reads the lists again when a material %s', async (_, answer) => {
  const { readAgain, show } = watch([queued('Travel'), queued('Work')]);
  await pass(1.2);
  expect(readAgain).not.toHaveBeenCalled();

  theServerSays('Travel', answer);
  await pass(1);
  expect(readAgain).toHaveBeenCalledTimes(1);

  // The new list names only the other one: only it is asked about from now on.
  show([inTheLibrary('Travel'), queued('Work')]);
  asked = [];
  await pass(1.2);
  expect(asked).toEqual(['Work']);
  expect(readAgain).toHaveBeenCalledTimes(1);
});

it('sees the end of a material whose state the list does not name', async () => {
  theServerSays('Travel', { status: 'parsed', state: null });
  const { readAgain } = watch([inTheLibrary('Travel', { status: 'processing', state: null })]);

  await pass(1.2);

  expect(readAgain).toHaveBeenCalledTimes(1);
});

it.each([
  ['is parsed', { status: 'parsed', state: null }],
  ['is deleted', { code: 404 }],
])(
  'goes on while the lists still name a material that %s, and stops when they fail',
  async (_, answer) => {
    theServerSays('Travel', answer);
    const readAgain = vi.fn(async () => true);
    watch([queued('Travel')], readAgain);
    await pass(1.2);
    await pass(1);
    expect(readAgain).toHaveBeenCalledTimes(2);

    readAgain.mockResolvedValue(false);
    await pass(1);
    expect(readAgain).toHaveBeenCalledTimes(3);
    await pass(5);

    expect(readAgain).toHaveBeenCalledTimes(3);
  },
);

it('stops at a failure until the page is opened again', async () => {
  theServerSays('Travel', { code: 500 });
  const { unmount, readAgain } = watch([queued('Travel'), queued('Work')]);
  await pass(1.2);
  expect(asked).toHaveLength(2);

  await pass(5);
  expect(asked).toHaveLength(2);
  expect(readAgain).not.toHaveBeenCalled();

  unmount();
  watch([queued('Travel')]);
  await pass(1.2);
  expect(asked).toHaveLength(3);
});

const told = () => useToasts.getState().toasts.map(({ message }: { message?: string }) => message);

it('asks nothing more after a failure when the materials change while the page is open', async () => {
  theServerSays('Travel', { code: 500 });
  const { show } = watch([queued('Travel')]);
  await pass(1.2);
  expect(asked).toHaveLength(1);

  show([parsing('Travel'), queued('Work')]);
  await pass(3);

  expect(asked).toHaveLength(1);
  expect(told()).toEqual(['errors.server']);
});

it('asks nothing more also after the lists could not be read, whatever changes later', async () => {
  theServerSays('Travel', { status: 'parsed', state: null });
  const { show } = watch(
    [queued('Travel')],
    vi.fn(async () => false),
  );
  await pass(1.2);
  expect(asked).toHaveLength(1);

  show([queued('Travel'), queued('Work')]);
  await pass(3);

  expect(asked).toHaveLength(1);
});

it('tells one failure of several different ones', async () => {
  theServerSays('Travel', { code: 500 });
  theServerSays('Work', { code: 403 });
  watch([queued('Travel'), queued('Work')]);

  await pass(1.2);

  expect(told()).toHaveLength(1);
});

it('tells also of a refusal that leaves the page as it is', async () => {
  theServerSays('Travel', { code: 403 });
  watch([queued('Travel')]);

  await pass(1.2);

  expect(told()).toEqual(['errors.unexpected']);
});

it('leaves the end of the session to the common handler', async () => {
  theServerSays('Travel', { code: 401, problem: 'auth.unauthenticated' });
  watch([queued('Travel')]);

  await pass(1.2);

  expect(asked).toHaveLength(1);
  expect(told()).toEqual([]);
});

it('tells nothing of a failure that comes after the page is left', async () => {
  const slow = anAnswerHeldBack();
  server.use(
    http.get('/api/v1/materials/:id', async () => {
      await slow.held();
      return HttpResponse.json(problem(500, 'internal'), { status: 500 });
    }),
  );
  const { unmount } = watch([queued('Travel')]);
  await pass(1.2);

  unmount();
  slow.letItGo();
  await pass(0.5);

  expect(told()).toEqual([]);
});

it('keeps the pause of the server when the materials change', async () => {
  theServerSays('Travel', { retryAfter: '5' });
  const { show } = watch([queued('Travel')]);
  await pass(1.2);
  expect(asked).toHaveLength(1);

  show([parsing('Travel')]);
  await pass(4.5);
  expect(asked).toHaveLength(1);
  await pass(1);

  expect(asked).toHaveLength(2);
});

it('waits a minute at most, whatever the server names', async () => {
  theServerSays('Travel', { retryAfter: '2592000' });
  watch([queued('Travel')]);
  await pass(1.2);

  await pass(59);
  expect(asked).toHaveLength(1);
  await pass(1);

  expect(asked).toHaveLength(2);
});

it('asks nothing in a hidden tab, and at once when the user comes back', async () => {
  watch([queued('Travel')]);
  await pass(1.2);
  visibility = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));

  await pass(5);
  expect(asked).toHaveLength(1);

  visibility = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0.1);
  expect(asked).toHaveLength(2);
  await pass(0.7);
  expect(asked).toHaveLength(2);
  await pass(0.5);
  expect(asked).toHaveLength(3);
});

it('asks at once at a return before the time, and then waits the whole time again', async () => {
  watch([queued('Travel')]);
  await pass(1.2);
  await pass(0.5);
  expect(asked).toHaveLength(1);

  document.dispatchEvent(new Event('visibilitychange'));
  await pass(0.8);
  expect(asked).toHaveLength(2);

  await pass(0.5);
  expect(asked).toHaveLength(3);
});

it('asks nothing more when the page is left while the lists are read again', async () => {
  theServerSays('Travel', { status: 'parsed', state: null });
  let listsAreRead: (isRead: boolean) => void = () => {};
  const readAgain = vi.fn(() => new Promise<boolean>((resolve) => (listsAreRead = resolve)));
  const { unmount } = watch([queued('Travel')], readAgain);
  await pass(1.2);
  expect(readAgain).toHaveBeenCalledTimes(1);

  unmount();
  listsAreRead(true);
  await pass(2);

  expect(asked).toHaveLength(1);
});

it('does not begin anew after a failure when the user comes back to the tab', async () => {
  theServerSays('Travel', { code: 500 });
  watch([queued('Travel')]);
  await pass(1.2);

  document.dispatchEvent(new Event('visibilitychange'));
  await pass(2);

  expect(asked).toHaveLength(1);
});

it('asks once more only after the answer on its way, also when the user comes back meanwhile', async () => {
  const slow = anAnswerHeldBack();
  server.use(
    http.get('/api/v1/materials/:id', async () => {
      await slow.held();
      return HttpResponse.json({ ...material, state: 'queued' });
    }),
  );
  const { requests } = watch([queued('Travel')]);
  await pass(1.2);
  expect(slow.asked()).toBe(1);
  // Under the name of the materials, apart from the lists.
  const [question] = requests.getQueryCache().findAll({ queryKey: ['materials'] });
  expect(question.queryKey).toEqual(['materials', 'one', 'id-of-Travel']);
  expect(question.meta).toEqual({ failureShownByThePage: true });

  document.dispatchEvent(new Event('visibilitychange'));
  await pass(3);
  expect(slow.asked()).toBe(1);

  slow.letItGo();
  await pass(1.2);
  expect(slow.asked()).toBe(2);
});

it.each<[string, (hook: ReturnType<typeof watch>) => void]>([
  ['the page is left', ({ unmount }) => unmount()],
  ['the list names other materials', ({ show }) => show([inTheLibrary('Food')])],
])('does nothing with an answer that comes after %s', async (_, leave) => {
  const slow = anAnswerHeldBack();
  let questions = 0;
  server.use(
    http.get('/api/v1/materials/:id', async () => {
      questions += 1;
      await slow.held();
      return HttpResponse.json({ ...material, status: 'parsed', state: null });
    }),
  );
  const hook = watch([queued('Travel')]);
  await pass(1.2);
  expect(slow.asked()).toBe(1);

  leave(hook);
  slow.letItGo();
  await pass(3);

  expect(hook.readAgain).not.toHaveBeenCalled();
  expect(questions).toBe(1);
});

it('waits for the connection and then goes on with one question', async () => {
  const { readAgain } = watch([queued('Travel')]);
  onlineManager.setOnline(false);
  await pass(4);
  expect(asked).toEqual([]);

  theServerSays('Travel', { state: 'parsing' });
  onlineManager.setOnline(true);
  await pass(0.3);

  expect(asked).toHaveLength(1);
  expect(readAgain).toHaveBeenCalledTimes(1);
});
