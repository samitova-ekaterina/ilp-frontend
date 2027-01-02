import { describe, expect, it } from 'vitest';
import type { FlaggedPlace } from '../../../shared/models/api';
import { aPlace } from '../../../shared/testing/server';
import { confirmationOf, firstToOpen, nextToCheck, stateOf } from './placeChoice';

const { exercise } = aPlace('any');
const noType = { exercise: { ...exercise, hasType: false } };
const open = (id: string) => aPlace(id);
const checked = (id: string) => aPlace(id, { checked: true });
const notParsed = (id: string) => aPlace(id, noType);

it.each([
  ['the first one not checked', [checked('a'), notParsed('b'), open('c'), open('d')], 'c'],
  ['the first one of all when nothing is to be checked', [notParsed('a'), checked('b')], 'a'],
  ['nothing of an empty list', [], undefined],
])('opens %s', (_, places, id) => {
  expect(firstToOpen(places)?.id).toBe(id);
});

describe('the next place to check', () => {
  it.each([
    ['stands after this one', [open('a'), checked('b'), open('c')], 'b', 'c'],
    ['is looked for from the beginning after the last one', [open('a'), checked('b')], 'b', 'a'],
    ['is never of an exercise without a type', [open('a'), checked('b'), notParsed('c')], 'b', 'a'],
    ['is never this one itself', [checked('a'), open('b')], 'b', undefined],
    ['is none when all are checked', [checked('a'), checked('b')], 'a', undefined],
  ])('%s', (_, places, from, id) => {
    expect(nextToCheck(places, places, from)?.id).toBe(id);
  });

  it('is counted from where a place now gone stood, among those there are', () => {
    const before = [open('a'), open('b'), open('c'), open('d'), open('e')];
    const now = [open('a'), checked('d'), open('e')];

    expect(nextToCheck(before, now, 'b')).toBe(now[2]);
  });
});

it.each<[string, FlaggedPlace]>([
  ['checked', checked('a')],
  ['notChecked', open('a')],
  ['notParsed', notParsed('a')],
  // An exercise without a type is never counted as checked either.
  ['notParsed', aPlace('a', { ...noType, checked: true })],
])('names the state %s', (state, place) => {
  expect(stateOf(place)).toBe(state);
});

it.each([
  ['possible', false, ['confirm', 'correct', 'exclude']],
  ['noAnswer', false, ['correct', 'exclude']],
  ['none', true, ['correct', 'exclude']],
  ['none', false, ['exclude']],
])(
  'tells that a confirmation is %s when checked is %s and the actions are %j',
  (is, done, actions) => {
    expect(confirmationOf(aPlace('a', { checked: done, actions }))).toBe(is);
  },
);
