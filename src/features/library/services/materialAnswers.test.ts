import { expect, it } from 'vitest';
import {
  countedByLevel,
  inTheLibrary,
  material,
  pageOfMaterials,
} from '../../../shared/testing/server';
import { areLevelCounts, isAMaterial, isAPageOfMaterials } from './materialAnswers';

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
