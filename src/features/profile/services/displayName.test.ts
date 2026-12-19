import { expect, it } from 'vitest';
import { DISPLAY_NAME_MAX, displayNameFault } from './displayName';

it.each([
  ['an empty name', ''],
  ['spaces', '   '],
  ['a no-break space and a tab', '\u00a0\t'],
  ['an invisible format sign', '\u200b'],
  ['a control sign', '\u0007'],
  ['spaces around invisible signs', ' \u200b\u0007 '],
])('takes %s for no name', (_, name) => {
  expect(displayNameFault(name)).toBe('not-blank');
});

it.each([
  ['a name', 'Liza'],
  ['a Hangul filler, which the server takes as a letter', '\u3164'],
  ['a blank Braille sign, which the server takes as a sign', '\u2800'],
  ['a name of exactly 100 signs', 'a'.repeat(DISPLAY_NAME_MAX)],
  ['100 signs between spaces at the edges', ` \u00a0${'a'.repeat(100)}\u2003 `],
  ['100 letters outside the basic plane', '𝒜'.repeat(100)],
])('takes %s for a name', (_, name) => {
  expect(displayNameFault(name)).toBeNull();
});

it.each([
  ['101 signs', 'a'.repeat(101)],
  ['101 letters outside the basic plane', '𝒜'.repeat(101)],
  ['101 signs with a space inside', `${'a'.repeat(50)} ${'a'.repeat(50)}`],
])('refuses %s as too long', (_, name) => {
  expect(displayNameFault(name)).toBe('size');
});

it('counts a name of at most 100 signs', () => {
  expect(DISPLAY_NAME_MAX).toBe(100);
});
