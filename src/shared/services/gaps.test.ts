import { expect, it } from 'vitest';
import { piecesOf } from './gaps';

// A sentence as it is read: what stands in a gap is named by its id.
const read = (text: string, ...gaps: { id: string; position?: number | null }[]) =>
  piecesOf(text, gaps).map((piece) => ('gap' in piece ? { gap: piece.gap.id } : piece.text));

it.each([
  ['in the middle', 'a warm ___ around', 7, ['a warm ', { gap: 'g1' }, ' around']],
  ['at the beginning', '____ it rains', 0, [{ gap: 'g1' }, ' it rains']],
  ['at the end', 'It rains -----', 9, ['It rains ', { gap: 'g1' }]],
  ['named from its middle', 'a warm ___ around', 9, ['a warm ', { gap: 'g1' }, ' around']],
  ['being the whole text', '___', 0, [{ gap: 'g1' }]],
])('puts a gap in place of its row %s', (_, text, position, pieces) => {
  expect(read(text, { id: 'g1', position })).toEqual(pieces);
});

it.each([
  ['a word', 'a warm scarf', 7, ['a warm ', { gap: 'g1' }, 'scarf']],
  ['a hyphen', 'well-known', 4, ['well', { gap: 'g1' }, '-known']],
  ['two underscores', 'a __ b', 2, ['a ', { gap: 'g1' }, '__ b']],
  ['a row that has ended', 'a ___ b', 5, ['a ___', { gap: 'g1' }, ' b']],
])('takes nothing out where %s stands at the place of the gap', (_, text, position, pieces) => {
  expect(read(text, { id: 'g1', position })).toEqual(pieces);
});

it('keeps the order of the text when the gaps come in another one', () => {
  expect(read('She ___ and ___ it', { id: 'g2', position: 12 }, { id: 'g1', position: 4 })).toEqual(
    ['She ', { gap: 'g1' }, ' and ', { gap: 'g2' }, ' it'],
  );
});

it.each([
  ['without a place', undefined],
  ['whose place is not known', null],
  ['whose place is after the text', 99],
])('puts a gap %s after the text and leaves the rows', (_, position) => {
  expect(read('put / she ___', { id: 'g1', position })).toEqual(['put / she ___', { gap: 'g1' }]);
});

it('takes a place before the text for its beginning', () => {
  expect(read('It rains', { id: 'g1', position: -1 })).toEqual([{ gap: 'g1' }, 'It rains']);
});

it('puts two gaps of one place one after the other and the row out once', () => {
  expect(read('a ___ b', { id: 'g1', position: 2 }, { id: 'g2', position: 2 })).toEqual([
    'a ',
    { gap: 'g1' },
    { gap: 'g2' },
    ' b',
  ]);
});

it('leaves a text without gaps as it is, and an empty one without pieces', () => {
  expect(read('a ___ b')).toEqual(['a ___ b']);
  expect(read('')).toEqual([]);
});
