import { expect, it } from 'vitest';
import { partsOf, wordsOfTheBank } from './taskBody';

it('takes the parts with their answers and places', () => {
  const body = {
    parts: [
      { id: 'g1', key: ['boots'], position: 10, isExample: false },
      { id: 'g2', key: [] },
    ],
  };

  expect(partsOf(body)).toEqual([
    { id: 'g1', key: ['boots'], position: 10 },
    { id: 'g2', key: [], position: null },
  ]);
});

it.each([
  [undefined],
  [null],
  [{}],
  [{ parts: 'text' }],
  [{ parts: [null, 'text', { key: ['a'] }] }],
])('finds no parts in a body of another form: %j', (body) => {
  expect(partsOf(body)).toEqual([]);
});

it('leaves out of a key what is not a text', () => {
  expect(partsOf({ parts: [{ id: 'g1', key: ['a', 7, null], position: '3' }] })).toEqual([
    { id: 'g1', key: ['a'], position: null },
  ]);
});

it.each([
  [
    {
      bank: [
        { id: 'w1', text: 'scarf' },
        { id: 'w2', text: 'boots' },
      ],
    },
    ['scarf', 'boots'],
  ],
  [{ bank: ['scarf', 7, { id: 'w1' }, null] }, ['scarf']],
  [{}, []],
  [null, []],
])('takes the words of the bank %j', (shared, words) => {
  expect(wordsOfTheBank(shared)).toEqual(words);
});
