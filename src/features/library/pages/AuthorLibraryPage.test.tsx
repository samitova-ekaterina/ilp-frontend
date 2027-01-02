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

  it('leads to the report, and from its places to the first one to check', async () => {
    theServerHas([food]);
    openTheLibrary();

    const links = within(await row('Food')).getAllByRole('link');

    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/library/materials/id-of-Food/report',
      '/library/materials/id-of-Food/flagged',
    ]);
    expect(links[1]).toHaveAccessibleName('Food, 2 places to check');
  });

  it.each([
    ['with nothing to check', past],
    ['without exercises', { ...past, exerciseCount: 0 }],
    ['approved', { ...past, approvedExerciseCount: 4 }],
  ])('of a parsed material %s has one link, to its report', async (_, material) => {
    theServerHas([material]);
    openTheLibrary();

    const link = within(await row('Past Simple')).getByRole('link');

    expect(link).toHaveAttribute('href', '/library/materials/id-of-Past%20Simple/report');
  });

  it.each([clothes, weather, travel])(
    'of $name, which is not parsed, leads nowhere',
    async (its) => {
      theServerHas([its]);
      openTheLibrary();

      expect(within(await row(its.name)).queryByRole('link')).toBeNull();
    },
  );

  it.each([
    ['en', 1, 'Approved: 1 exercise'],
    ['en', 5, 'Approved: 5 exercises'],
    ['ru', 1, 'Утверждено: 1 упражнение'],
    ['ru', 2, 'Утверждено: 2 упражнения'],
    ['ru', 5, 'Утверждено: 5 упражнений'],
    ['ru', 21, 'Утверждено: 21 упражнение'],
  ])('in %s says of %i approved exercises "%s"', async (language, count, words) => {
    await i18n.changeLanguage(language);
    theServerHas([{ ...past, approvedExerciseCount: count }]);
    openTheLibrary({ ...teacher, interfaceLanguage: language });

    const mark = within(await row('Past Simple')).getByRole('img', { name: words });

    expect(mark).toHaveTextContent(String(count));
  });

  it('of an approved material with places to check again has both signs', async () => {
    theServerHas([{ ...food, approvedExerciseCount: 3 }]);
    openTheLibrary();

    const signs = within(await row('Food')).getAllByRole('img');

    expect(signs.map((sign) => sign.getAttribute('aria-label'))).toEqual([
      'Approved: 3 exercises',
      '2 places to check',
    ]);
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
      'No exercises found. Each exercise needs a bold title with a number, such as Exercise 1.',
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

// The readings of the list in the order they have come, as "asc 0", each with the answer the test gives it.
type Reading = {
  name: string;
  give: (materials: MaterialSummaryResponse[], pages?: number) => void;
  fail: () => void;
};

const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 60)));

describe('readings of the list that meet', () => {
  // What no test has answered is answered at its end: the setup waits for every request a test has left.
  let answerTheRest = () => {};
  afterEach(() => answerTheRest());

  // Every reading waits until the test answers it, so their order is chosen here.
  function theServerWaits() {
    silenceTheErrorLog();
    const readings: Reading[] = [];
    const given: (() => void)[] = [];
    let isOver = false;
    answerTheRest = () => {
      isOver = true;
      given.forEach((give) => give());
    };
    server.use(
      http.get(LEVEL_COUNTS_PATH, () => HttpResponse.json([])),
      http.get(
        MATERIALS_PATH,
        ({ request }) =>
          new Promise<Response>((resolve) => {
            const query = new URL(request.url).searchParams;
            const number = Number(query.get('page'));
            const role = query.get('audience') === 'self' ? 'learner ' : '';
            const nothing = () => resolve(HttpResponse.json(pageOfMaterials([])));
            given.push(nothing);
            if (isOver) {
              nothing();
            }
            readings.push({
              name: `${role}${query.get('sort')!.replace('level,', '')} ${number}`,
              give: (materials, pages = 1) =>
                resolve(HttpResponse.json(pageOfMaterials(materials, number, pages))),
              fail: () => resolve(HttpResponse.json(problem(500, 'internal'), { status: 500 })),
            });
          }),
      ),
    );
    const next = async (name: string) => {
      await waitFor(() => expect(readings.map((one) => one.name)).toContain(name));
      const [found] = readings.splice(
        readings.findIndex((one) => one.name === name),
        1,
      );
      return found;
    };
    return { next, waiting: () => readings.map((one) => one.name) };
  }

  const told = () => useToasts.getState().toasts.length;
  const sort = () => button('Sort by level');

  it('the next page of the other order is not lost when that of the first one ends', async () => {
    const { next, waiting } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food], 2);
    await screen.findByText('Food');
    comeBackToTheTab();
    const again = await next('asc 0');
    await user.click(button('Show more'));
    const moreOfTheFirst = await next('asc 1');
    await user.click(sort());
    (await next('desc 0')).give([travel], 2);
    await screen.findByText('Travel');
    await user.click(button('Show more'));
    const moreOfTheOther = await next('desc 1');

    moreOfTheFirst.give([past], 2);
    again.give([food], 2);
    await settled();
    moreOfTheOther.give([weather], 2);

    expect(await screen.findByText('Weather')).toBeVisible();
    await settled();
    expect(screen.getByText('Travel')).toBeVisible();
    expect(waiting().filter((name) => name.startsWith('asc'))).toEqual([]);
  });

  it('the next page of the role there is now is not lost when that of the other role ends', async () => {
    useCurrentRole.setState({ role: 'teacher' });
    const { next } = theServerWaits();
    const user = openTheLibrary(teacherAndLearner);
    (await next('asc 0')).give([food], 2);
    await screen.findByText('Food');
    comeBackToTheTab();
    await next('asc 0');
    await user.click(button('Show more'));
    const more = await next('asc 1');
    act(() => useCurrentRole.setState({ role: 'learner' }));
    (await next('learner asc 0')).give([travel], 2);
    await screen.findByText('Travel');
    await user.click(button('Show more'));
    const own = await next('learner asc 1');

    more.give([past], 2);
    await settled();
    own.give([weather], 2);

    expect(await screen.findByText('Weather')).toBeVisible();
    await settled();
    expect(screen.getByText('Travel')).toBeVisible();
  });

  it('the rows there are now stay when an order read before cannot be read anew', async () => {
    const { next } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');
    await user.click(sort());
    (await next('desc 0')).give([food]);
    await settled();
    await user.click(sort());
    (await next('asc 0')).give([food, travel]);
    await screen.findByText('Travel');

    await user.click(sort());
    (await next('desc 0')).fail();
    await waitFor(() => expect(told()).toBe(1));

    expect(screen.getByText('Travel')).toBeVisible();
    expect(screen.getByText('Food')).toBeVisible();

    await user.click(sort());
    (await next('desc 0')).give([travel, food]);
    await waitFor(() => expect(inTheOrder()[0]).toMatch(/^Travel/));
  });

  it.each([
    [
      'the user has turned back',
      async (user: ReturnType<typeof userEvent.setup>) => user.click(sort()),
    ],
    [
      'the page is left',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('link', { name: 'Upload material' })),
    ],
  ])('a failure of an order read before is not told once %s', async (_, leave) => {
    const { next } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');
    await user.click(sort());
    (await next('desc 0')).give([food]);
    await settled();
    await user.click(sort());
    (await next('asc 0')).give([food]);
    await settled();
    await user.click(sort());
    const other = await next('desc 0');

    await leave(user);
    other.fail();
    await settled();

    expect(told()).toBe(0);
  });

  it('an order that was read while the materials changed is read once more', async () => {
    const { next, waiting } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');
    await user.click(sort());
    const other = await next('desc 0');
    comeBackToTheTab();

    other.give([food]);
    (await next('desc 0')).give([travel, food]);

    await waitFor(() => expect(inTheOrder()[0]).toMatch(/^Travel/));
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('the connection back in the middle of a reading reads the list once more after it', async () => {
    const { next, waiting } = theServerWaits();
    openTheLibrary();
    const first = await next('asc 0');
    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    first.give([food]);

    (await next('asc 0')).give([travel, food]);

    expect(await screen.findByText('Travel')).toBeVisible();
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('a return to the tab reads the list once when nothing is on its way', async () => {
    const { next, waiting } = theServerWaits();
    openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');

    comeBackToTheTab();
    (await next('asc 0')).give([food]);

    await settled();
    expect(waiting()).toEqual([]);
  });

  it('two returns in the middle of one reading make one more reading', async () => {
    const { next, waiting } = theServerWaits();
    openTheLibrary();
    const first = await next('asc 0');
    comeBackToTheTab();
    comeBackToTheTab();
    first.give([food]);

    const second = await next('asc 0');
    await settled();
    expect(waiting()).toEqual([]);
    second.give([food]);

    await settled();
    expect(waiting()).toEqual([]);
  });

  it('a new reading that waits for the connection is made once with it', async () => {
    const { next, waiting } = theServerWaits();
    openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');
    act(() => onlineManager.setOnline(false));
    comeBackToTheTab();

    act(() => onlineManager.setOnline(true));
    (await next('asc 0')).give([travel, food]);

    expect(await screen.findByText('Travel')).toBeVisible();
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('the arrows pressed twice leave the very rows there were, and Show more at once', async () => {
    const { next } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food], 2);
    await screen.findByText('Food');
    await user.click(sort());
    await next('desc 0');

    await user.click(sort());

    const again = await next('asc 0');
    expect(button('Show more')).not.toHaveAttribute('aria-disabled');
    again.fail();
    await settled();
    expect(screen.getByText('Food')).toBeVisible();
    expect(button('Show more')).not.toHaveAttribute('aria-disabled');
    // Told by the common handler, as any failure of a new reading, and not by the arrows.
    expect(told()).toBe(0);
  });

  it('the rows gone back to are read once more when a return came while the other order was waited for', async () => {
    const { next, waiting } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food]);
    await screen.findByText('Food');
    comeBackToTheTab();
    const old = await next('asc 0');
    await user.click(sort());
    await next('desc 0');
    comeBackToTheTab();
    await user.click(sort());

    old.give([food]);
    (await next('asc 0')).give([food, travel]);

    expect(await screen.findByText('Travel')).toBeVisible();
    await settled();
    expect(waiting().filter((name) => name.startsWith('asc'))).toEqual([]);
  });

  it('a list that waits for the connection is read once with it', async () => {
    const { next, waiting } = theServerWaits();
    act(() => onlineManager.setOnline(false));
    openTheLibrary();
    await screen.findByRole('status');

    act(() => onlineManager.setOnline(true));
    (await next('asc 0')).give([food]);

    expect(await screen.findByText('Food')).toBeVisible();
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('a return to the tab in the middle of a reading reads the list once more after it', async () => {
    const { next, waiting } = theServerWaits();
    openTheLibrary();
    const first = await next('asc 0');
    comeBackToTheTab();
    first.give([food]);

    (await next('asc 0')).give([travel, food]);

    expect(await screen.findByText('Travel')).toBeVisible();
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('a return to the tab while the next page is on its way keeps that page and reads all after it', async () => {
    const { next, waiting } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food], 2);
    await screen.findByText('Food');
    await user.click(button('Show more'));
    const more = await next('asc 1');
    comeBackToTheTab();
    more.give([past], 2);

    expect(await screen.findByText('Past Simple')).toBeVisible();
    (await next('asc 0')).give([travel, food], 2);
    (await next('asc 1')).give([past], 2);

    expect(await screen.findByText('Travel')).toBeVisible();
    expect(screen.getByText('Past Simple')).toBeVisible();
    await settled();
    expect(waiting()).toEqual([]);
  });

  it('the next page asked for without a connection comes with it, and cannot be asked for twice', async () => {
    const { next } = theServerWaits();
    const user = openTheLibrary();
    (await next('asc 0')).give([food], 2);
    await screen.findByText('Food');
    act(() => onlineManager.setOnline(false));

    await user.click(button('Show more'));
    expect(button('Loading…')).toHaveAttribute('aria-disabled', 'true');
    act(() => onlineManager.setOnline(true));
    (await next('asc 1')).give([past], 2);

    expect(await screen.findByText('Past Simple')).toBeVisible();
    // The materials may have changed without the connection, so all is read once more.
    (await next('asc 0')).give([{ ...food, pendingFlagCount: 9 }], 2);
    (await next('asc 1')).give([past], 2);
    expect(await screen.findByRole('img', { name: '9 places to check' })).toBeVisible();
  });
});

describe('the numbers of the levels', () => {
  it('stand in the headings also when some materials have no level', async () => {
    theServerHas([food, inTheLibrary('Draft', { level: null })]);
    openTheLibrary();

    expect(await level('A1, 1 material')).toBeVisible();
  });

  it('go from the headings when they cannot be read anew', async () => {
    silenceTheErrorLog();
    const held = theServerHas([food]);
    openTheLibrary();
    expect(await level('A1, 1 material')).toBeVisible();
    held.materials = [food, inTheLibrary('Numbers', { level: 'A1' })];
    server.use(
      http.get(LEVEL_COUNTS_PATH, () =>
        HttpResponse.json(problem(500, 'internal'), { status: 500 }),
      ),
    );

    comeBackToTheTab();

    expect(await screen.findByText('Numbers')).toBeVisible();
    expect(await level('A1')).toBeVisible();
    expect(screen.queryByText('1')).toBeNull();
  });

  it('do not hold back the list that is read again', async () => {
    const held = theServerHas([weather, past], 1);
    const numbers = anAnswerHeldBack();
    const more = anAnswerHeldBack();
    const ready = { ...weather, status: 'parsed', state: null, pendingFlagCount: 4 };
    server.use(
      http.get(LEVEL_COUNTS_PATH, async () => {
        await numbers.held();
        return HttpResponse.json([]);
      }),
      http.get(MATERIALS_PATH, async ({ request }) => {
        if (new URL(request.url).searchParams.get('page') === '0') {
          return undefined;
        }
        await more.held();
        return HttpResponse.json(pageOfMaterials([past], 1, 2));
      }),
      http.get(`${MATERIALS_PATH}/:id`, () => {
        held.materials = [ready, past];
        return HttpResponse.json({ ...material, ...ready });
      }),
    );
    const user = openTheLibrary();
    await level('Weather, In queue');
    await user.click(button('Show more'));
    await waitFor(() => expect(held.materials[0]).toBe(ready), { timeout: 3000 });
    await settled();
    more.letItGo();

    expect(await screen.findByRole('img', { name: '4 places to check' })).toBeVisible();
    expect(screen.getByText('Past Simple')).toBeVisible();
    numbers.letItGo();
  });
});

describe('an answer that is not the one described', () => {
  const none = () => new HttpResponse(null, { status: 200 });
  const told = () => useToasts.getState().toasts.length;

  it.each([
    ['without a body', none],
    ['204', () => new HttpResponse(null, { status: 204 })],
    ['null', () => HttpResponse.json(null)],
    ['without the numbers of the page', () => HttpResponse.json({ content: [food] })],
    ['without the materials', () => HttpResponse.json({ page: { number: 0, totalPages: 1 } })],
    ['with a material of no status', () => HttpResponse.json(pageOfMaterials([{} as typeof food]))],
  ])('to the list, %s, is told once, in its place', async (_, answer) => {
    silenceTheErrorLog();
    server.use(http.get(MATERIALS_PATH, answer));
    openTheLibrary();

    expect(await screen.findByRole('alert')).toHaveTextContent('It did not work.');
    expect(told()).toBe(0);
  });

  it.each([
    ['without a body', none],
    ['of another kind', () => HttpResponse.json({ level: 'A1' })],
  ])('to the numbers, %s, leaves the headings without them', async (_, answer) => {
    silenceTheErrorLog();
    theServerHas([food]);
    server.use(http.get(LEVEL_COUNTS_PATH, answer));
    openTheLibrary();

    expect(await level('A1')).toBeVisible();
    await settled();
    expect(told()).toBe(0);
  });
});

it.each([
  [false, true],
  [true, false],
])(
  'keeps a place for the keyboard when the width changes from wide %s to %s',
  async (before, after) => {
    setWideScreen(before);
    theServerHas([food, travel]);
    const user = openTheLibrary();
    await user.click(await screen.findByRole('button', { name: /^Travel/ }));

    act(() => setWideScreen(after));

    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus();
  },
);
