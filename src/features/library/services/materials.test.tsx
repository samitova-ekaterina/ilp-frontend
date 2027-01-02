import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import type { MeResponse } from '../../../shared/models/api';
import type { Role } from '../../../shared/models/role';
import { useCurrentRole } from '../../../shared/services/currentRole';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { newRequests, withRequests } from '../../../shared/testing/render';
import { requestsTo } from '../../../shared/testing/requests';
import {
  inTheLibrary,
  learner,
  LEVEL_COUNTS_PATH,
  MATERIALS_PATH,
  ME_PATH,
  pageOfMaterials,
  problem,
  server,
  signedInAs,
  teacher,
  teacherAndLearner,
} from '../../../shared/testing/server';
import { valuesOf } from './audience';
import { useMaterialLevelCounts } from './materialLevelCounts';
import { useMaterials } from './materials';
import { readTheMaterialsAgain } from './materialReadings';

const food = inTheLibrary('Food');
const travel = inTheLibrary('Travel');
const work = inTheLibrary('Work');

function open<T>(useReading: () => T, user: MeResponse = teacher, requests = newRequests()) {
  server.use(signedInAs(user));
  const wrapper = ({ children }: { children: React.ReactNode }) => withRequests(children, requests);
  return { ...renderHook(useReading, { wrapper }), requests };
}

const names = (materials: { name: string }[] | undefined) => materials?.map(({ name }) => name);

it.each<[string, MeResponse, Role | null, string]>([
  ['all the own ones for a teacher', teacher, null, ''],
  ['all the own ones for a learner', learner, null, ''],
  ['those for the students for both roles as a teacher', teacherAndLearner, 'teacher', 'students'],
  ['those for oneself for both roles as a learner', teacherAndLearner, 'learner', 'self'],
])('asks for %s, in the list and in the numbers of the levels', async (_, user, role, audience) => {
  useCurrentRole.setState({ role });
  const lists = requestsTo(MATERIALS_PATH);
  const counts = requestsTo(LEVEL_COUNTS_PATH);
  const { result } = open(() => [useMaterials(), useMaterialLevelCounts()] as const, user);

  await waitFor(() => expect(result.current.every(({ isSuccess }) => isSuccess)).toBe(true));

  const of = audience === '' ? '' : `&audience=${audience}`;
  expect(lists).toEqual([`?page=0&sort=level%2Casc${of}`]);
  expect(counts).toEqual([audience === '' ? '' : `?audience=${audience}`]);
});

it('asks for nothing before it is known who the user is', async () => {
  const whoAmI = anAnswerHeldBack();
  const lists = requestsTo(MATERIALS_PATH);
  const counts = requestsTo(LEVEL_COUNTS_PATH);
  const { result } = open(() => [useMaterials(), useMaterialLevelCounts()] as const);
  server.use(
    http.get(ME_PATH, async () => {
      await whoAmI.held();
      return HttpResponse.json(teacher);
    }),
  );
  await waitFor(() => expect(whoAmI.asked()).toBe(1));
  expect([...lists, ...counts]).toEqual([]);

  whoAmI.letItGo();

  await waitFor(() => expect(result.current[0].isSuccess).toBe(true));
});

it('reads the next page after the last one read, until the server has no more', async () => {
  const lists = requestsTo(MATERIALS_PATH);
  const pages = [[food], [travel], [work]];
  server.use(
    http.get(MATERIALS_PATH, ({ request }) => {
      const number = Number(new URL(request.url).searchParams.get('page'));
      return HttpResponse.json(pageOfMaterials(pages[number], number, 3));
    }),
  );
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  expect(names(result.current.data)).toEqual(['Food']);

  await act(() => result.current.fetchNextPage());
  await act(() => result.current.fetchNextPage());

  await waitFor(() => expect(names(result.current.data)).toEqual(['Food', 'Travel', 'Work']));
  expect(result.current.hasNextPage).toBe(false);
  expect(lists.map((query) => new URLSearchParams(query).get('page'))).toEqual(['0', '1', '2']);
});

it('gives a material once when another one has moved it to the next page meanwhile', async () => {
  const pages = [
    [food, travel],
    [{ ...travel, name: 'Travel again' }, work],
  ];
  server.use(
    http.get(MATERIALS_PATH, ({ request }) => {
      const number = Number(new URL(request.url).searchParams.get('page'));
      return HttpResponse.json(pageOfMaterials(pages[number], number, 2));
    }),
  );
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  await act(() => result.current.fetchNextPage());

  await waitFor(() => expect(names(result.current.data)).toEqual(['Food', 'Travel', 'Work']));
});

it('notes a status it does not know in the log', async () => {
  const log = silenceTheErrorLog();
  const scan = inTheLibrary('Scan', { status: 'text_not_extracted' });
  server.use(http.get(MATERIALS_PATH, () => HttpResponse.json(pageOfMaterials([food, scan]))));
  const { result } = open(() => useMaterials());

  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  expect(log).toHaveBeenCalledTimes(1);
});

it('reads both lists under the name of the materials, which an upload marks as out of date', async () => {
  const { result, requests } = open(
    () => [useMaterials(), useMaterialLevelCounts()] as const,
    teacherAndLearner,
  );
  await waitFor(() => expect(result.current.every(({ isSuccess }) => isSuccess)).toBe(true));

  const readings = requests
    .getQueryCache()
    .findAll({ queryKey: ['materials'] })
    .filter(({ state }) => state.data !== undefined);

  expect(readings.map(({ queryKey }) => queryKey)).toEqual([
    ['materials', 'list', 'asc', 'students'],
    ['materials', 'level-counts', 'students'],
  ]);
});

it('leaves a failure of the list to the page until something is read, and that of the numbers untold', async () => {
  const refused = () => HttpResponse.json(problem(500, 'internal'), { status: 500 });
  server.use(http.get(MATERIALS_PATH, refused), http.get(LEVEL_COUNTS_PATH, refused));
  const { result, requests } = open(() => [useMaterials(), useMaterialLevelCounts()] as const);

  await waitFor(() => expect(result.current.every(({ isError }) => isError)).toBe(true));

  const meta = (key: string) =>
    requests.getQueryCache().find({ queryKey: ['materials', key], exact: false })?.meta;
  expect(meta('list')).toEqual({ failureShownByThePage: 'untilRead' });
  expect(meta('level-counts')).toEqual({ failureShownByThePage: true });
});

it('does not put the page aside when the numbers are refused', async () => {
  const notFound = () => HttpResponse.json(problem(404, 'not-found'), { status: 404 });
  server.use(http.get(LEVEL_COUNTS_PATH, notFound));
  const { result } = open(() => useMaterialLevelCounts());

  await waitFor(() => expect(result.current.isError).toBe(true));
});

it('does not lose the next page when the materials have changed meanwhile, and reads all once more', async () => {
  const held = anAnswerHeldBack();
  const reads: string[] = [];
  let first = food;
  server.use(
    http.get(MATERIALS_PATH, async ({ request }) => {
      const number = Number(new URL(request.url).searchParams.get('page'));
      reads.push(String(number));
      if (number === 1) {
        await held.held();
      }
      return HttpResponse.json(pageOfMaterials([number === 0 ? first : travel], number, 2));
    }),
  );
  const { result, requests } = open(() => useMaterials());
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  act(() => result.current.showMore());
  await waitFor(() => expect(held.asked()).toBe(1));

  first = { ...food, name: 'Food, parsed' };
  const isRead = readTheMaterialsAgain(requests);
  held.letItGo();
  await act(() => isRead);

  await waitFor(() => expect(names(result.current.data)).toEqual(['Food, parsed', 'Travel']));
  expect(reads).toEqual(['0', '1', '0', '1']);
});

it.each<[string, (list: ReturnType<typeof useMaterials>) => unknown]>([
  ['of the page', (list) => list.refetch()],
  ['after a change', (list) => list.readAgain()],
])(
  'makes the reading %s anew when the next page has taken its place and failed',
  async (_, read) => {
    const held = anAnswerHeldBack();
    const reads: string[] = [];
    server.use(
      http.get(MATERIALS_PATH, async ({ request }) => {
        const number = new URL(request.url).searchParams.get('page')!;
        reads.push(number);
        if (number === '1') {
          return HttpResponse.json(problem(500, 'internal'), { status: 500 });
        }
        if (reads.length === 2) {
          await held.held();
        }
        const name = reads.length > 2 ? 'Food, parsed' : 'Food';
        return HttpResponse.json(pageOfMaterials([{ ...food, name }], 0, 2));
      }),
    );
    const { result } = open(() => useMaterials());
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    act(() => void read(result.current));
    await waitFor(() => expect(result.current.isRefetching).toBe(true));

    act(() => result.current.showMore());
    await waitFor(() => expect(names(result.current.data)).toEqual(['Food, parsed']));
    held.letItGo();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(reads).toEqual(['0', '0', '1', '0']);
  },
);

it.each(['the connection is lost', 'the tab is hidden'])(
  'reads also the first page anew when %s between two attempts to read the second one',
  async (reason) => {
    const reads: string[] = [];
    let first = food;
    let isBroken = false;
    server.use(
      http.get(MATERIALS_PATH, ({ request }) => {
        const number = Number(new URL(request.url).searchParams.get('page'));
        reads.push(String(number));
        return number === 1 && isBroken
          ? HttpResponse.json(problem(500, 'internal'), { status: 500 })
          : HttpResponse.json(pageOfMaterials([number === 0 ? first : travel], number, 2));
      }),
    );
    const again = new QueryClient({ defaultOptions: { queries: { retry: 2, retryDelay: 50 } } });
    const { result, unmount } = open(() => useMaterials(), teacher, again);
    await waitFor(() => expect(result.current.hasNextPage).toBe(true));
    act(() => result.current.showMore());
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    isBroken = true;
    reads.length = 0;
    act(() => void result.current.readAgain());
    await waitFor(() => expect(reads).toEqual(['0', '1']));
    const [goes, comes] =
      reason === 'the tab is hidden'
        ? [() => focusManager.setFocused(false), () => focusManager.setFocused(true)]
        : [() => onlineManager.setOnline(false), () => onlineManager.setOnline(true)];
    act(goes);
    await waitFor(() => expect(result.current.fetchStatus).toBe('paused'));

    first = { ...food, name: 'Food, parsed' };
    isBroken = false;
    act(comes);

    await waitFor(() => expect(names(result.current.data)).toEqual(['Food, parsed', 'Travel']));
    unmount();
    focusManager.setFocused(undefined);
  },
);

it('stops when the materials are forgotten in the middle of a reading', async () => {
  const held = anAnswerHeldBack();
  let reads = 0;
  server.use(
    http.get(MATERIALS_PATH, async () => {
      reads += 1;
      if (reads > 1) {
        await held.held();
      }
      return HttpResponse.json(pageOfMaterials([food]));
    }),
  );
  const { result, requests } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  const isRead = result.current.readAgain();
  await waitFor(() => expect(held.asked()).toBe(1));

  requests.clear();

  await expect(isRead).resolves.toBe(false);
  held.letItGo();
});

it('reads again a list that has never come', async () => {
  const refused = () => HttpResponse.json(problem(500, 'internal'), { status: 500 });
  server.use(http.get(MATERIALS_PATH, refused, { once: true }));
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isError).toBe(true));
  const lists = requestsTo(MATERIALS_PATH);

  expect(await act(() => result.current.readAgain())).toBe(true);

  expect(lists).toHaveLength(1);
});

it('waits for the connection also after an earlier failure, and only then tells how it has ended', async () => {
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  const refused = () => HttpResponse.json(problem(500, 'internal'), { status: 500 });
  server.use(http.get(MATERIALS_PATH, refused, { once: true }));
  expect(await act(() => result.current.readAgain())).toBe(false);
  act(() => onlineManager.setOnline(false));
  const isRead = result.current.readAgain();
  await waitFor(() => expect(result.current.fetchStatus).toBe('paused'));

  act(() => onlineManager.setOnline(true));

  await expect(act(() => isRead)).resolves.toBe(true);
});

it('does not count against the list on the screen that the one left before has failed', async () => {
  const held = anAnswerHeldBack();
  let reads = 0;
  server.use(
    http.get(MATERIALS_PATH, async ({ request }) => {
      reads += 1;
      if (new URL(request.url).searchParams.get('sort') === 'level,desc' || reads === 1) {
        return HttpResponse.json(pageOfMaterials([food]));
      }
      await held.held();
      return HttpResponse.json(problem(500, 'internal'), { status: 500 });
    }),
  );
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  const isRead = result.current.readAgain();
  await waitFor(() => expect(held.asked()).toBe(1));

  act(() => result.current.turnTheOrder());
  await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
  held.letItGo();

  await expect(act(() => isRead)).resolves.toBe(true);
});

it('reads a list once more when it opens on an earlier reading that is older than a change', async () => {
  const held = anAnswerHeldBack();
  let reads = 0;
  server.use(
    http.get(MATERIALS_PATH, async () => {
      reads += 1;
      if (reads === 1) {
        await held.held();
      }
      return HttpResponse.json(pageOfMaterials([reads === 1 ? food : travel]));
    }),
  );
  const first = open(() => useMaterials());
  await waitFor(() => expect(held.asked()).toBe(1));
  first.unmount();
  await readTheMaterialsAgain(first.requests);
  const { result } = open(() => useMaterials(), teacher, first.requests);

  held.letItGo();

  await waitFor(() => expect(names(result.current.data)).toEqual(['Travel']));
  expect(reads).toBe(2);
});

it('reads the list of a role once more when it comes back to a reading older than a change', async () => {
  useCurrentRole.setState({ role: 'teacher' });
  const held = anAnswerHeldBack();
  let reads = 0;
  server.use(
    http.get(MATERIALS_PATH, async ({ request }) => {
      if (new URL(request.url).searchParams.get('audience') === 'self') {
        return HttpResponse.json(pageOfMaterials([work]));
      }
      reads += 1;
      if (reads === 1) {
        await held.held();
        return HttpResponse.json(pageOfMaterials([food]));
      }
      return HttpResponse.json(pageOfMaterials([travel]));
    }),
  );
  const { result } = open(() => useMaterials(), teacherAndLearner);
  await waitFor(() => expect(held.asked()).toBe(1));
  act(() => useCurrentRole.setState({ role: 'learner' }));
  await waitFor(() => expect(names(result.current.data)).toEqual(['Work']));
  await act(() => result.current.readAgain());

  act(() => useCurrentRole.setState({ role: 'teacher' }));
  held.letItGo();

  await waitFor(() => expect(names(result.current.data)).toEqual(['Travel']));
});

it('reads the numbers of a role once more when they come back to a reading older than a change', async () => {
  useCurrentRole.setState({ role: 'teacher' });
  const held = anAnswerHeldBack();
  let reads = 0;
  server.use(
    http.get(LEVEL_COUNTS_PATH, async ({ request }) => {
      if (new URL(request.url).searchParams.get('audience') === 'self') {
        return HttpResponse.json([]);
      }
      reads += 1;
      if (reads === 1) {
        await held.held();
        return HttpResponse.json([{ level: 'A1', count: 1 }]);
      }
      return HttpResponse.json([{ level: 'A1', count: 2 }]);
    }),
  );
  const { result, requests } = open(() => useMaterialLevelCounts(), teacherAndLearner);
  await waitFor(() => expect(held.asked()).toBe(1));
  act(() => useCurrentRole.setState({ role: 'learner' }));
  await waitFor(() => expect(result.current.data).toEqual([]));
  await act(() => readTheMaterialsAgain(requests));

  act(() => useCurrentRole.setState({ role: 'teacher' }));
  held.letItGo();

  await waitFor(() => expect(result.current.data).toEqual([{ level: 'A1', count: 2 }]));
});

it('tells at once of the next page asked for after a new reading has stopped without a connection', async () => {
  server.use(http.get(MATERIALS_PATH, () => HttpResponse.json(pageOfMaterials([food], 0, 2))));
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.hasNextPage).toBe(true));
  act(() => onlineManager.setOnline(false));
  act(() => void result.current.readAgain());
  await waitFor(() => expect(result.current.fetchStatus).toBe('paused'));
  expect(result.current.isMoreOnItsWay).toBe(false);

  act(() => result.current.showMore());

  await waitFor(() => expect(result.current.isMoreOnItsWay).toBe(true));
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(result.current.isMoreOnItsWay).toBe(false));
});

it('reads the list again once when nothing is on its way', async () => {
  const lists = requestsTo(MATERIALS_PATH);
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(lists).toHaveLength(1);

  await act(() => result.current.readAgain());

  expect(lists).toHaveLength(2);
});

it('tells whether the list could be read again', async () => {
  const { result } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(await act(() => result.current.readAgain())).toBe(true);

  const refused = () => HttpResponse.json(problem(500, 'internal'), { status: 500 });
  server.use(http.get(MATERIALS_PATH, refused));

  expect(await act(() => result.current.readAgain())).toBe(false);
});

it('tells that nothing is read after the materials of the user have been forgotten', async () => {
  const { result, requests } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));

  requests.clear();

  expect(await result.current.readAgain()).toBe(false);
});

it('listens to the returns of the user only while it is on the page', async () => {
  const { result, unmount } = open(() => useMaterials());
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  expect(focusManager.hasListeners()).toBe(true);
  const lists = requestsTo(MATERIALS_PATH);

  // Going away is no return.
  act(() => focusManager.setFocused(false));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(lists).toEqual([]);

  unmount();
  focusManager.setFocused(undefined);

  expect(focusManager.hasListeners()).toBe(false);
  expect(onlineManager.hasListeners()).toBe(false);
});

it('names no audience to the server while it is not known', () => {
  expect(valuesOf(null)).toEqual({});
});
