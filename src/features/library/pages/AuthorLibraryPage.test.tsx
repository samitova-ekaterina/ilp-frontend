import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MaterialSummaryResponse, MeResponse } from '../../../shared/models/api';
import { useCurrentRole } from '../../../shared/services/currentRole';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { silenceTheErrorLog } from '../../../shared/testing/log';
import { openPageAt } from '../../../shared/testing/pageAt';
import { setWideScreen } from '../../../shared/testing/screenWidth';
import {
  countedByLevel,
  inTheLibrary,
  LEVEL_COUNTS_PATH,
  MATERIALS_PATH,
  material,
  pageOfMaterials,
  problem,
  server,
  teacher,
  teacherAndLearner,
} from '../../../shared/testing/server';
import AuthorLibraryPage from './AuthorLibraryPage';

const food = inTheLibrary('Food', { level: 'A1', pendingFlagCount: 2 });
const clothes = inTheLibrary('Clothes', { status: 'processing', state: 'parsing' });
const past = inTheLibrary('Past Simple');
const weather = inTheLibrary('Weather', { level: 'B1', status: 'processing', state: 'queued' });
const travel = inTheLibrary('Travel', {
  level: 'B1',
  status: 'not_parsed',
  outcome: 'timed_out',
});
const LIBRARY = [food, clothes, past, weather, travel];

beforeEach(() => setWideScreen(false));
afterEach(() => onlineManager.setOnline(true));

function openTheLibrary(user: MeResponse = teacher) {
  openPageAt('/library', AuthorLibraryPage, user, '/library/upload');
  return userEvent.setup();
}

// The materials of the server in pages of the given size; a test changes them while the page is open.
function theServerHas(materials: MaterialSummaryResponse[], size = 20) {
  const held = { materials };
  server.use(
    http.get(MATERIALS_PATH, ({ request }) => {
      const number = Number(new URL(request.url).searchParams.get('page'));
      const content = held.materials.slice(number * size, (number + 1) * size);
      const pages = Math.ceil(held.materials.length / size);
      return HttpResponse.json(pageOfMaterials(content, number, pages));
    }),
    http.get(LEVEL_COUNTS_PATH, () => HttpResponse.json(countedByLevel(held.materials))),
  );
  return held;
}

const row = async (name: string) => (await screen.findByText(name)).closest('li')!;
const level = (name: string) => screen.findByRole('button', { name });
const button = (name: string) => screen.getByRole('button', { name });
const inTheOrder = () => screen.getAllByRole('listitem').map((item) => item.textContent);

function comeBackToTheTab() {
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
}

it('shows the materials under their levels, each with the number of its materials', async () => {
  theServerHas(LIBRARY);
  openTheLibrary();

  expect(await level('A1, 1 material')).toBeVisible();
  expect(button('A2, 2 materials')).toBeVisible();
  const b1 = screen.getByRole('region', { name: 'B1, 2 materials' });
  expect(within(b1).getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Upload material' })).toHaveAttribute(
    'href',
    '/library/upload',
  );
});

describe('the row of a material', () => {
  it('has a sign and the number of the places to check, without a press', async () => {
    theServerHas(LIBRARY);
    openTheLibrary();

    const places = within(await row('Food')).getByRole('img', { name: '2 places to check' });

    expect(places).toHaveTextContent(/^2$/);
    expect(within(await row('Food')).queryByRole('button')).toBeNull();
  });

  it('has only the bar while the material is parsed', async () => {
    theServerHas(LIBRARY);
    openTheLibrary();

    const parsed = within(await row('Clothes'));

    expect(parsed.getByRole('progressbar', { name: 'Parsing' })).toBeVisible();
    expect(parsed.queryByRole('img')).toBeNull();
    expect(parsed.queryByRole('button')).toBeNull();
  });

  it.each([
    ['Parsed', past],
    [
      'No exercises found. Check that the tasks are numbered, or upload another file.',
      { ...past, exerciseCount: 0 },
    ],
  ])('has the mark "%s", without a press', async (mark, material) => {
    theServerHas([material]);
    openTheLibrary();

    const parsed = within(await row('Past Simple'));

    expect(parsed.getByRole('img', { name: mark })).toBeVisible();
    expect(parsed.queryByRole('button')).toBeNull();
  });

  it.each([
    ['Weather', 'In queue', weather],
    ['Travel', 'Not parsed. Parsing took too long.', travel],
    ['Travel', 'Not parsed. Parsing failed.', { ...travel, outcome: 'failed' }],
  ])('of %s opens at a press a cloud with the words "%s"', async (name, words, material) => {
    theServerHas([material]);
    const user = openTheLibrary();
    const whole = await screen.findByRole('button', { name: `${name}, ${words}` });
    expect(whole).toHaveAttribute('aria-expanded', 'false');

    // On a phone the row has only the mark: the reason is in the cloud.
    expect(within(whole).queryByText(/^Parsing/)).toBeNull();

    await user.click(whole);
    expect(screen.getByText(words)).toBeVisible();
    expect(whole).toHaveAttribute('aria-expanded', 'true');

    await user.keyboard('{Escape}');
    expect(screen.getByText(words)).not.toBeVisible();
  });

  it('has only its name when the page does not know the status', async () => {
    silenceTheErrorLog();
    theServerHas([inTheLibrary('Scan', { status: 'text_not_extracted' })]);
    openTheLibrary();

    expect(await row('Scan')).toHaveTextContent(/^Scan$/);
    expect(within(await row('Scan')).queryByRole('img')).toBeNull();
  });
});

it('keeps the materials without a level last and without a heading', async () => {
  theServerHas([food, inTheLibrary('Draft', { level: null })]);
  openTheLibrary();

  const draft = await row('Draft');

  expect(inTheOrder()).toEqual(['Food2', 'Draft']);
  expect(screen.getAllByRole('region')).toHaveLength(1);
  expect(screen.getByRole('region')).not.toContainElement(draft);
});

it('on a computer shows one list with the level and the reason in the row, and no headings', async () => {
  setWideScreen(true);
  theServerHas([food, travel, inTheLibrary('Draft', { level: null })]);
  openTheLibrary();

  const list = await screen.findByRole('list', { name: 'Library' });

  expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  expect(await row('Food')).toHaveTextContent('FoodA12');
  expect(await row('Draft')).toHaveTextContent(/^Draft$/);
  expect(within(await row('Travel')).getByText('Parsing took too long.')).toBeVisible();
  expect(button('Travel, B1, Not parsed. Parsing took too long.')).toBeVisible();
  expect(screen.queryByRole('heading', { level: 2 })).toBeNull();
});

it('keeps a level folded through a computer width, the next page and a new reading', async () => {
  const held = theServerHas(LIBRARY, 4);
  const user = openTheLibrary();
  await user.click(await level('A2, 2 materials'));
  expect(screen.getByText('Past Simple')).not.toBeVisible();

  act(() => setWideScreen(true));
  expect(screen.getByText('Past Simple')).toBeVisible();
  act(() => setWideScreen(false));
  expect(screen.getByText('Past Simple')).not.toBeVisible();

  await user.click(button('Show more'));
  expect(await screen.findByText('Travel')).toBeVisible();
  expect(screen.getByText('Past Simple')).not.toBeVisible();

  held.materials = [];
  comeBackToTheTab();
  expect(await screen.findByText('No materials yet')).toBeVisible();
  held.materials = LIBRARY;
  comeBackToTheTab();
  expect(await screen.findByText('Past Simple')).not.toBeVisible();
});

describe('an empty library', () => {
  it('says so and offers to upload a material', async () => {
    openTheLibrary();

    expect(await screen.findByText('No materials yet')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Upload material' })).toBeVisible();
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the order by level', () => {
  // The list of the server in the order asked for, in pages of the given size.
  function theServerSorts(materials: MaterialSummaryResponse[], size = 20) {
    theServerHas(materials);
    const queries: string[] = [];
    server.use(
      http.get(MATERIALS_PATH, ({ request }) => {
        const query = new URL(request.url).searchParams;
        const number = Number(query.get('page'));
        queries.push(`${query.get('sort')} ${number}`);
        const all = query.get('sort') === 'level,desc' ? materials.toReversed() : materials;
        const pages = Math.ceil(all.length / size);
        return HttpResponse.json(
          pageOfMaterials(all.slice(number * size, (number + 1) * size), number, pages),
        );
      }),
    );
    return queries;
  }

  it('turns at a press and back at another one, and a folded level stays folded', async () => {
    theServerSorts([food, past]);
    const user = openTheLibrary();
    await user.click(await level('A2, 1 material'));
    const headings = () =>
      screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent.slice(0, 2));
    expect(headings()).toEqual(['A1', 'A2']);

    await user.click(button('Sort by level'));
    await waitFor(() => expect(headings()).toEqual(['A2', 'A1']));
    expect(button('Sort by level')).toHaveFocus();
    expect(screen.getByText('Past Simple')).not.toBeVisible();

    await user.click(button('Sort by level'));
    await waitFor(() => expect(headings()).toEqual(['A1', 'A2']));
    expect(screen.getByText('Past Simple')).not.toBeVisible();
  });

  it('begins again from the first page', async () => {
    const queries = theServerSorts([food, past, travel], 1);
    const user = openTheLibrary();
    await screen.findByText('Food');
    await user.click(button('Show more'));
    await screen.findByText('Past Simple');

    await user.click(button('Sort by level'));

    await screen.findByText('Travel');
    expect(screen.queryByText('Food')).toBeNull();
    expect(button('Show more')).not.toHaveAttribute('aria-disabled');
    expect(queries).toEqual(['level,asc 0', 'level,asc 1', 'level,desc 0']);
  });

  it('keeps the rows till the others come, and takes only the answer of the last press', async () => {
    theServerHas([food, past]);
    const reversed = anAnswerHeldBack();
    server.use(
      http.get(MATERIALS_PATH, async ({ request }) => {
        if (new URL(request.url).searchParams.get('sort') === 'level,desc') {
          await reversed.held();
          return HttpResponse.json(pageOfMaterials([past], 0, 2));
        }
        return HttpResponse.json(pageOfMaterials([food], 0, 2));
      }),
    );
    const user = openTheLibrary();
    await screen.findByText('Food');

    await user.click(button('Sort by level'));
    expect(screen.getByText('Food')).toBeVisible();
    expect(button('Loading…')).toHaveAttribute('aria-disabled', 'true');
    await user.click(button('Sort by level'));
    expect(button('Show more')).not.toHaveAttribute('aria-disabled');
    reversed.letItGo();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(screen.getByText('Food')).toBeVisible();
    expect(screen.queryByText('Past Simple')).toBeNull();
  });

  it('stays as it was when the other one does not come, tells of it and can be asked for again', async () => {
    silenceTheErrorLog();
    theServerSorts([food, past]);
    const user = openTheLibrary();
    await screen.findByText('Food');
    server.use(
      http.get(MATERIALS_PATH, () => HttpResponse.json(problem(500, 'internal'), { status: 500 }), {
        once: true,
      }),
    );

    await user.click(button('Sort by level'));
    await waitFor(() => expect(useToasts.getState().toasts).toHaveLength(1));
    expect(screen.getByText('Food')).toBeVisible();
    expect(inTheOrder()).toEqual(['Food2', 'Past Simple']);
    expect(button('Sort by level')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();

    await user.click(button('Sort by level'));
    await waitFor(() => expect(inTheOrder()).toEqual(['Past Simple', 'Food2']));
  });

  it('is not spoken of when the user has turned it back before it failed', async () => {
    silenceTheErrorLog();
    theServerSorts([food, past]);
    const user = openTheLibrary();
    await screen.findByText('Food');
    const other = anAnswerHeldBack();
    server.use(
      http.get(
        MATERIALS_PATH,
        async () => {
          await other.held();
          return HttpResponse.json(problem(500, 'internal'), { status: 500 });
        },
        { once: true },
      ),
    );
    await user.click(button('Sort by level'));
    await waitFor(() => expect(other.asked()).toBe(1));

    await user.click(button('Sort by level'));
    other.letItGo();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(inTheOrder()).toEqual(['Food2', 'Past Simple']);
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('is not spoken of when the role has changed before it failed', async () => {
    silenceTheErrorLog();
    useCurrentRole.setState({ role: 'teacher' });
    const other = anAnswerHeldBack();
    const ofTheLearner: (string | null)[] = [];
    server.use(
      http.get(MATERIALS_PATH, async ({ request }) => {
        const query = new URL(request.url).searchParams;
        if (query.get('audience') === 'self') {
          ofTheLearner.push(query.get('sort'));
          return HttpResponse.json(pageOfMaterials([past]));
        }
        if (query.get('sort') === 'level,desc') {
          await other.held();
          return HttpResponse.json(problem(500, 'internal'), { status: 500 });
        }
        return HttpResponse.json(pageOfMaterials([food]));
      }),
    );
    const user = openTheLibrary(teacherAndLearner);
    await screen.findByText('Food');
    await user.click(button('Sort by level'));
    await waitFor(() => expect(other.asked()).toBe(1));

    act(() => useCurrentRole.setState({ role: 'learner' }));
    await screen.findByText('Past Simple');
    other.letItGo();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(useToasts.getState().toasts).toEqual([]);
    expect(ofTheLearner).toEqual(['level,desc']);
  });

  it('is not spoken of when the page is left before it failed', async () => {
    silenceTheErrorLog();
    theServerSorts([food, past]);
    const user = openTheLibrary();
    await screen.findByText('Food');
    const other = anAnswerHeldBack();
    server.use(
      http.get(MATERIALS_PATH, async () => {
        await other.held();
        return HttpResponse.json(problem(500, 'internal'), { status: 500 });
      }),
    );
    await user.click(button('Sort by level'));
    await waitFor(() => expect(other.asked()).toBe(1));

    await user.click(screen.getByRole('link', { name: 'Upload material' }));
    other.letItGo();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(screen.getByRole('heading', { name: 'The page behind Back' })).toBeVisible();
    expect(useToasts.getState().toasts).toEqual([]);
  });

  it('read before stays when it cannot be read anew', async () => {
    silenceTheErrorLog();
    theServerSorts([food, past]);
    const user = openTheLibrary();
    await screen.findByText('Food');
    await user.click(button('Sort by level'));
    await waitFor(() => expect(inTheOrder()).toEqual(['Past Simple', 'Food2']));
    server.use(
      http.get(MATERIALS_PATH, () => HttpResponse.json(problem(500, 'internal'), { status: 500 })),
    );

    await user.click(button('Sort by level'));
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(inTheOrder()).toEqual(['Food2', 'Past Simple']);
  });
});

describe('the materials in the queue and parsed now', () => {
  it('change their rows as they go on, without a press', async () => {
    const held = theServerHas([weather]);
    let now: Partial<MaterialSummaryResponse> = { status: 'processing', state: 'parsing' };
    server.use(
      http.get(`${MATERIALS_PATH}/:id`, () => {
        held.materials = [{ ...weather, state: null, ...now }];
        return HttpResponse.json({ ...material, ...weather, state: null, ...now });
      }),
    );
    openTheLibrary();
    expect(await level('Weather, In queue')).toBeVisible();

    expect(await screen.findByRole('progressbar', { name: 'Parsing' })).toBeVisible();

    now = { status: 'parsed', level: 'B2', pendingFlagCount: 4 };
    expect(await screen.findByRole('img', { name: '4 places to check' })).toBeVisible();
    // The numbers of the levels are read again together with the list.
    expect(await level('B2, 1 material')).toBeVisible();
  });

  it('do not take away the next page the user has asked for', async () => {
    theServerHas([weather, past], 1);
    const next = anAnswerHeldBack();
    let isReady = false;
    const ready = { ...weather, status: 'parsed', state: null, pendingFlagCount: 4 };
    server.use(
      http.get(MATERIALS_PATH, async ({ request }) => {
        if (new URL(request.url).searchParams.get('page') === '1') {
          await next.held();
          return HttpResponse.json(pageOfMaterials([past], 1, 2));
        }
        return HttpResponse.json(pageOfMaterials([isReady ? ready : weather], 0, 2));
      }),
      http.get(`${MATERIALS_PATH}/:id`, () => {
        isReady = true;
        return HttpResponse.json({ ...material, ...ready });
      }),
    );
    const user = openTheLibrary();
    await level('Weather, In queue');
    await user.click(button('Show more'));
    await waitFor(() => expect(isReady).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(button('Loading…')).toHaveAttribute('aria-disabled', 'true');

    next.letItGo();

    expect(await screen.findByText('Past Simple')).toBeVisible();
    expect(await screen.findByRole('img', { name: '4 places to check' })).toBeVisible();
    expect(screen.getByText('Past Simple')).toBeVisible();
  });
});

describe('the next page', () => {
  it('comes at a press, which cannot be repeated while it is on its way', async () => {
    theServerHas([food, past]);
    const next = anAnswerHeldBack();
    server.use(
      http.get(MATERIALS_PATH, async ({ request }) => {
        if (new URL(request.url).searchParams.get('page') === '1') {
          await next.held();
          return HttpResponse.json(pageOfMaterials([past], 1, 2));
        }
        return HttpResponse.json(pageOfMaterials([food], 0, 2));
      }),
    );
    const user = openTheLibrary();
    expect(await level('A1, 1 material')).toBeVisible();

    await user.click(button('Show more'));
    expect(button('Loading…')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Loading…')).toHaveFocus();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    await user.click(button('Loading…'));
    next.letItGo();

    expect(await screen.findByText('Past Simple')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(next.asked()).toBe(1);
    // The button has gone with the last page: the user goes on from the heading.
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('leaves what has come when it fails, and can be asked for again', async () => {
    silenceTheErrorLog();
    theServerHas([food, past], 1);
    const user = openTheLibrary();
    await screen.findByText('Food');
    const refuse = http.get(
      MATERIALS_PATH,
      () => HttpResponse.json(problem(500, 'internal'), { status: 500 }),
      { once: true },
    );
    server.use(refuse);

    await user.click(button('Show more'));
    await waitFor(() => expect(button('Show more')).not.toHaveAttribute('aria-disabled'));
    expect(screen.getByText('Food')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();

    await user.click(button('Show more'));
    expect(await screen.findByText('Past Simple')).toBeVisible();
  });

  it('pressed in the middle of a new reading comes, and the reading is made again after it', async () => {
    const held = theServerHas([food, past], 1);
    const user = openTheLibrary();
    await screen.findByText('Food');
    const reading = anAnswerHeldBack();
    server.use(
      http.get(
        MATERIALS_PATH,
        async () => {
          await reading.held();
          return HttpResponse.json(pageOfMaterials([food], 0, 2));
        },
        { once: true },
      ),
    );
    held.materials = [{ ...food, pendingFlagCount: 7 }, past];
    comeBackToTheTab();
    await waitFor(() => expect(reading.asked()).toBe(1));

    await user.click(button('Show more'));
    expect(await screen.findByText('Past Simple')).toBeVisible();
    reading.letItGo();

    expect(await screen.findByRole('img', { name: '7 places to check' })).toBeVisible();
    expect(screen.getByText('Past Simple')).toBeVisible();
  });
});

describe('a list that has not come', () => {
  it.each([
    [
      'the server failed',
      () => HttpResponse.json(problem(500, 'internal'), { status: 500 }),
      'It did not work. Try again in a minute.',
    ],
    [
      'there was no answer',
      () => HttpResponse.error(),
      'No connection. Check your internet connection.',
    ],
  ])('is told in its place when %s, and can be asked for again', async (_, answer, reason) => {
    silenceTheErrorLog();
    theServerHas(LIBRARY);
    server.use(http.get(MATERIALS_PATH, answer, { once: true }));
    const user = openTheLibrary();
    expect(await screen.findByRole('alert')).toHaveTextContent(reason);
    expect(screen.getByRole('heading', { level: 1, name: 'Library' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Upload material' })).toBeVisible();

    await user.click(button('Try again'));

    expect(await screen.findByText('Food')).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  });

  it('comes by itself with the connection back', async () => {
    theServerHas(LIBRARY);
    onlineManager.setOnline(false);
    openTheLibrary();
    expect(await screen.findByRole('status')).toBeVisible();
    expect(screen.queryByText('Food')).toBeNull();

    act(() => onlineManager.setOnline(true));

    expect(await screen.findByText('Food')).toBeVisible();
  });

  it('leaves the rows read before on the screen when a new reading fails', async () => {
    silenceTheErrorLog();
    theServerHas(LIBRARY);
    openTheLibrary();
    await screen.findByText('Food');
    let refused = 0;
    server.use(
      http.get(MATERIALS_PATH, () => {
        refused += 1;
        return HttpResponse.json(problem(500, 'internal'), { status: 500 });
      }),
    );

    comeBackToTheTab();
    await waitFor(() => expect(refused).toBe(1));

    expect(screen.getByText('Food')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

it('waits for the list and not for the numbers, which come to the headings later', async () => {
  theServerHas([food]);
  const numbers = anAnswerHeldBack();
  server.use(
    http.get(LEVEL_COUNTS_PATH, async () => {
      await numbers.held();
      return HttpResponse.json(countedByLevel([food]));
    }),
  );
  openTheLibrary();
  expect(screen.queryByText('No materials yet')).toBeNull();
  expect(await level('A1')).toBeVisible();

  numbers.letItGo();

  expect(await level('A1, 1 material')).toBeVisible();
});

it('leaves the headings without numbers when they are refused', async () => {
  silenceTheErrorLog();
  theServerHas([food]);
  server.use(http.get(LEVEL_COUNTS_PATH, () => new HttpResponse(null, { status: 404 })));
  openTheLibrary();

  expect(await level('A1')).toBeVisible();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('shows the materials of the role there is now when the answer for the other one comes later', async () => {
  useCurrentRole.setState({ role: 'teacher' });
  const forStudents = anAnswerHeldBack();
  server.use(
    http.get(MATERIALS_PATH, async ({ request }) => {
      if (new URL(request.url).searchParams.get('audience') === 'self') {
        return HttpResponse.json(pageOfMaterials([past]));
      }
      await forStudents.held();
      return HttpResponse.json(pageOfMaterials([food]));
    }),
  );
  openTheLibrary(teacherAndLearner);
  await waitFor(() => expect(forStudents.asked()).toBe(1));

  act(() => useCurrentRole.setState({ role: 'learner' }));
  expect(await screen.findByText('Past Simple')).toBeVisible();
  forStudents.letItGo();
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByText('Food')).toBeNull();

  act(() => useCurrentRole.setState({ role: 'teacher' }));
  expect(screen.getByText('Food')).toBeVisible();
  expect(screen.queryByText('Past Simple')).toBeNull();
});

it('does not keep the rows of the other role while those of the role there is now are on their way', async () => {
  useCurrentRole.setState({ role: 'teacher' });
  const own = anAnswerHeldBack();
  server.use(
    http.get(MATERIALS_PATH, async ({ request }) => {
      if (new URL(request.url).searchParams.get('audience') === 'self') {
        await own.held();
        return HttpResponse.json(pageOfMaterials([past]));
      }
      return HttpResponse.json(pageOfMaterials([food]));
    }),
  );
  openTheLibrary(teacherAndLearner);
  expect(await screen.findByText('Food')).toBeVisible();

  act(() => useCurrentRole.setState({ role: 'learner' }));
  expect(screen.queryByText('Food')).toBeNull();
  expect(screen.getByRole('status')).toBeVisible();
  own.letItGo();

  expect(await screen.findByText('Past Simple')).toBeVisible();
});

it.each([
  [1, 'A1, 1 материал'],
  [2, 'A1, 2 материала'],
  [5, 'A1, 5 материалов'],
  [21, 'A1, 21 материал'],
])('names %i materials in Russian', async (count, name) => {
  await i18n.changeLanguage('ru');
  server.use(
    http.get(MATERIALS_PATH, () =>
      HttpResponse.json(pageOfMaterials([{ ...food, pendingFlagCount: count }])),
    ),
    http.get(LEVEL_COUNTS_PATH, () => HttpResponse.json([{ level: 'A1', count }])),
  );
  openTheLibrary();

  expect(await level(name)).toBeVisible();
  expect(screen.getByRole('img', { name: `Мест для проверки: ${count}` })).toBeVisible();
});
