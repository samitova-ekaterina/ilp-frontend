import { expect, it } from 'vitest';
import {
  countedByLevel,
  inTheLibrary,
  material,
  pageOfMaterials,
  theReport,
} from '../../../shared/testing/server';
import {
  areExercises,
  areLevelCounts,
  isAMaterial,
  isAPageOfMaterials,
  isAParsingReport,
} from './materialAnswers';

const OK = 200;
const food = inTheLibrary('Food');
const draft = inTheLibrary('Draft', { level: null });
const pages = pageOfMaterials([food, draft], 0, 2);

it('takes the answers the server describes, also of a library without materials', () => {
  expect(isAMaterial(OK, material)).toBe(true);
  expect(isAPageOfMaterials(OK, pages)).toBe(true);
  expect(isAPageOfMaterials(OK, pageOfMaterials([], 0, 0))).toBe(true);
  expect(areLevelCounts(OK, countedByLevel([food, draft]))).toBe(true);
  expect(areLevelCounts(OK, [])).toBe(true);
});

it.each([undefined, null, '', 'a text', 7, [], {}])(
  'does not take %j for a material or for a page of them',
  (body) => {
    expect(isAMaterial(OK, body)).toBe(false);
    expect(isAPageOfMaterials(OK, body)).toBe(false);
  },
);

it.each(['id', 'status'])('does not take a material without its %s', (field) => {
  expect(isAMaterial(OK, { ...material, [field]: undefined })).toBe(false);
  expect(isAPageOfMaterials(OK, { ...pages, content: [food, { ...draft, [field]: 1 }] })).toBe(
    false,
  );
});

it.each([
  ['the materials', { page: pages.page }],
  ['a list of materials', { ...pages, content: {} }],
  ['the page', { content: pages.content }],
  ['the number of the page', { ...pages, page: { ...pages.page, number: undefined } }],
  ['the number of the pages', { ...pages, page: { ...pages.page, totalPages: '2' } }],
])('does not take a page without %s', (_, body) => {
  expect(isAPageOfMaterials(OK, body)).toBe(false);
});

it.each([
  ['nothing', undefined],
  ['an object', { level: 'A1', count: 1 }],
  ['a line without its level', [{ count: 1 }]],
  ['a line without its number', [{ level: 'A1', count: 2 }, { level: null }]],
  ['an empty line', [null]],
])('does not take %s for the numbers of the levels', (_, body) => {
  expect(areLevelCounts(OK, body)).toBe(false);
});

const report = theReport();

it('takes the report the server describes, also with no reasons', () => {
  expect(isAParsingReport(OK, report)).toBe(true);
  expect(isAParsingReport(OK, { ...report, reasons: [] })).toBe(true);
});

it.each([
  'name',
  'exerciseCount',
  'pendingFlagCount',
  'readyExerciseCount',
  'approvedExerciseCount',
  'tasks',
  'reasons',
  'pagesWithoutText',
])('does not take a report without its %s', (field) => {
  expect(isAParsingReport(OK, { ...report, [field]: undefined })).toBe(false);
});

it.each(['total', 'recognized', 'flagged', 'notParsed'])(
  'does not take a report without the number %s of its tasks',
  (number) => {
    const tasks = { ...report.tasks, [number]: undefined };

    expect(isAParsingReport(OK, { ...report, tasks })).toBe(false);
  },
);

it.each([
  ['its name', { pendingFlagCount: 1 }],
  ['its number', { reason: 'multiple_answers' }],
])('does not take a report with a reason without %s', (_, reason) => {
  const reasons = [...report.reasons, reason];

  expect(isAParsingReport(OK, { ...report, reasons })).toBe(false);
});

it('takes the exercises the server describes, also none', () => {
  expect(areExercises(OK, [{ id: 'a', excluded: true }])).toBe(true);
  expect(areExercises(OK, [])).toBe(true);
});

it.each([
  ['nothing', undefined],
  ['an object', {}],
  ['one without its id', [{ excluded: true }]],
  ['one that does not say whether it is excluded', [{ id: 'a', excluded: false }, { id: 'b' }]],
])('does not take %s for the exercises', (_, body) => {
  expect(areExercises(OK, body)).toBe(false);
});
