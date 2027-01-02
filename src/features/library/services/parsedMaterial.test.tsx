import { onlineManager, type QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { newRequests, withRequests } from '../../../shared/testing/render';
import {
  inTheLibrary,
  MATERIALS_PATH,
  material,
  pageOfMaterials,
  problem,
  REPORT_PATH,
  server,
  signedInAs,
  teacher,
  theReport,
} from '../../../shared/testing/server';
import {
  MATERIALS_KEY,
  noteAChange,
  noteAnOwnChange,
  readTheMaterialsAgain,
} from './materialReadings';
import { nameInTheLibrary, useMaterials } from './materials';
import { useParsingReport, whyNotParsed } from './parsedMaterial';

function open<T>(useReading: () => T, client = newRequests()) {
  const wrapper = ({ children }: { children: React.ReactNode }) => withRequests(children, client);
  return { ...renderHook(useReading, { wrapper }), client };
}

// The places left to check in the next answers of the server; each answer waits while it is held.
function theServerAnswers(...left: { pendingFlagCount: number; held?: () => Promise<void> }[]) {
  const asked: number[] = [];
  server.use(
    http.get(REPORT_PATH, async () => {
      const { pendingFlagCount, held } = left[Math.min(asked.length, left.length - 1)];
      asked.push(pendingFlagCount);
      await held?.();
      return HttpResponse.json(theReport({ pendingFlagCount }));
    }),
  );
  return asked;
}

const change = (client: QueryClient) => act(() => readTheMaterialsAgain(client));

it('reads the report anew after a change of the materials, once', async () => {
  const asked = theServerAnswers({ pendingFlagCount: 5 }, { pendingFlagCount: 4 });
  const { result, client } = open(() => useParsingReport('food'));
  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(5));

  await change(client);

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
  expect(asked).toHaveLength(2);
});

it('asks once more when the materials have changed while the report was on its way', async () => {
  const first = anAnswerHeldBack();
  const asked = theServerAnswers(
    { pendingFlagCount: 5, held: first.held },
    { pendingFlagCount: 4 },
  );
  const { result, client } = open(() => useParsingReport('food'));
  await waitFor(() => expect(asked).toHaveLength(1));

  const changed = change(client);
  first.letItGo();
  await changed;

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
  expect(asked).toHaveLength(2);
});

it('does not take for new an older answer that was on its way when the page opened again', async () => {
  const first = anAnswerHeldBack();
  const asked = theServerAnswers(
    { pendingFlagCount: 5, held: first.held },
    { pendingFlagCount: 4 },
  );
  const client = newRequests();
  const before = open(() => useParsingReport('food'), client);
  await waitFor(() => expect(asked).toHaveLength(1));
  before.unmount();
  await change(client);

  const { result } = open(() => useParsingReport('food'), client);
  first.letItGo();

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
});

it('shows nothing of a report once the user has changed the material, until the new one has come', async () => {
  const asked = theServerAnswers({ pendingFlagCount: 5 });
  const { result, client } = open(() => useParsingReport('food'));
  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(5));
  server.use(
    http.get(REPORT_PATH, () => HttpResponse.json(problem(500, 'internal'), { status: 500 }), {
      once: true,
    }),
  );

  noteAnOwnChange();
  await change(client);

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.data).toBeUndefined();

  await act(() => result.current.refetch());
  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(5));
  expect(asked).toHaveLength(2);
});

it('leaves to its page the failures it says itself: of a first reading and of one after a change', async () => {
  const { result, client } = open(() => useParsingReport('food'));
  await waitFor(() => expect(result.current.data).toBeDefined());
  const [{ meta, state }] = client.getQueryCache().findAll({ queryKey: MATERIALS_KEY });
  const isShownThere = meta!.failureShownByThePage as (answer: unknown) => boolean;

  expect(isShownThere(undefined)).toBe(true);
  // The user has only come back to the tab: what is on the screen stays, and a message tells of the failure.
  expect(isShownThere(state.data)).toBe(false);
  noteAChange();
  expect(isShownThere(state.data)).toBe(false);
  noteAnOwnChange();
  expect(isShownThere(state.data)).toBe(true);
});

it.each([
  ['to the tab', () => window.dispatchEvent(new Event('visibilitychange'))],
  [
    'of the connection',
    () => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    },
  ],
])('asks once more after a return %s while the report was on its way', async (_, comeBack) => {
  const first = anAnswerHeldBack();
  const asked = theServerAnswers(
    { pendingFlagCount: 5, held: first.held },
    { pendingFlagCount: 4 },
  );
  const { result } = open(() => useParsingReport('food'));
  await waitFor(() => expect(asked).toHaveLength(1));

  act(() => void comeBack());
  first.letItGo();

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
  expect(asked).toHaveLength(2);
});

it('asks once at a return when nothing is on its way, and not at a leaving', async () => {
  const asked = theServerAnswers({ pendingFlagCount: 5 }, { pendingFlagCount: 4 });
  const { result } = open(() => useParsingReport('food'));
  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(5));

  act(() => onlineManager.setOnline(false));
  expect(asked).toHaveLength(1);
  act(() => onlineManager.setOnline(true));

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
  expect(asked).toHaveLength(2);
});

it('reads the report anew each time it is opened', async () => {
  const asked = theServerAnswers({ pendingFlagCount: 5 }, { pendingFlagCount: 4 });
  const client = newRequests();
  const before = open(() => useParsingReport('food'), client);
  await waitFor(() => expect(before.result.current.data?.pendingFlagCount).toBe(5));
  before.unmount();

  const { result } = open(() => useParsingReport('food'), client);

  await waitFor(() => expect(result.current.data?.pendingFlagCount).toBe(4));
  expect(asked).toHaveLength(2);
});

it('asks about the very material of the address, whatever signs its id has', async () => {
  const asked: string[] = [];
  server.use(
    http.get(REPORT_PATH, ({ request }) => {
      asked.push(new URL(request.url).pathname);
      return HttpResponse.json(theReport());
    }),
  );
  const { result } = open(() => useParsingReport('a/b?c'));

  await waitFor(() => expect(result.current.data).toBeDefined());

  expect(asked).toEqual(['/api/v1/materials/a%2Fb%3Fc/parsing-report']);
});

it('keeps the reports of two materials apart', async () => {
  server.use(
    http.get(REPORT_PATH, ({ params }) =>
      HttpResponse.json(theReport({ name: `Report of ${String(params.id)}` })),
    ),
  );
  const client = newRequests();
  const food = open(() => useParsingReport('food'), client);
  const travel = open(() => useParsingReport('travel'), client);

  await waitFor(() => expect(food.result.current.data?.name).toBe('Report of food'));
  await waitFor(() => expect(travel.result.current.data?.name).toBe('Report of travel'));
});

it.each([
  ['stillParsed', 409, 'material.not-parsed', 'processing'],
  ['parsingFailed', 409, 'material.not-parsed', 'not_parsed'],
  [null, 409, 'material.another-reason', 'not_parsed'],
  [null, 503, 'common.unavailable', 'not_parsed'],
])('names the reason %s of the answer %i %s', async (why, status, code, state) => {
  server.use(
    http.get(REPORT_PATH, () => HttpResponse.json(problem(status, code), { status })),
    http.get(`${MATERIALS_PATH}/:id`, () => HttpResponse.json({ ...material, status: state })),
  );
  const { result } = open(() => useParsingReport('food'));

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(whyNotParsed(result.current.error)).toBe(why);
  expect(result.current.error).toMatchObject({ status });
});

it.each([
  ['the refusal names no reason', () => HttpResponse.json({}, { status: 409 }), undefined],
  [
    'the state of the material is not described',
    () => HttpResponse.json(problem(409, 'material.not-parsed'), { status: 409 }),
    {},
  ],
])('names no reason when %s', async (_, refused, state) => {
  server.use(
    http.get(REPORT_PATH, refused),
    http.get(`${MATERIALS_PATH}/:id`, () => HttpResponse.json(state)),
  );
  const { result } = open(() => useParsingReport('food'));

  await waitFor(() => expect(result.current.isError).toBe(true));

  expect(whyNotParsed(result.current.error)).toBeNull();
});

it('names a material that the library has read, and none of another one', async () => {
  server.use(
    signedInAs(teacher),
    http.get(MATERIALS_PATH, () =>
      HttpResponse.json(pageOfMaterials([inTheLibrary('Food'), inTheLibrary('Travel')])),
    ),
  );
  const { result, client } = open(useMaterials);
  client.setQueryData(['another list'], { pages: [{ content: [inTheLibrary('Work')] }] });
  expect(nameInTheLibrary(client, 'id-of-Travel')).toBeUndefined();

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(nameInTheLibrary(client, 'id-of-Travel')).toBe('Travel');
  expect(nameInTheLibrary(client, 'id-of-Work')).toBeUndefined();
});
