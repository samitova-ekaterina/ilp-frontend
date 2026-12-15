import { expect, it } from 'vitest';
import { passwordRuleState } from './passwordRule';

it('says nothing about a password not yet typed', () => {
  expect(passwordRuleState('')).toBe('empty');
});

it('finds a password of one character short', () => {
  expect(passwordRuleState('a')).toBe('short');
});

it('finds a password of 14 characters short and one of 15 fitting', () => {
  expect(passwordRuleState('a'.repeat(14))).toBe('short');
  expect(passwordRuleState('a'.repeat(15))).toBe('fits');
});

it('finds a password of 128 characters fitting and one of 129 long', () => {
  expect(passwordRuleState('a'.repeat(128))).toBe('fits');
  expect(passwordRuleState('a'.repeat(129))).toBe('long');
});

it('counts a sign written with two UTF-16 units as one character, as the server does', () => {
  const emoji = '\u{1F600}';

  expect(passwordRuleState('a'.repeat(13) + emoji)).toBe('short');
  expect(passwordRuleState('a'.repeat(14) + emoji)).toBe('fits');
  expect(passwordRuleState('a'.repeat(127) + emoji)).toBe('fits');
});
