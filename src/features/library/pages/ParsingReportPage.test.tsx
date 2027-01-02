import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import type { ParsingReportResponse } from '../../../shared/models/api';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { openPageAt } from '../../../shared/testing/pageAt';
import { renderWithRequests } from '../../../shared/testing/render';
import {
  EXERCISES_PATH,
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
import AuthorLibraryPage from './AuthorLibraryPage';
import ParsingReportPage from './ParsingReportPage';

const ADDRESS = '/library/materials/id-of-Clothes/report';

afterEach(() => onlineManager.setOnline(true));

function openTheReport(other: Partial<ParsingReportResponse> = {}) {
  server.use(http.get(REPORT_PATH, () => HttpResponse.json(theReport(other))));
  return openTheAddress();
}

function openTheAddress() {
  openPageAt('/library/materials/:materialId/report', ParsingReportPage, teacher, '/library', {
    at: ADDRESS,
  });
  return userEvent.setup();
}

const nothingToCheck = { pendingFlagCount: 0, reasons: [] };
const heading = (name: string) => screen.findByRole('heading', { level: 1, name });
const numbers = async () => {
  await heading('Clothes worksheet');
  return screen.getAllByRole('list')[0];
};
const tiles = async () =>
  within(await numbers())
    .getAllByRole('listitem')
    .map((tile) => tile.textContent.trim());
const mainLink = () => screen.queryByRole('link', { name: /^(?!Back)/ });

it('shows the four numbers of the server as they came and the places of each reason', async () => {
  // The numbers do not add up on purpose: the page counts nothing itself.
  openTheReport({ tasks: { total: 20, recognized: 11, flagged: 7, notParsed: 0 } });

  expect(await tiles()).toEqual([
    '20 Tasks in total',
    '11 Recognised',
    '7 Flagged',
    '0 Not parsed',
  ]);
  const reasons = screen.getByRole('list', { name: 'Flagged places by reason' });
  expect(
    within(reasons)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['Several answers in the key2', 'No answer in the key2', 'Possibly an example1']);
  expect(screen.getByText('Exercises').parentElement).toHaveTextContent('Exercises6');
  expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute('href', '/library');
});

it('asks for the report of the material in the address', async () => {
  const asked: string[] = [];
  server.use(
    http.get(REPORT_PATH, ({ params }) => {
      asked.push(String(params.id));
      return HttpResponse.json(theReport());
    }),
  );
  openTheAddress();

  await heading('Clothes worksheet');

  expect(asked).toEqual(['id-of-Clothes']);
});

it('names an extra answer of the key apart, and a reason not known here by the spare words', async () => {
  openTheReport({
    reasons: [
      { reason: 'key_answer_extra', pendingFlagCount: 1 },
      { reason: 'made_by_a_newer_server', pendingFlagCount: 4 },
    ],
  });

  expect(await screen.findByText('Extra answer in the key')).toBeVisible();
  expect(screen.getByText('Check this place')).toBeVisible();
});

it('explains the tasks not parsed at a press on the whole tile', async () => {
  const user = openTheReport({ tasks: { total: 30, recognized: 24, flagged: 3, notParsed: 3 } });
  const tile = await screen.findByRole('button', { name: '3 Not parsed About not parsed tasks' });
  const words = 'The exercise type was not recognised. Such exercises can only be excluded.';
  expect(tile).toHaveAccessibleDescription(words);
  expect(screen.getByText(words)).not.toBeVisible();

  await user.click(screen.getByText('Not parsed'));

  expect(screen.getByText(words)).toBeVisible();
  expect(tile).toHaveAttribute('aria-expanded', 'true');
});

it('has nothing to press among the numbers when all the tasks are parsed', async () => {
  openTheReport();

  expect(within(await numbers()).queryByRole('button')).toBeNull();
});

it('calls for attention to the flagged tasks only when there are some', async () => {
  openTheReport({ tasks: { total: 20, recognized: 15, flagged: 5, notParsed: 0 } });
  const signs = async () =>
    within(await numbers())
      .getAllByRole('listitem')
      .map((tile) => tile.querySelector('svg') !== null);
  expect(await signs()).toEqual([false, false, true, false]);
});

it('has no sign among the numbers when nothing is flagged', async () => {
  openTheReport({ tasks: { total: 20, recognized: 20, flagged: 0, notParsed: 0 } });
  expect((await numbers()).querySelector('svg')).toBeNull();
});

it('names the pages without text', async () => {
  openTheReport({ pagesWithoutText: [4, 9] });

  expect(await screen.findByText('Pages without text: 4, 9')).toBeVisible();
});

describe('the main button', () => {
  it.each<[string, Partial<ParsingReportResponse>, string, string]>([
    ['places to check', {}, 'Check flagged places · 5', '/library/materials/id-of-Clothes/flagged'],
    [
      'only ready exercises',
      nothingToCheck,
      'Continue',
      '/library/materials/id-of-Clothes/flagged',
    ],
    [
      'no exercises',
      { ...nothingToCheck, exerciseCount: 0, readyExerciseCount: 0 },
      'Upload another file',
      '/library/upload',
    ],
  ])('of a report with %s', async (_, other, words, address) => {
    openTheReport(other);

    expect(await screen.findByRole('link', { name: words })).toHaveAttribute('href', address);
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('has the look of the main one', async () => {
    openTheReport();
    await heading('Clothes worksheet');
    expect(mainLink()!.className).toContain('main');
  });

  it('is absent when everything is approved', async () => {
    openTheReport({ ...nothingToCheck, approvedExerciseCount: 6, readyExerciseCount: 0 });

    await heading('Clothes worksheet');

    expect(mainLink()).toBeNull();
  });
});

describe('approved exercises', () => {
  const approved = { ...nothingToCheck, approvedExerciseCount: 5, readyExerciseCount: 0 };
  const signs = async () => {
    await heading('Clothes worksheet');
    return screen.queryAllByRole('img').map((sign) => sign.getAttribute('aria-label'));
  };

  it('stand with their sign in place of the number of all the exercises', async () => {
    openTheReport(approved);

    expect(await signs()).toEqual(['Approved: 5 exercises']);
    expect(screen.getByText('Exercises').parentElement).toHaveTextContent(/^Exercises5$/);
  });

  it('have one more sign beside them while a ready one is not approved', async () => {
    openTheReport({ ...approved, readyExerciseCount: 1 });

    expect(await signs()).toEqual(['Approved: 5 exercises', 'Ready, not approved']);
  });

  it('have no such sign while there are places to check: the button leads to them', async () => {
    openTheReport({ approvedExerciseCount: 5, readyExerciseCount: 1 });

    expect(await signs()).toEqual(['Approved: 5 exercises']);
  });
});

it('says that no exercises are found in place of zeros', async () => {
  openTheReport({
    ...nothingToCheck,
    exerciseCount: 0,
    readyExerciseCount: 0,
    pagesWithoutText: [1],
  });

  expect(
    await screen.findByText(
      'No exercises found. Each exercise needs a bold title with a number, such as Exercise 1.',
    ),
  ).toBeVisible();
  expect(screen.queryByRole('list')).toBeNull();
  expect(screen.queryByText('Exercises')).toBeNull();
  expect(screen.getByText('Pages without text: 1')).toBeVisible();
});

describe('a report of zeros', () => {
  const ofZeros = {
    ...nothingToCheck,
    readyExerciseCount: 0,
    tasks: { total: 0, recognized: 0, flagged: 0, notParsed: 0 },
  };
  const exercises = (...excluded: boolean[]) =>
    excluded.map((is, id) => ({ id: `${id}`, excluded: is }));
  const ALL_EXCLUDED = 'All exercises are excluded.';
  const NOTHING_READY = 'No exercise is ready to approve.';

  it.each([
    ['all are excluded', () => HttpResponse.json(exercises(true, true)), ALL_EXCLUDED],
    // Without a type and without tasks it is counted nowhere.
    ['one of them is not', () => HttpResponse.json(exercises(true, false)), NOTHING_READY],
    [
      'they cannot be read',
      () => HttpResponse.json(problem(500, 'internal'), { status: 500 }),
      NOTHING_READY,
    ],
    ['another answer has come', () => HttpResponse.json({}), NOTHING_READY],
  ])('asks for the exercises and says in its place, when %s: %#', async (_, answer, words) => {
    server.use(http.get(EXERCISES_PATH, answer));
    openTheReport(ofZeros);

    expect(await screen.findByText(words)).toBeVisible();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByText('Exercises').parentElement).toHaveTextContent('Exercises6');
    expect(screen.getByRole('link', { name: 'Upload another file' })).toBeVisible();
  });

  it('has the bar in the place of the words while the exercises are on their way', async () => {
    const answer = anAnswerHeldBack();
    server.use(
      http.get(EXERCISES_PATH, async () => {
        await answer.held();
        return HttpResponse.json(exercises(true));
      }),
    );
    openTheReport(ofZeros);
    await heading('Clothes worksheet');
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    expect(screen.queryByText(NOTHING_READY)).toBeNull();

    answer.letItGo();

    expect(await screen.findByText(ALL_EXCLUDED)).toBeVisible();
  });

  it('with a place still to check leads to it and asks for no exercises', async () => {
    let asked = 0;
    server.use(
      http.get(EXERCISES_PATH, () => {
        asked += 1;
        return HttpResponse.json([]);
      }),
    );
    openTheReport({ ...ofZeros, pendingFlagCount: 1 });

    expect(await screen.findByRole('link', { name: 'Check flagged places · 1' })).toBeVisible();
    expect(screen.queryByText(ALL_EXCLUDED)).toBeNull();
    expect(asked).toBe(0);
  });
});

describe('a report that has not come', () => {
  const answers = (...statuses: number[]) => {
    const left = [...statuses];
    server.use(
      http.get(REPORT_PATH, () => {
        const status = left.shift();
        return status === undefined
          ? HttpResponse.json(theReport())
          : HttpResponse.json(problem(status, 'common.unavailable'), { status });
      }),
    );
  };

  it('has the bar and the common name while it is on its way', async () => {
    const answer = anAnswerHeldBack();
    server.use(
      http.get(REPORT_PATH, async () => {
        await answer.held();
        return HttpResponse.json(theReport());
      }),
    );
    openTheAddress();

    expect(await heading('Parsing report')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');

    answer.letItGo();
    expect(await heading('Clothes worksheet')).toBeVisible();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('opened from the library has the name of its material at once', async () => {
    const answer = anAnswerHeldBack();
    server.use(
      signedInAs(teacher),
      http.get(MATERIALS_PATH, () => HttpResponse.json(pageOfMaterials([inTheLibrary('Food')]))),
      http.get(REPORT_PATH, async () => {
        await answer.held();
        return HttpResponse.json(theReport({ name: 'Food' }));
      }),
    );
    const routes = [
      { path: '/library', Component: AuthorLibraryPage },
      { path: '/library/materials/:materialId/report', Component: ParsingReportPage },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/library'] });
    renderWithRequests(<RouterProvider router={router} />);

    await userEvent.click(await screen.findByRole('link', { name: /^Food/ }));

    expect(await heading('Food')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');
    answer.letItGo();
    expect(await screen.findByRole('link', { name: 'Check flagged places · 5' })).toBeVisible();
  });

  it('says why in its place and comes at Try again', async () => {
    answers(503);
    const user = openTheAddress();
    expect(await screen.findByText('It did not work. Try again in a minute.')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Parsing report' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await heading('Clothes worksheet')).toBeVisible();
    expect(screen.queryByText('It did not work. Try again in a minute.')).toBeNull();
  });

  it('waits for the connection and comes with it', async () => {
    onlineManager.setOnline(false);
    openTheReport();
    expect(await heading('Parsing report')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Loading…');

    act(() => onlineManager.setOnline(true));

    expect(await heading('Clothes worksheet')).toBeVisible();
  });

  it('is a failure also when it is not the one described', async () => {
    server.use(http.get(REPORT_PATH, () => HttpResponse.json({})));
    openTheAddress();

    expect(await screen.findByText('It did not work.')).toBeVisible();
  });
});

describe('a material that is not parsed', () => {
  const NOT_PARSED = problem(409, 'material.not-parsed');
  const refused = () => HttpResponse.json(NOT_PARSED, { status: 409 });
  const theMaterialIs = (status: string) =>
    server.use(http.get(`${MATERIALS_PATH}/:id`, () => HttpResponse.json({ ...material, status })));

  it.each([
    ['processing', 'The material is not parsed yet', 'Open it from the Library when parsing ends.'],
    ['not_parsed', 'The material was not parsed', 'Open the Library to see why.'],
    ['text_not_extracted', 'The material was not parsed', 'Open the Library to see why.'],
  ])('in the status %s says what to do', async (status, title, words) => {
    server.use(http.get(REPORT_PATH, refused));
    theMaterialIs(status);
    openTheAddress();

    expect(await heading(title)).toBeVisible();
    expect(screen.getByText(words)).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link', { name: 'Back' })).toBeVisible();
  });

  it('whose parsing has ended between the two questions shows its report', async () => {
    let questions = 0;
    server.use(
      http.get(REPORT_PATH, () => {
        questions += 1;
        return questions === 1 ? refused() : HttpResponse.json(theReport());
      }),
    );
    theMaterialIs('parsed');
    openTheAddress();

    expect(await heading('Clothes worksheet')).toBeVisible();
  });

  it('whose status cannot be read says only that, and can be asked for again', async () => {
    server.use(
      http.get(REPORT_PATH, refused),
      http.get(`${MATERIALS_PATH}/:id`, () =>
        HttpResponse.json(problem(500, 'common.internal'), { status: 500 }),
      ),
    );
    openTheAddress();

    expect(await screen.findByText('It did not work. Try again in a minute.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

it('is read anew when the user comes back to the tab', async () => {
  const report = theReport();
  server.use(http.get(REPORT_PATH, () => HttpResponse.json(report)));
  openTheAddress();
  await screen.findByRole('link', { name: 'Check flagged places · 5' });

  report.pendingFlagCount = 4;
  act(() => void window.dispatchEvent(new Event('visibilitychange')));

  expect(await screen.findByRole('link', { name: 'Check flagged places · 4' })).toBeVisible();
});

it('speaks Russian', async () => {
  await i18n.changeLanguage('ru');
  openTheReport();

  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Проверить помеченные места · 5' })).toBeVisible(),
  );
  expect(await tiles()).toEqual([
    '20 Всего заданий',
    '15 Распознано',
    '5 Помечено',
    '0 Не разобрано',
  ]);
});
